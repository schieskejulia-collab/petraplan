import {
  sapCatalogueEdmxSha256, sapCatalogueVersion,
  sapHeaderKeys, sapHeaderNavigation, sapHeaderProperties,
  sapItemKeys, sapItemNavigation, sapItemProperties,
  type SapCatalogueProperty,
} from "./bridge-sap-catalogue-v1.js";
import { resolveSapCoverage, type VerifiedSapCoverage, type SapReadReceipt, type SapRowOrigin } from "./bridge-sap-coverage-proof.js";
import { checkSapPositionArithmetic, type SapPositionRule, type SapPositionCheck } from "./bridge-sap-position-check.js";

/** These scope/reference declarations provide provenance, never authentication. */
export type SapSnapshotSource = {
  sourceScope: string;
  reference: string;
  payload: unknown;
  status?: "received" | "failed";
  requestedSalesOrders?: readonly string[];
  coverage?: { complete: boolean; evidenceReference: string };
  /** Original receipts and projection origins; trusted only with verified evidence. */
  receipts?: readonly SapReadReceipt[];
  rowOrigins?: SapRowOrigin[];
};
export type SapSnapshotBatch = { headers: SapSnapshotSource; items?: SapSnapshotSource };
export type SapIssue = {
  kind: "structure" | "coverage" | "catalogue" | "meaning";
  code: string;
  source: "headers" | "items" | "batch";
  path: string;
  blockingForCanonicalUse: true;
};
export type SapDecimalObservation = {
  status: "valid" | "missing" | "invalid";
  original: unknown;
  scale: number;
  scaledInteger: string | null;
};
export type SapRowObservation = {
  /** Receipt containing this row; embedded items belong to the header receipt. */
  source: "headers" | "items";
  index: number;
  path: string;
  sourceScope: string;
  reference: string;
  values: Record<string, unknown>;
  fieldPaths: Record<string, string>;
  decimals: Record<string, SapDecimalObservation>;
  unmodelledFields: string[];
  key: string[] | null;
  structurallyValid: boolean;
};
export type SapItemLoadState =
  | "not_loaded" | "deferred" | "not_requested" | "failed" | "invalid"
  | "scope_mismatch" | "ambiguous" | "partial" | "none_observed"
  | "observed" | "loaded_empty" | "loaded_in_declared_scope" | "loaded_in_verified_scope";
export type SapOrderObservation = {
  headerIndex: number;
  salesOrder: string | null;
  candidateItemIndices: number[];
  relationStatus: "candidate_only" | "ambiguous" | "unavailable";
  itemLoadState: SapItemLoadState;
  coverage: "unproven" | "partial" | "caller_declared_complete" | "retrieval_closed" | "verified_complete";
  coverageEvidenceReference?: string;
  amountComparison: "not_comparable" | "observed_equal" | "observed_different";
  itemNetScaledSum: string | null;
};
export type SapSnapshotAdaptation = {
  adapterVersion: "sap-order-snapshot-v3";
  catalogueVersion: string;
  catalogueEdmxSha256: string;
  catalogueBinding: "compiled_catalogue_not_live_metadata";
  sourceSnapshot: SapSnapshotBatch | null;
  headers: SapRowObservation[];
  items: SapRowObservation[];
  orders: SapOrderObservation[];
  /** Optional, separately declared business-rule observations; never a release gate. */
  positionChecks: SapPositionCheck[];
  issues: SapIssue[];
  structurallyReadable: boolean;
  canonicalRecord: null;
  semanticMapping: "UNRESOLVED";
  sourceIdentityVerified: false;
  releaseAuthority: "none";
  writePolicy: "forbidden";
};

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const pointer = (field: string) => field.replaceAll("~", "~0").replaceAll("/", "~1");
const identifier = (value: unknown, length: number): value is string =>
  text(value) && value.length <= length && value === value.trim() && !/[\u0000-\u001f\u007f]/.test(value);

