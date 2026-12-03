import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { checkSapPositionArithmetic } from "../.bridge-test-build/bridge-sap-position-check.js";
import { adaptSapOrderSnapshots } from "../.bridge-test-build/bridge-sap-snapshot-adapter.js";

// Expected outcomes fixed from the documented synthetic R4/F-19 contract.
// These known regression cases are not a new blind test or SAP live evidence.
const scope = "declared-synthetic:ZSYNTH_SALES_ORDER_SRV:one-snapshot";
const reference = "synthetic-A-README:R4";
const rule = { id: "quantity-times-price-over-basis-v1", reference, sourceScope: scope };
const rounded = { ...rule, rounding: { mode: "half_up", scale: 2, reference: "constructed-test:half-up-cents" } };
const bytes = readFileSync(new URL("./fixtures/sap/synthetic-A-SalesOrderItem.json", import.meta.url));
const fixtureHash = "3d517d17da58994750bb4431dad20ca437938d18469395bd1fc724a26afbe873";
const original = JSON.parse(bytes).d.results[27];
const pointer = "/d/results/27";
const input = (changes = {}) => ({
  sourceScope: scope, reference: `sha256:${fixtureHash}`, path: pointer,
  values: { ...structuredClone(original), ...changes },
  fieldPaths: Object.fromEntries(Object.keys(original).map(field => [field, `${pointer}/${field}`])),
});
function check(row = input(), contract = rule) {
  const before = structuredClone(row);
  const output = checkSapPositionArithmetic(row, contract);
  assert.deepEqual(row, before, "source values and addresses must not change");
  assert.equal(output.inputs.RequestedQuantity.original, row.values.RequestedQuantity);
  assert.equal(output.inputs.RequestedQuantity.path, `${pointer}/RequestedQuantity`);
  assert.equal(output.sourceReference, row.reference);
  assert.equal(output.ruleReference, contract.reference);
  assert.equal(output.suggestedQuantity, null);
  assert.equal(output.releaseAuthority, "none");
  assert.equal(output.writePolicy, "forbidden");
  return output;
}
const codes = output => output.findings.map(f => f.code);

test("F-19 original fixture is hash-bound and remains 7.000 at item index 27", () => {
  assert.equal(createHash("sha256").update(bytes).digest("hex"), fixtureHash);
  assert.equal(original.SalesOrder, "9000000014");
  assert.equal(original.SalesOrderItem, "000010");
  assert.equal(original.RequestedQuantity, "7.000");
  assert.equal(original.NetPriceAmount, "1.00");
  assert.equal(original.NetPriceQuantity, "3");
  assert.equal(original.NetAmount, "2.33");
});

test("F-19: undefined rounding blocks amount and reverse conclusions, not a 6.990 correction", () => {
  const result = check();
  assert.equal(result.amountStatus, "unproven");
  assert.equal(result.quantityStatus, "unproven");
  assert.deepEqual(result.exactAmount, { numerator: "7", denominator: "3" });
  assert.equal(result.expectedAmount, null);
  assert.equal(result.reverseQuantity, null);
  assert.equal(result.quantityCandidates, null);
  assert.equal(result.roundingRule, null);
  assert.deepEqual(result.findings, [{ code: "U_ROUNDING_UNDEFINED", path: `${pointer}/NetAmount` }]);
});

test("exact 84.00 at 1.20 per 1 gives 70, as a countercalculation only", () => {
  const result = check(input({ RequestedQuantity: "70.000", NetPriceAmount: "1.20", NetPriceQuantity: "1", NetAmount: "84.00" }));
  assert.equal(result.amountStatus, "observed_equal");
  assert.equal(result.quantityStatus, "observed_equal");
  assert.deepEqual(result.reverseQuantity, { numerator: "70", denominator: "1" });
  assert.deepEqual(result.findings, []);
});

test("explicit half-up rule makes F-19 amount consistent but leaves 30 possible quantities", () => {
  const result = check(input(), rounded);
  assert.deepEqual(result.roundingRule, rounded.rounding);
  assert.notEqual(result.roundingRule, rounded.rounding);
  assert.equal(result.amountStatus, "observed_equal");
  assert.equal(result.expectedAmount, "2.33");
  assert.equal(result.quantityStatus, "not_unique");
  assert.equal(result.reverseQuantity, null);
  assert.deepEqual(result.quantityCandidates, { minimum: "6.975", maximum: "7.004", step: "0.001", count: "30" });
  assert.deepEqual(codes(result), ["ROUNDED_REVERSE_NOT_UNIQUE"]);
});

