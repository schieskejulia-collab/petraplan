import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { adaptSapOrderSnapshots } from "../.bridge-test-build/bridge-sap-snapshot-adapter.js";

const fixture = name => readFileSync(new URL(`./fixtures/sap/${name}`, import.meta.url));
const raw = fixture("constructed-expanded-order.json");
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const received = payload => ({ sourceScope: "constructed-test:order-1:v2", reference: `sha256:${sha(raw)}`, status: "received", payload });
const expanded = () => ({ headers: received(JSON.parse(raw)) });
const issue = (result, code) => result.issues.filter(i => i.code === code);
const header = batch => batch.headers.payload.d.results[0];
const child = batch => header(batch).to_Item;
const item = batch => child(batch).results[0];

function run(batch) {
  const before = structuredClone(batch);
  const result = adaptSapOrderSnapshots(batch);
  assert.deepEqual(batch, before, "caller input is unchanged");
  assert.deepEqual(result.sourceSnapshot, before, "original envelope remains available");
  assert.equal(result.semanticMapping, "UNRESOLVED");
  assert.equal(result.canonicalRecord, null);
  assert.equal(result.releaseAuthority, "none");
  assert.equal(result.writePolicy, "forbidden");
  return result;
}

function separated({ complete = false } = {}) {
  const batch = expanded();
  batch.items = received({ d: structuredClone(child(batch)) });
  batch.items.requestedSalesOrders = ["1"];
  if (complete) batch.items.coverage = { complete: true, evidenceReference: "test:caller-declaration-only" };
  delete header(batch).to_Item;
  return batch;
}

test("Constructed expanded response is read directly with original item and field addresses", () => {
  const result = run(expanded());
  assert.equal(result.adapterVersion, "sap-order-snapshot-v3");
  assert.equal(result.structurallyReadable, true);
  assert.equal(result.headers.length, 1);
  assert.equal(result.items.length, 1);
  const row = result.items[0];
  assert.deepEqual(row.values, JSON.parse(raw).d.results[0].to_Item.results[0]);
  assert.equal(row.source, "headers");
  assert.equal(row.reference, `sha256:${sha(raw)}`);
  assert.equal(row.path, "/d/results/0/to_Item/results/0");
  assert.equal(row.fieldPaths.NetAmount, "/d/results/0/to_Item/results/0/NetAmount");
  assert.equal(row.decimals.NetAmount.scaledInteger, "12500");
  assert.deepEqual(result.orders[0].candidateItemIndices, [0]);
  assert.equal(result.orders[0].itemLoadState, "observed");
  assert.equal(result.orders[0].coverage, "unproven");
  assert.equal(result.orders[0].amountComparison, "not_comparable");
  assert.equal(issue(result, "EMBEDDED_ITEMS_UNSUPPORTED").length, 0);
  assert.equal(issue(result, "FIELD_ABSENT_FROM_CATALOGUE").length, 2);
});

test("unrecognised SAP extension fields retain their values and nested issue addresses", () => {
  const result = run(expanded());
  assert.deepEqual(result.items[0].unmodelledFields, ["YY1_TestFlag_SDI", "YY1_TestNote_SDI"]);
  assert.ok(issue(result, "FIELD_ABSENT_FROM_CATALOGUE").every(i => i.source === "headers" && i.path.startsWith("/d/results/0/to_Item/results/0/")));
});

test("embedded row and snapshot are independent copies", () => {
  const batch = expanded();
  const result = run(batch);
  result.items[0].values.NetAmount = "1.00";
  assert.equal(item(batch).NetAmount, "12.50");
  assert.equal(result.sourceSnapshot.headers.payload.d.results[0].to_Item.results[0].NetAmount, "12.50");
});

test("separate item collection without coverage remains observed and incomparable", () => {
  const result = run(separated());
  assert.equal(result.structurallyReadable, true);
  assert.equal(result.items[0].source, "items");
  assert.equal(result.items[0].fieldPaths.NetAmount, "/d/results/0/NetAmount");
  assert.equal(result.orders[0].itemLoadState, "observed");
  assert.equal(result.orders[0].amountComparison, "not_comparable");
});

test("existing caller-declared separate coverage permits exact comparison without release", () => {
  const result = run(separated({ complete: true }));
  assert.equal(result.orders[0].coverage, "caller_declared_complete");
  assert.equal(result.orders[0].amountComparison, "observed_equal");
});