/** Exact decimal observation only; no rounding, Number conversion or unit mapping. */
function decimal(value: unknown, property: SapCatalogueProperty): SapDecimalObservation {
  const scale = property.scale ?? 0;
  const result: SapDecimalObservation = { status: "invalid", original: value, scale, scaledInteger: null };
  if (value === null) return { ...result, status: "missing" };
  if (typeof value !== "string" || value.length > 128) return result;
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) return result;
  const integer = match[2].replace(/^0+/, "");
  const fraction = match[3] ?? "";
  if (fraction.length > scale || integer.length > (property.precision ?? 38) - scale) return result;
  const scaled = BigInt((integer || "0") + fraction.padEnd(scale, "0")) * (match[1] === "-" ? -1n : 1n);
  return { ...result, status: "valid", scaledInteger: scaled.toString() };
}

/**
 * Local adapter for separate or expanded OData V2 collection snapshots, not a live connector.
 * It produces source observations and candidate associations only. Catalogue
 * metadata and equal keys cannot grant business meaning or release authority.
 */
export function adaptSapOrderSnapshots(input: SapSnapshotBatch, options: { coverage?: VerifiedSapCoverage; positionRule?: SapPositionRule } = {}): SapSnapshotAdaptation {
  const issues: SapIssue[] = [];
  const add = (kind: SapIssue["kind"], code: string, source: SapIssue["source"], path: string) =>
    issues.push({ kind, code, source, path, blockingForCanonicalUse: true });
  add("meaning", "SEMANTIC_MAPPING_UNCONFIRMED", "batch", "");
  const verifiedCoverage = resolveSapCoverage(options.coverage, input);
  const rejectedCoverage = options.coverage !== undefined && verifiedCoverage === null;
  if (rejectedCoverage) add("coverage", "COVERAGE_EVIDENCE_REJECTED", "batch", "");
  let sourceSnapshot: SapSnapshotBatch | null = null;
  try { sourceSnapshot = structuredClone(input); }
  catch { add("structure", "UNCLONEABLE_SOURCE", "batch", ""); }
  const result: SapSnapshotAdaptation = {
    adapterVersion: "sap-order-snapshot-v3", catalogueVersion: sapCatalogueVersion,
    catalogueEdmxSha256: sapCatalogueEdmxSha256,
    catalogueBinding: "compiled_catalogue_not_live_metadata",
    sourceSnapshot, headers: [], items: [], orders: [], positionChecks: [], issues,
    structurallyReadable: false, canonicalRecord: null, semanticMapping: "UNRESOLVED",
    sourceIdentityVerified: false, releaseAuthority: "none", writePolicy: "forbidden",
  };
  if (!sourceSnapshot || !object(sourceSnapshot) || !object(sourceSnapshot.headers)) {
    add("structure", "INVALID_BATCH", "batch", "");
    return result;
  }
  const batch = sourceSnapshot;
  if (!verifiedCoverage && (batch.headers.rowOrigins || batch.items?.rowOrigins)) add("coverage", "SOURCE_ORIGINS_UNVERIFIED", "batch", "");

  function readSource(source: SapSnapshotSource, name: "headers" | "items", collectionPath = "/d", origin = name) {
    const firstIssue = issues.length;
    const report = (kind: SapIssue["kind"], code: string, path: string) => add(kind, code, origin, path);
    const empty = { rows: [] as SapRowObservation[], partial: false, valid: false };
    if (!object(source)) { report("structure", "INVALID_SOURCE", collectionPath); return empty; }
    if (!text(source.sourceScope) || !text(source.reference)) {
      report("structure", "SOURCE_CONTEXT_MISSING", collectionPath); return empty;
    }
    if (source.status === "failed") { report("coverage", "FETCH_FAILED", collectionPath); return empty; }
    if (source.status !== undefined && source.status !== "received") {
      report("structure", "INVALID_FETCH_STATUS", collectionPath); return empty;
    }
    if (!object(source.payload) || !object(source.payload.d) || !Array.isArray(source.payload.d.results)) {
      report("structure", "INVALID_ODATA_COLLECTION", `${collectionPath}/results`); return empty;
    }
    const collection = source.payload.d;
    const rows = collection.results as unknown[];
    if (rows.length > 10000) { report("structure", "COLLECTION_LIMIT", `${collectionPath}/results`); return empty; }
    let partial = Object.hasOwn(collection, "__next");
    if (partial) report("coverage", "COLLECTION_HAS_NEXT_OR_INVALID_NEXT", `${collectionPath}/__next`);
    if (Object.hasOwn(collection, "__count")) {
      if (typeof collection.__count !== "string" || !/^\d{1,20}$/.test(collection.__count) || BigInt(collection.__count) < BigInt(rows.length)) {
        partial = true; report("structure", "INVALID_COLLECTION_COUNT", `${collectionPath}/__count`);
      } else if (BigInt(collection.__count) > BigInt(rows.length)) {
        partial = true; report("coverage", "COLLECTION_COUNT_EXCEEDS_ROWS", `${collectionPath}/__count`);
      }
    }
    const properties = name === "headers" ? sapHeaderProperties : sapItemProperties;
    const keys = name === "headers" ? sapHeaderKeys : sapItemKeys;
    const navigations = name === "headers" ? sapHeaderNavigation : sapItemNavigation;
    const required = name === "headers"
      ? ["SalesOrder", "SoldToParty", "SalesOrderDate", "TotalNetAmount", "TransactionCurrency", "OverallSDProcessStatus"]
      : ["SalesOrder", "SalesOrderItem", "Material", "RequestedQuantity", "RequestedQuantityUnit", "RequestedQuantitySAPUnit", "RequestedQuantityISOUnit", "NetAmount", "TransactionCurrency", "SDProcessStatus"];
    const observations: SapRowObservation[] = [];
    rows.forEach((value, index) => {
      const verifiedOrigin = collectionPath === "/d"
        ? (name === "headers" ? verifiedCoverage?.headerOrigins[index] : verifiedCoverage?.itemOrigins[index])
        : undefined;
      const path = verifiedOrigin?.path ?? `${collectionPath}/results/${index}`;
      if (!object(value)) { report("structure", "INVALID_ROW", path); return; }
      const row = structuredClone(value);
      const start = issues.length;
      for (const field of required) if (!Object.hasOwn(row, field)) report("structure", "REQUIRED_FIELD_MISSING", `${path}/${field}`);
      const decimals: Record<string, SapDecimalObservation> = {};
      for (const [field, value] of Object.entries(row)) {
        const property = Object.hasOwn(properties, field) ? properties[field] : undefined;
        if (!property) continue;
        const location = `${path}/${pointer(field)}`;
        if (property.type === "Edm.Decimal") {
          decimals[field] = decimal(value, property);
          if (decimals[field].status !== "valid") report(value === null && property.nullable ? "meaning" : "structure", value === null && property.nullable ? "DECIMAL_VALUE_MISSING" : "INVALID_DECIMAL", location);
        } else if (value === null) {
          if (!property.nullable) report("structure", "NON_NULLABLE_VALUE_MISSING", location);
        } else if (property.type === "Edm.Boolean") {
          if (typeof value !== "boolean") report("structure", "INVALID_BOOLEAN", location);
        } else if (typeof value !== "string" || (property.maxLength !== undefined && value.length > property.maxLength)) {
          report("structure", "INVALID_STRING", location);
        } else if ((property.type === "Edm.DateTime" || property.type === "Edm.DateTimeOffset") && !/^\/Date\(-?\d+(?:[+-]\d{4})?\)\/$/.test(value)) {
          report("structure", "INVALID_ODATA_DATE", location);
        }
      }
      const key = keys.map(field => row[field]);
      const validKey = keys.every((field, i) => identifier(key[i], properties[field].maxLength ?? 200));
      if (!validKey) report("structure", "INVALID_KEY", path);
      if (Object.hasOwn(row, "__metadata") && (!object(row.__metadata) || row.__metadata.type !== `API_SALES_ORDER_SRV.${name === "headers" ? "A_SalesOrderType" : "A_SalesOrderItemType"}`)) {
        report("structure", "ENTITY_TYPE_MISMATCH", `${path}/__metadata`);
      }
      const structurallyValid = !issues.slice(start).some(issue => issue.kind === "structure");
      const unmodelledFields = Object.keys(row).filter(field => field !== "__metadata" && !Object.hasOwn(properties, field) && !navigations.includes(field));
      for (const field of unmodelledFields) report("catalogue", "FIELD_ABSENT_FROM_CATALOGUE", `${path}/${pointer(field)}`);
      observations.push({ source: origin, index, path, sourceScope: source.sourceScope, reference: verifiedOrigin?.reference ?? source.reference, values: row,
        fieldPaths: Object.fromEntries(Object.keys(row).map(field => [field, `${path}/${pointer(field)}`])),
        decimals, unmodelledFields, key: validKey ? key as string[] : null, structurallyValid });
    });
    return { rows: observations, partial, valid: !issues.slice(firstIssue).some(issue => issue.kind === "structure") };
  }

  const headerCollection = readSource(batch.headers, "headers");
  result.headers = headerCollection.rows;
  const itemCollection = batch.items === undefined ? null : readSource(batch.items, "items");
  result.items = itemCollection?.rows ?? [];
  const embedded = new Map<number, ReturnType<typeof readSource>>();
  let embeddedRows = 0;
  for (const header of result.headers) {
    const value = header.values.to_Item;
    // A deferred navigation is not an empty collection. Malformed expansion
    // shapes are retained but must never become usable item observations.
    if (value === undefined || (object(value) && Object.hasOwn(value, "__deferred") && !Object.hasOwn(value, "results"))) continue;
    const path = `${header.path}/to_Item`;
    if (object(value) && Array.isArray(value.results)) embeddedRows += value.results.length;
    if (embeddedRows > 10000) {
      add("structure", "COLLECTION_LIMIT", "headers", `${path}/results`);
      embedded.set(header.index, { rows: [], partial: false, valid: false });
      continue;
    }
    const collection = readSource({ ...batch.headers, payload: { d: value } }, "items", path, "headers");
    if (object(value) && Object.hasOwn(value, "__deferred")) {
      collection.valid = false;
      add("structure", "EMBEDDED_ITEMS_SHAPE_CONFLICT", "headers", path);
    }
    for (const item of collection.rows) if (!header.key || item.key?.[0] !== header.key[0]) {
      collection.valid = false;
      add("structure", "EMBEDDED_ITEM_PARENT_MISMATCH", "headers", `${item.path}/SalesOrder`);
    }
    // Candidate indices address the flattened observation array; provenance
    // remains the original nested pointer, independent of this array index.
    collection.rows.forEach((item, index) => { item.index = result.items.length + index; });
    embedded.set(header.index, collection);
    result.items.push(...collection.rows);
  }
  const mixedSources = batch.items !== undefined && embedded.size > 0;
  if (mixedSources) add("structure", "MIXED_ITEM_SOURCES", "batch", "");
  const sameScope = batch.items === undefined || (text(batch.items.sourceScope) && batch.items.sourceScope === batch.headers.sourceScope);
  if (batch.items && !sameScope) add("structure", "SOURCE_SCOPE_MISMATCH", "items", "");
  const headerByKey = new Map<string, SapRowObservation[]>();
  const itemByKey = new Map<string, SapRowObservation[]>();
  for (const row of result.headers) if (row.key) headerByKey.set(row.key[0], [...(headerByKey.get(row.key[0]) ?? []), row]);
  for (const row of result.items) if (row.key) {
    const key = JSON.stringify(row.key); itemByKey.set(key, [...(itemByKey.get(key) ?? []), row]);
  }
  for (const group of [...headerByKey.values(), ...itemByKey.values()]) if (group.length > 1) {
    for (const row of group) add("structure", "DUPLICATE_SOURCE_KEY", row.source, row.path);
  }
  const requested = batch.items?.requestedSalesOrders;
  const requestScopeValid = requested === undefined || (Array.isArray(requested) && requested.every(key => identifier(key, 10)) && new Set(requested).size === requested.length);
  if (!requestScopeValid) add("structure", "INVALID_REQUEST_SCOPE", "items", "");
  const declaredComplete = batch.items?.coverage?.complete === true && text(batch.items.coverage.evidenceReference) && requested !== undefined && requestScopeValid;
  if (batch.items?.coverage?.complete === true && !declaredComplete) add("coverage", "COVERAGE_DECLARATION_INCOMPLETE", "items", "");
  for (const item of result.items) if (item.key && sameScope) {
    if (!headerByKey.has(item.key[0])) add("structure", "ORPHAN_ITEM", item.source, item.path);
    if (requested && requestScopeValid && !requested.includes(item.key[0])) add("structure", "ITEM_OUTSIDE_REQUEST_SCOPE", item.source, item.path);
  }

  for (const header of result.headers) {
    const embeddedCollection = embedded.get(header.index);
    const activeItems = embeddedCollection ?? itemCollection;
    const key = header.key?.[0] ?? null;
    // A row under a different parent must not become evidence for this order,
    // even if its own SalesOrder happens to name this order.
    const matching = (embeddedCollection?.rows ?? result.items).filter(item => key !== null && item.key?.[0] === key);
    const ambiguous = key !== null && ((headerByKey.get(key)?.length ?? 0) > 1 || matching.some(item => (itemByKey.get(JSON.stringify(item.key))?.length ?? 0) > 1));
    let state: SapItemLoadState;
    const evidencedOrder = verifiedCoverage?.order === key ? verifiedCoverage : null;
    if (!header.structurallyValid || !key || mixedSources || rejectedCoverage) state = "invalid";
    else if (!batch.items && !embeddedCollection) state = ambiguous ? "ambiguous" : object(header.values.to_Item) && object(header.values.to_Item.__deferred) ? "deferred" : "not_loaded";
    else if (!sameScope) state = "scope_mismatch";
    else if (batch.items?.status === "failed") state = "failed";
    else if (!activeItems?.valid || !requestScopeValid) state = "invalid";
    else if (ambiguous) state = "ambiguous";
    else if (requested && !requested.includes(key)) state = "not_requested";
    else if (activeItems.partial) state = "partial";
    else if (evidencedOrder?.canCompare) state = "loaded_in_verified_scope";
    else if (!embeddedCollection && declaredComplete) state = matching.length ? "loaded_in_declared_scope" : "loaded_empty";
    else state = matching.length ? "observed" : "none_observed";
    const usableCandidates = ["observed", "loaded_in_declared_scope", "loaded_in_verified_scope", "loaded_empty", "partial", "none_observed"].includes(state);
    const order: SapOrderObservation = {
      headerIndex: header.index, salesOrder: key,
      candidateItemIndices: usableCandidates ? matching.map(item => item.index) : [],
      relationStatus: state === "ambiguous" ? "ambiguous" : usableCandidates && matching.length ? "candidate_only" : "unavailable",
      itemLoadState: state,
      coverage: state === "loaded_in_verified_scope" ? "verified_complete" : usableCandidates && evidencedOrder ? "retrieval_closed" : state === "partial" ? "partial" : ["loaded_in_declared_scope", "loaded_empty"].includes(state) ? "caller_declared_complete" : "unproven",
      ...(evidencedOrder ? { coverageEvidenceReference: evidencedOrder.reference } : {}),
      amountComparison: "not_comparable", itemNetScaledSum: null,
    };
    if (usableCandidates && matching.length && matching.some(item => !text(item.values.RequestedQuantitySAPUnit) || !text(item.values.Material))) {
      add("meaning", "QUANTITY_UNIT_OR_MATERIAL_UNRESOLVED", "headers", header.path);
    }
    if (usableCandidates && matching.some(item => !text(header.values.TransactionCurrency) || item.values.TransactionCurrency !== header.values.TransactionCurrency)) {
      add("meaning", "CURRENCY_MISMATCH_OR_MISSING", "headers", header.path);
    } else if (["loaded_in_declared_scope", "loaded_in_verified_scope"].includes(state) && matching.length && header.decimals.TotalNetAmount?.status === "valid" && matching.every(item => item.decimals.NetAmount?.status === "valid")) {
      const sum = matching.reduce((total, item) => total + BigInt(item.decimals.NetAmount.scaledInteger!), 0n);
      order.itemNetScaledSum = sum.toString();
      order.amountComparison = sum === BigInt(header.decimals.TotalNetAmount.scaledInteger!) ? "observed_equal" : "observed_different";
      if (order.amountComparison === "observed_different") add("meaning", "AMOUNT_DIFFERENCE_REQUIRES_RULE", "headers", header.path);
    }
    if (order.coverage === "unproven") add("coverage", "ITEM_COVERAGE_UNPROVEN", "headers", header.path);
    if (order.coverage === "retrieval_closed") add("coverage", "SNAPSHOT_CONSISTENCY_UNPROVEN", "headers", header.path);
    result.orders.push(order);
  }
  result.structurallyReadable = !issues.some(issue => issue.kind === "structure");
  if (options.positionRule !== undefined) result.positionChecks = result.items.map(row => checkSapPositionArithmetic(row, options.positionRule));
  return result;
}