test("F-19 rounding interval boundaries are checked forward with separately fixed expectations", () => {
  for (const [q, expected, status] of [["6.974", "2.32", "observed_different"], ["6.975", "2.33", "observed_equal"], ["6.990", "2.33", "observed_equal"], ["7.000", "2.33", "observed_equal"], ["7.004", "2.33", "observed_equal"], ["7.005", "2.34", "observed_different"]]) {
    const result = check(input({ RequestedQuantity: q }), rounded);
    assert.equal(result.expectedAmount, expected, q);
    assert.equal(result.amountStatus, status, q);
  }
});

test("a supplied quantity inconsistent with an exact amount is reported at the amount, never rewritten", () => {
  const result = check(input({ RequestedQuantity: "70.000", NetPriceAmount: "1.20", NetPriceQuantity: "1", NetAmount: "99.99" }));
  assert.equal(result.amountStatus, "observed_different");
  assert.equal(result.expectedAmount, "84.00");
  assert.equal(result.quantityStatus, "observed_different");
  assert.deepEqual(result.findings, [{ code: "ITEM_AMOUNT_MISMATCH", path: `${pointer}/NetAmount` }]);
});

for (const missing of ["absent", null, "", undefined]) test(`missing price basis ${String(missing)} never defaults to 1`, () => {
  const row = input();
  if (missing === "absent") delete row.values.NetPriceQuantity;
  else row.values.NetPriceQuantity = missing;
  const result = check(row);
  assert.equal(result.amountStatus, "unproven");
  assert.equal(result.reverseQuantity, null);
  assert.deepEqual(result.findings, [{ code: "MISSING_FIELD", path: `${pointer}/NetPriceQuantity` }]);
});

for (const basis of ["0", "-1", "1.0", 1]) test(`invalid price basis ${JSON.stringify(basis)} is rejected`, () => {
  assert.ok(codes(check(input({ NetPriceQuantity: basis }))).includes("FORMAT_ERROR"));
});

test("price basis 100 is respected", () => {
  const result = check(input({ RequestedQuantity: "250.000", NetPriceAmount: "12.00", NetPriceQuantity: "100", NetAmount: "30.00" }));
  assert.equal(result.amountStatus, "observed_equal");
  assert.deepEqual(result.reverseQuantity, { numerator: "250", denominator: "1" });
});

test("0.10 times 3 is exact decimal arithmetic", () => {
  assert.equal(check(input({ RequestedQuantity: "3", NetPriceAmount: "0.10", NetPriceQuantity: "1", NetAmount: "0.30" })).amountStatus, "observed_equal");
});

test("amounts above Number safe integer range retain cent precision", () => {
  const result = check(input({ RequestedQuantity: "1", NetPriceAmount: "90071992547409.93", NetPriceQuantity: "1", NetAmount: "90071992547409.94" }));
  assert.equal(result.amountStatus, "observed_different");
  assert.equal(result.expectedAmount, "90071992547409.93");
});

test("zero is a value; zero price cannot reconstruct a unique quantity", () => {
  const result = check(input({ NetPriceAmount: "0.00", NetAmount: "0.00" }));
  assert.equal(result.amountStatus, "observed_equal");
  assert.equal(result.quantityStatus, "not_unique");
  assert.equal(result.reverseQuantity, null);
  assert.deepEqual(codes(result), ["ZERO_PRICE_NOT_INVERTIBLE"]);
});

test("zero quantity with a positive price can be checked exactly", () => {
  const result = check(input({ RequestedQuantity: "0.000", NetAmount: "0.00" }));
  assert.equal(result.amountStatus, "observed_equal");
  assert.deepEqual(result.reverseQuantity, { numerator: "0", denominator: "1" });
});

test("unit conversion is not inferred even for familiar unit names", () => {
  const result = check(input({ RequestedQuantityUnit: "KG", NetPriceQuantityUnit: "G" }));
  assert.equal(result.amountStatus, "unproven");
  assert.deepEqual(codes(result), ["U_UNIT_CONVERSION"]);
});

for (const value of ["7,000", "7e0", 7, "7.0000", "9".repeat(129)]) test(`quantity format ${JSON.stringify(value).slice(0,30)} is not guessed`, () => {
  assert.equal(check(input({ RequestedQuantity: value })).amountStatus, "unproven");
});