test("existing separate amount difference is still reported under declared coverage", () => {
  const batch = separated({ complete: true });
  batch.items.payload.d.results[0].NetAmount = "99.99";
  const result = run(batch);
  assert.equal(result.orders[0].amountComparison, "observed_different");
  assert.equal(issue(result, "AMOUNT_DIFFERENCE_REQUIRES_RULE").length, 1);
});

test("deferred navigation without a retrieved collection remains deferred", () => {
  const batch = expanded();
  header(batch).to_Item = { __deferred: { uri: "test:items-not-retrieved" } };
  const result = run(batch);
  assert.equal(result.items.length, 0);
  assert.equal(result.orders[0].itemLoadState, "deferred");
});

test("absent navigation remains not_loaded", () => {
  const batch = expanded();
  delete header(batch).to_Item;
  assert.equal(run(batch).orders[0].itemLoadState, "not_loaded");
});

test("separate items with deferred header navigation continue to work", () => {
  const batch = separated({ complete: true });
  header(batch).to_Item = { __deferred: { uri: "test:items-retrieved-separately" } };
  assert.equal(run(batch).orders[0].amountComparison, "observed_equal");
});

test("empty expanded collection is an observation, not proof of no items", () => {
  const batch = expanded();
  child(batch).results = [];
  const result = run(batch);
  assert.equal(result.structurallyReadable, true);
  assert.equal(result.orders[0].itemLoadState, "none_observed");
  assert.equal(result.orders[0].coverage, "unproven");
  assert.equal(result.orders[0].amountComparison, "not_comparable");
});

test("matching embedded count does not establish completeness", () => {
  const batch = expanded();
  child(batch).__count = "1";
  assert.equal(run(batch).orders[0].coverage, "unproven");
});

test("header coverage cannot silently authorize embedded amount comparisons", () => {
  const batch = expanded();
  batch.headers.coverage = { complete: true, evidenceReference: "test:header-only" };
  batch.headers.requestedSalesOrders = ["1"];
  assert.equal(run(batch).orders[0].amountComparison, "not_comparable");
});

for (const value of ["test:next-page", "", null, 123]) {
  test(`embedded __next=${JSON.stringify(value)} always prevents complete coverage`, () => {
    const batch = expanded();
    child(batch).__next = value;
    const result = run(batch);
    assert.equal(result.orders[0].itemLoadState, "partial");
    assert.equal(result.orders[0].coverage, "partial");
    assert.equal(result.orders[0].amountComparison, "not_comparable");
    assert.equal(issue(result, "COLLECTION_HAS_NEXT_OR_INVALID_NEXT")[0].path, "/d/results/0/to_Item/__next");
  });
}

test("embedded count exceeding rows records a partial response", () => {
  const batch = expanded();
  child(batch).__count = "2";
  const result = run(batch);
  assert.equal(result.orders[0].itemLoadState, "partial");
  assert.equal(issue(result, "COLLECTION_COUNT_EXCEEDS_ROWS")[0].source, "headers");
});

for (const value of ["0", "invalid", 1, null]) {
  test(`invalid embedded count ${JSON.stringify(value)} invalidates this collection`, () => {
    const batch = expanded();
    child(batch).__count = value;
    const result = run(batch);
    assert.equal(result.orders[0].itemLoadState, "invalid");
    assert.equal(issue(result, "INVALID_COLLECTION_COUNT").length, 1);
  });
}

test("wrong embedded parent is rejected at the original SalesOrder field", () => {
  const batch = expanded();
  item(batch).SalesOrder = "2";
  const result = run(batch);
  assert.equal(result.orders[0].itemLoadState, "invalid");
  assert.deepEqual(issue(result, "EMBEDDED_ITEM_PARENT_MISMATCH").map(i => [i.source, i.path]), [["headers", "/d/results/0/to_Item/results/0/SalesOrder"]]);
});

test("a wrongly nested row is never evidence for a different existing parent", () => {
  const batch = expanded();
  const second = structuredClone(header(batch));
  second.SalesOrder = "2";
  second.to_Item.results = [];
  item(batch).SalesOrder = "2";
  batch.headers.payload.d.results.push(second);
  const result = run(batch);
  assert.equal(result.orders[0].itemLoadState, "invalid");
  assert.equal(result.orders[1].itemLoadState, "none_observed");
  assert.deepEqual(result.orders[1].candidateItemIndices, []);
});

