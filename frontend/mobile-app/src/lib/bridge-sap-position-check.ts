import type { SapRowObservation } from "./bridge-sap-snapshot-adapter.js";

/** Caller-declared business rule, not catalogue metadata or release authority. */
export type SapPositionRule = {
  id: "quantity-times-price-over-basis-v1";
  reference: string;
  sourceScope: string;
  /** Only this explicitly documented rounding mode is currently supported. */
  rounding?: { mode: "half_up"; scale: 2; reference: string };
};
export type SapPositionInput = Pick<SapRowObservation, "sourceScope" | "reference" | "path" | "values" | "fieldPaths">;
export type SapExactFraction = { numerator: string; denominator: string };
export type SapPositionCheck = {
  scope: "position_arithmetic_only";
  ruleReference: string | null;
  roundingRule: { mode: "half_up"; scale: 2; reference: string } | null;
  ruleTrust: "caller_declared_not_authenticated";
  sourceScope: string;
  sourceReference: string;
  sourcePath: string;
  inputs: Record<string, { present: boolean; original: unknown; path: string }>;
  amountStatus: "unproven" | "observed_equal" | "observed_different";
  quantityStatus: "unproven" | "observed_equal" | "observed_different" | "not_unique";
  exactAmount: SapExactFraction | null;
  expectedAmount: string | null;
  reverseQuantity: SapExactFraction | null;
  /** Candidate quantities under explicit half-up rounding, on the 0.001 grid. */
  quantityCandidates: { minimum: string; maximum: string; step: "0.001"; count: string } | null;
  findings: { code: string; path: string }[];
  suggestedQuantity: null;
  releaseAuthority: "none";
  writePolicy: "forbidden";
};

const fields = ["RequestedQuantity", "RequestedQuantityUnit", "NetPriceAmount", "NetPriceQuantity", "NetPriceQuantityUnit", "NetAmount", "TransactionCurrency"] as const;
const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const bounded = (v: unknown): v is string => typeof v === "string" && v.length <= 128;
const cents = (s: string) => BigInt(s.replace(".", ""));
const money = (n: bigint) => `${n / 100n}.${(n % 100n).toString().padStart(2, "0")}`;
const quantity = (n: bigint) => `${n / 1000n}.${(n % 1000n).toString().padStart(3, "0")}`;
const ceilDiv = (n: bigint, d: bigint) => (n + d - 1n) / d;
function fraction(n: bigint, d: bigint): SapExactFraction {
  let a = n < 0n ? -n : n, b = d;
  while (b !== 0n) { const r = a % b; a = b; b = r; }
  return { numerator: (n / a).toString(), denominator: (d / a).toString() };
}

/**
 * Check only the explicitly selected simple price rule: Q * P / B.
 * Quantity: nonnegative, at most three decimals; money: exactly two decimals.
 * No discounts, surcharges, tax, currency or unit conversion are inferred.
 * Original values are evidence inputs, never a correction target.
 */