test("negative prices require a separately documented business meaning", () => {
  assert.deepEqual(codes(check(input({ NetPriceAmount: "-1.00", NetAmount: "-2.33" }))), ["U_SEMANTICS_UNDOCUMENTED"]);
});

test("absent or foreign rule cannot authorize arithmetic", () => {
  for (const contract of [undefined, null, {}, { ...rule, sourceScope: "other:system" }, { ...rule, reference: "" }]) {
    const result = checkSapPositionArithmetic(input(), contract);
    assert.equal(result.amountStatus, "unproven");
    assert.deepEqual(codes(result), ["POSITION_RULE_UNCONFIRMED"]);
  }
});

test("unsupported or undocumented rounding is not silently replaced by half-up", () => {
  for (const rounding of [null, {}, { mode: "half_even", scale: 2, reference: "test:other" }, { mode: "half_up", scale: 2, reference: "" }]) {
    assert.deepEqual(codes(check(input(), { ...rule, rounding })), ["ROUNDING_RULE_UNSUPPORTED"]);
  }
});

test("result evidence is a separate copy of the input", () => {
  const row = input();
  const result = check(row);
  result.inputs.RequestedQuantity.original = "6.990";
  assert.equal(row.values.RequestedQuantity, "7.000");
});

test("documented rounding can yield one quantity on the declared three-decimal grid", () => {
  const result = check(input({ RequestedQuantity: "0.007", NetPriceAmount: "100.00", NetPriceQuantity: "1", NetAmount: "0.70" }), rounded);
  assert.equal(result.amountStatus, "observed_equal");
  assert.equal(result.quantityStatus, "observed_equal");
  assert.equal(result.quantityCandidates.count, "1");
  assert.deepEqual(result.reverseQuantity, { numerator: "7", denominator: "1000" });
});

test("zero rounded amount restricts candidates to nonnegative quantities", () => {
  const result = check(input({ RequestedQuantity: "0.000", NetPriceAmount: "1.00", NetPriceQuantity: "1", NetAmount: "0.00" }), rounded);
  assert.equal(result.amountStatus, "observed_equal");
  assert.deepEqual(result.quantityCandidates, { minimum: "0.000", maximum: "0.004", step: "0.001", count: "5" });
});

test("a rounded amount unreachable on the declared quantity grid has no reverse candidate", () => {
  const result = check(input({ RequestedQuantity: "0.001", NetPriceAmount: "100.00", NetPriceQuantity: "1", NetAmount: "0.01" }), rounded);
  assert.equal(result.amountStatus, "observed_different");
  assert.equal(result.quantityStatus, "unproven");
  assert.equal(result.quantityCandidates, null);
  assert.equal(result.reverseQuantity, null);
  assert.deepEqual(codes(result), ["ITEM_AMOUNT_MISMATCH", "NO_QUANTITY_IN_DECLARED_DOMAIN"]);
});

test("adapter opt-in attaches F-19 findings without resolving catalogue, coverage or release gates", () => {
  const batch = {
    headers: { sourceScope: scope, reference: "synthetic:headers", payload: JSON.parse(readFileSync(new URL("./fixtures/sap/synthetic-A-SalesOrder.json", import.meta.url))) },
    items: { sourceScope: scope, reference: `sha256:${fixtureHash}`, payload: JSON.parse(bytes) },
  };
  const before = structuredClone(batch);
  const defaultResult = adaptSapOrderSnapshots(batch);
  const result = adaptSapOrderSnapshots(batch, { positionRule: rule });
  assert.deepEqual(batch, before);
  assert.deepEqual(result.sourceSnapshot, before);
  assert.deepEqual(defaultResult.positionChecks, []);
  assert.equal(result.positionChecks.length, result.items.length);
  assert.deepEqual(result.positionChecks[27].findings, [{ code: "U_ROUNDING_UNDEFINED", path: `${pointer}/NetAmount` }]);
  assert.equal(result.items[27].values.RequestedQuantity, "7.000");
  assert.deepEqual(result.issues, defaultResult.issues);
  assert.deepEqual(result.orders, defaultResult.orders);
  assert.equal(result.semanticMapping, "UNRESOLVED");
  assert.equal(result.canonicalRecord, null);
  assert.equal(result.releaseAuthority, "none");
  assert.equal(result.writePolicy, "forbidden");
});