test("duplicate embedded item keys remain ambiguous with both original addresses", () => {
  const batch = expanded();
  child(batch).results.push(structuredClone(item(batch)));
  const result = run(batch);
  assert.equal(result.orders[0].itemLoadState, "ambiguous");
  assert.deepEqual(issue(result, "DUPLICATE_SOURCE_KEY").map(i => i.path), ["/d/results/0/to_Item/results/0", "/d/results/0/to_Item/results/1"]);
});

test("duplicate header keys remain ambiguous for expanded responses", () => {
  const batch = expanded();
  batch.headers.payload.d.results.push(structuredClone(header(batch)));
  const result = run(batch);
  assert.ok(result.orders.every(o => o.itemLoadState === "ambiguous"));
  assert.equal(issue(result, "DUPLICATE_SOURCE_KEY").length, 4);
});

test("simultaneous expanded and separate item receipts are blocked instead of merged", () => {
  const batch = expanded();
  batch.items = received({ d: { results: [structuredClone(item(batch))] } });
  const result = run(batch);
  assert.equal(issue(result, "MIXED_ITEM_SOURCES").length, 1);
  assert.equal(result.orders[0].itemLoadState, "invalid");
  assert.equal(result.orders[0].amountComparison, "not_comparable");
});

test("an empty separate receipt also conflicts with expanded item data", () => {
  const batch = expanded();
  batch.items = received({ d: { results: [] } });
  assert.equal(issue(run(batch), "MIXED_ITEM_SOURCES").length, 1);
});

for (const value of [null, [], {}, { results: null }, { results: {} }, { results: "" }]) {
  test(`malformed expanded shape ${JSON.stringify(value)} remains invalid`, () => {
    const batch = expanded();
    header(batch).to_Item = value;
    const result = run(batch);
    assert.equal(result.orders[0].itemLoadState, "invalid");
    assert.equal(issue(result, "INVALID_ODATA_COLLECTION")[0].path, "/d/results/0/to_Item/results");
  });
}

test("simultaneous deferred and expanded navigation is a shape conflict", () => {
  const batch = expanded();
  child(batch).__deferred = { uri: "test:ambiguous-shape" };
  const result = run(batch);
  assert.equal(result.orders[0].itemLoadState, "invalid");
  assert.equal(issue(result, "EMBEDDED_ITEMS_SHAPE_CONFLICT").length, 1);
});

test("malformed item rows retain their nested locations and invalidate the collection", () => {
  const batch = expanded();
  child(batch).results.push(null);
  const result = run(batch);
  assert.equal(result.orders[0].itemLoadState, "invalid");
  assert.equal(issue(result, "INVALID_ROW")[0].path, "/d/results/0/to_Item/results/1");
});

test("item format errors point to the original nested field", () => {
  const batch = expanded();
  item(batch).NetAmount = "12,50";
  const result = run(batch);
  assert.equal(result.orders[0].itemLoadState, "invalid");
  assert.equal(issue(result, "INVALID_DECIMAL")[0].path, "/d/results/0/to_Item/results/0/NetAmount");
});

test("missing embedded mandatory fields cannot become valid item candidates", () => {
  const batch = expanded();
  delete item(batch).RequestedQuantityUnit;
  const result = run(batch);
  assert.equal(result.orders[0].itemLoadState, "invalid");
  assert.equal(issue(result, "REQUIRED_FIELD_MISSING")[0].path, "/d/results/0/to_Item/results/0/RequestedQuantityUnit");
});

test("unknown item metadata type remains invalid", () => {
  const batch = expanded();
  item(batch).__metadata.type = "other.Service";
  const result = run(batch);
  assert.equal(result.orders[0].itemLoadState, "invalid");
  assert.equal(issue(result, "ENTITY_TYPE_MISMATCH")[0].source, "headers");
});

test("embedded currency mismatch is detected but grants no amount decision", () => {
  const batch = expanded();
  item(batch).TransactionCurrency = "USD";
  const result = run(batch);
  assert.equal(issue(result, "CURRENCY_MISMATCH_OR_MISSING").length, 1);
  assert.equal(result.orders[0].amountComparison, "not_comparable");
});