export function checkSapPositionArithmetic(row: SapPositionInput, rule?: SapPositionRule): SapPositionCheck {
  const result: SapPositionCheck = {
    scope: "position_arithmetic_only", ruleReference: null, roundingRule: null, ruleTrust: "caller_declared_not_authenticated",
    sourceScope: row.sourceScope, sourceReference: row.reference, sourcePath: row.path,
    inputs: {}, amountStatus: "unproven", quantityStatus: "unproven",
    exactAmount: null, expectedAmount: null, reverseQuantity: null, quantityCandidates: null,
    findings: [], suggestedQuantity: null, releaseAuthority: "none", writePolicy: "forbidden",
  };
  const add = (code: string, field?: string) => result.findings.push({ code, path: field ? result.inputs[field].path : row.path });
  for (const field of fields) result.inputs[field] = {
    present: Object.hasOwn(row.values, field),
    original: Object.hasOwn(row.values, field) ? structuredClone(row.values[field]) : null,
    path: row.fieldPaths[field] ?? `${row.path}/${field}`,
  };
  if (!text(row.sourceScope) || !text(row.reference) || !text(row.path)) {
    add("SOURCE_CONTEXT_MISSING"); return result;
  }
  if (!object(rule) || rule.id !== "quantity-times-price-over-basis-v1" || !text(rule.reference) || rule.sourceScope !== row.sourceScope) {
    add("POSITION_RULE_UNCONFIRMED"); return result;
  }
  result.ruleReference = rule.reference;
  if (rule.rounding !== undefined && (!object(rule.rounding) || rule.rounding.mode !== "half_up" || rule.rounding.scale !== 2 || !text(rule.rounding.reference))) {
    add("ROUNDING_RULE_UNSUPPORTED"); return result;
  }
  if (rule.rounding) result.roundingRule = structuredClone(rule.rounding);
  for (const field of fields) {
    const v = result.inputs[field];
    if (!v.present || v.original === null || v.original === undefined || v.original === "") add("MISSING_FIELD", field);
  }
  if (result.findings.length) return result;
  const values = row.values;
  const q = values.RequestedQuantity, p = values.NetPriceAmount, b = values.NetPriceQuantity, n = values.NetAmount;
  for (const [field, valid] of [
    ["RequestedQuantity", bounded(q) && /^\d+(?:\.\d{1,3})?$/.test(q)],
    ["NetPriceAmount", bounded(p) && /^-?\d+\.\d{2}$/.test(p)],
    ["NetPriceQuantity", bounded(b) && /^\d+$/.test(b) && BigInt(b) > 0n],
    ["NetAmount", bounded(n) && /^-?\d+\.\d{2}$/.test(n)],
    ["RequestedQuantityUnit", text(values.RequestedQuantityUnit)],
    ["NetPriceQuantityUnit", text(values.NetPriceQuantityUnit)],
    ["TransactionCurrency", typeof values.TransactionCurrency === "string" && /^[A-Z]{3}$/.test(values.TransactionCurrency)],
  ] as const) if (!valid) add("FORMAT_ERROR", field);
  if (result.findings.length) return result;
  if (values.RequestedQuantityUnit !== values.NetPriceQuantityUnit) {
    add("U_UNIT_CONVERSION", "NetPriceQuantityUnit"); return result;
  }
  const price = cents(p as string), amount = cents(n as string), basis = BigInt(b as string);
  if (price < 0n || amount < 0n) { add("U_SEMANTICS_UNDOCUMENTED"); return result; }
  const [whole, decimals = ""] = (q as string).split(".");
  const qScaled = BigInt(whole + decimals.padEnd(3, "0"));
  // Exact amount in cents = numerator / denominator; all operations use integers.
  const numerator = qScaled * price, denominator = 1000n * basis;
  result.exactAmount = fraction(numerator, denominator * 100n);
  if (!rule.rounding && numerator % denominator !== 0n) {
    add("U_ROUNDING_UNDEFINED", "NetAmount"); return result;
  }
  const expected = rule.rounding ? (2n * numerator + denominator) / (2n * denominator) : numerator / denominator;
  result.expectedAmount = money(expected);
  result.amountStatus = expected === amount ? "observed_equal" : "observed_different";
  if (expected !== amount) add("ITEM_AMOUNT_MISMATCH", "NetAmount");
  if (price === 0n) {
    result.quantityStatus = amount === 0n ? "not_unique" : "unproven";
    add("ZERO_PRICE_NOT_INVERTIBLE", "NetPriceAmount"); return result;
  }
  if (rule.rounding) {
    // Positive half-up cents: N-0.5 <= Q*P/B < N+0.5.
    // Intersect with the documented nonnegative, at-most-three-decimal Q domain.
    const lower = (2n * amount - 1n) * 1000n * basis;
    const minimum = ceilDiv(lower < 0n ? 0n : lower, 2n * price);
    const maximum = ceilDiv((2n * amount + 1n) * 1000n * basis, 2n * price) - 1n;
    const count = maximum >= minimum ? maximum - minimum + 1n : 0n;
    if (count > 0n) result.quantityCandidates = { minimum: quantity(minimum), maximum: quantity(maximum), step: "0.001", count: count.toString() };
    if (count > 1n) {
      result.quantityStatus = "not_unique";
      add("ROUNDED_REVERSE_NOT_UNIQUE", "RequestedQuantity");
    } else if (count === 1n) {
      result.reverseQuantity = fraction(minimum, 1000n);
      result.quantityStatus = minimum === qScaled ? "observed_equal" : "observed_different";
    } else add("NO_QUANTITY_IN_DECLARED_DOMAIN", "RequestedQuantity");
  } else {
    result.reverseQuantity = fraction(amount * basis, price);
    result.quantityStatus = amount * basis * 1000n === qScaled * price ? "observed_equal" : "observed_different";
  }
  return result;
}