test("different embedded amount without completeness remains incomparable", () => {
  const batch = expanded();
  item(batch).NetAmount = "99.99";
  const result = run(batch);
  assert.equal(result.orders[0].amountComparison, "not_comparable");
  assert.equal(issue(result, "AMOUNT_DIFFERENCE_REQUIRES_RULE").length, 0);
});

test("failed header receipt does not expose nested rows as received data", () => {
  const batch = expanded();
  batch.headers.status = "failed";
  const result = run(batch);
  assert.equal(result.headers.length, 0);
  assert.equal(result.items.length, 0);
  assert.equal(issue(result, "FETCH_FAILED").length, 1);
});

test("paging and errors of one expanded collection do not contaminate another order", () => {
  const batch = expanded();
  const second = structuredClone(header(batch));
  second.SalesOrder = "2";
  second.to_Item.results[0].SalesOrder = "2";
  child(batch).__count = "bad";
  batch.headers.payload.d.results.push(second);
  const result = run(batch);
  assert.equal(result.orders[0].itemLoadState, "invalid");
  assert.equal(result.orders[1].itemLoadState, "observed");
  assert.deepEqual(result.orders[1].candidateItemIndices, [1]);
  assert.equal(result.items[1].path, "/d/results/1/to_Item/results/0");
});

test("paging of the header collection is not evidence that each embedded item collection is partial", () => {
  const batch = expanded();
  batch.headers.payload.d.__next = "test:more-headers";
  const result = run(batch);
  assert.equal(result.orders[0].itemLoadState, "observed");
  assert.equal(result.orders[0].coverage, "unproven");
});

test("total expanded row limit applies across parents, preserving the original snapshot", () => {
  const batch = expanded();
  const second = structuredClone(header(batch));
  second.SalesOrder = "2";
  second.to_Item.results[0].SalesOrder = "2";
  child(batch).results = Array.from({ length: 10000 }, (_, i) => ({ ...item(batch), SalesOrderItem: String(i + 1) }));
  batch.headers.payload.d.results.push(second);
  const result = run(batch);
  assert.equal(result.items.length, 10000);
  assert.equal(result.orders[1].itemLoadState, "invalid");
  assert.equal(issue(result, "COLLECTION_LIMIT")[0].path, "/d/results/1/to_Item/results");
});

test("separate source scope mismatch still blocks relations", () => {
  const batch = separated();
  batch.items.sourceScope = "another-receipt-scope";
  assert.equal(run(batch).orders[0].itemLoadState, "scope_mismatch");
});

test("known synthetic A keeps its archived 304 issue counts and 18 blocked orders", () => {
  const heads = fixture("synthetic-A-SalesOrder.json");
  const items = fixture("synthetic-A-SalesOrderItem.json");
  assert.equal(sha(heads), "75a3a5de071c8c8471b9c89cf54aa72ae5ec94a1000a67171b8ef9f1c23c497e");
  assert.equal(sha(items), "3d517d17da58994750bb4431dad20ca437938d18469395bd1fc724a26afbe873");
  const result = run({ headers: received(JSON.parse(heads)), items: received(JSON.parse(items)) });
  assert.equal(result.headers.length, 18);
  assert.equal(result.items.length, 31);
  assert.equal(result.issues.length, 304);
  const counts = result.issues.reduce((m, i) => ({ ...m, [i.code]: (m[i.code] ?? 0) + 1 }), {});
  assert.deepEqual(counts, {
    SEMANTIC_MAPPING_UNCONFIRMED: 1, REQUIRED_FIELD_MISSING: 81, INVALID_STRING: 49,
    ENTITY_TYPE_MISMATCH: 49, INVALID_ODATA_DATE: 1, COLLECTION_HAS_NEXT_OR_INVALID_NEXT: 1,
    COLLECTION_COUNT_EXCEEDS_ROWS: 1, FIELD_ABSENT_FROM_CATALOGUE: 93, INVALID_DECIMAL: 2,
    DUPLICATE_SOURCE_KEY: 6, ORPHAN_ITEM: 2, ITEM_COVERAGE_UNPROVEN: 18,
  });
  assert.ok(result.orders.every(o => o.itemLoadState === "invalid" && o.amountComparison === "not_comparable"));
});
