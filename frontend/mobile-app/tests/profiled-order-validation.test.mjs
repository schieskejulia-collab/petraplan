import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { createOrderValidator } from "../../../shared/order-validation/engine.mjs";
import { syntheticOrderProfileV2 as profile } from "../../../shared/order-validation/profiles.mjs";

const copy = value => JSON.parse(JSON.stringify(value));
const hash = value => createHash("sha256").update(value).digest("hex");
const validator = createOrderValidator([profile]);
const id = n => String(n).padStart(10, "0");
const header = (n, total, extra = {}) => ({ SalesOrder: id(n), TotalNetAmount: total, TransactionCurrency: "EUR", ...extra });
const item = (n, position, amount = "10.00", extra = {}) => ({
  SalesOrder: id(n), SalesOrderItem: String(position).padStart(6, "0"),
  RequestedQuantity: "1.000", RequestedQuantityUnit: "PC",
  NetPriceAmount: amount, NetPriceQuantity: "1", NetPriceQuantityUnit: "PC",
  NetAmount: amount, TransactionCurrency: "EUR", ...extra,
});
function capture(heads, lines, options = {}) {
  const p = options.profile ?? profile;
  const base = "https://synthetic.invalid/sap/opu/odata/sap/" + p.service + "/";
  const h = { d: { results: heads, __count: String(options.headerTotal ?? heads.length) } };
  const it = { d: { results: lines, __count: String(options.itemTotal ?? lines.length) } };
  if (options.partialHeaders) h.d.__next = base + p.headers.collection + "?$skiptoken=next";
  if (options.partial) it.d.__next = base + p.items.collection + "?$skiptoken=next";
  const scope = {
    service: p.service, assumptions: [...p.coverage.assumptions],
    requests: [
      { id: "H", collection: p.headers.collection, url: base + p.headers.collection + "?$orderby=" + p.headers.keys.map(k => k + " asc").join(","),
        httpStatus: 200, recordsReturned: heads.length, "d.__count": h.d.__count, "d.__next": h.d.__next ?? null, storedIn: "heads.json" },
      { id: "I", collection: p.items.collection, url: base + p.items.collection + "?$orderby=" + p.items.keys.map(k => k + " asc").join(","),
        httpStatus: 200, recordsReturned: lines.length, "d.__count": it.d.__count, "d.__next": it.d.__next ?? null, storedIn: "items.json" },
    ],
  };
  if (options.partial) scope.requests.push({ id: "I2", collection: p.items.collection, url: it.d.__next, httpStatus: 503, body: null, retried: false, storedIn: null });
  return { profileId: p.id, service: p.service, headersJson: JSON.stringify(h, null, 2) + "\n",
    itemsJson: JSON.stringify(it, null, 2) + "\n", retrievalJson: JSON.stringify(scope, null, 2) + "\n" };
}
function mutateScope(request, fn) {
  const scope = JSON.parse(request.retrievalJson); fn(scope);
  return { ...request, retrievalJson: JSON.stringify(scope) };
}
const findings = (result, code) => result.findings.filter(f => f.code === code);
const run = request => { const result = validator.evaluate(request); assert.deepEqual(result.contractProblems, []); return result; };

test("the four previously missing operator classes produce precise findings", () => {
  const request = capture(
    [header(1, "160.00"), header(2, "60.97"), header(3, "100.00"), header(4, "9.00")],
    [item(1, 10, "100.00"), item(1, 20, "50.00"),
      item(2, 10, "30.97", { RequestedQuantity: "3.000", NetPriceAmount: "9.99" }), item(2, 20, "30.00"),
      item(3, 10, "40.00"), item(3, 20, "60.00", { TransactionCurrency: "USD" })]);
  const result = run(request);
  assert.equal(result.summary.errors, 4);
  assert.equal(findings(result, "TOTAL_MISMATCH").length, 1);
  assert.equal(findings(result, "ITEM_AMOUNT_MISMATCH").length, 1);
  assert.equal(findings(result, "CURRENCY_MISMATCH").length, 1);
  assert.equal(findings(result, "NO_ITEMS").length, 1);
  assert.equal(findings(result, "ITEM_AMOUNT_MISMATCH")[0].observed.expected, "29.97");
  assert.equal(findings(result, "U_CURRENCY_NO_RATE").length, 1);
  assert.equal(findings(result, "TOTAL_MISMATCH")[0].locations[0], "A_SalesOrder:/d/results/0");
  // A wrong calculated item does not create a second wrong supplied-head-total finding.
  assert.equal(findings(result, "TOTAL_MISMATCH").some(f => f.locations.includes("A_SalesOrder:/d/results/1")), false);
});

test("decimal arithmetic stays exact with price units, mixed line units and gaps", () => {
  const result = run(capture([header(1, "60.00")], [
    item(1, 10, "30.00", { RequestedQuantity: "250.000", NetPriceAmount: "12.00", NetPriceQuantity: "100" }),
    item(1, 50, "30.00", { RequestedQuantity: "2.500", RequestedQuantityUnit: "KG", NetPriceQuantityUnit: "KG", NetPriceAmount: "12.00" }),
  ]));
  assert.deepEqual(result.findings, []);
  assert.ok(result.assessments.some(a => a.ruleId === "R4" && a.outcome === "passed"));
  assert.ok(result.assessments.some(a => a.ruleId === "R5" && a.outcome === "passed"));
});

test("duplicate identical and conflicting rows remain conflicts without guessed sums", () => {
  const result = run(capture([header(1, "50.00"), header(2, "62.00")], [
    item(1, 10, "20.00"), item(1, 20, "30.00"), item(1, 20, "30.00"),
    item(2, 10, "22.00"), item(2, 20, "40.00"), item(2, 20, "80.00")]));
  assert.equal(findings(result, "DUP_ITEM_KEY").length, 2);
  assert.equal(findings(result, "DUP_ITEM_KEY")[0].locations.length, 2);
  assert.equal(findings(result, "U_KEY_CONFLICT").length, 2);
  assert.equal(findings(result, "TOTAL_MISMATCH").length, 0);
});

test("duplicate heads cannot be resolved by choosing the matching amount", () => {
  const result = run(capture([header(1, "75.00"), header(1, "85.00")], [item(1, 10, "45.00"), item(1, 20, "30.00")]));
  assert.equal(findings(result, "DUP_HEADER_KEY").length, 1);
  assert.equal(findings(result, "U_KEY_CONFLICT").length, 1);
  assert.equal(findings(result, "U_KEY_CONFLICT")[0].locations.length, 2);
  assert.equal(result.sourceSnapshot.headers.d.results.length, 2);
});

test("a missing parent is an error only with complete declared parent capture", () => {
  const request = capture([header(1, "10.00")], [item(1, 10), item(2, 10)]);
  assert.equal(findings(run(request), "ORPHAN_ITEM").length, 1);
  const unknown = run({ ...request, retrievalJson: undefined });
  assert.equal(findings(unknown, "ORPHAN_ITEM").length, 0);
  assert.equal(findings(unknown, "U_PARENT_COVERAGE_UNPROVEN").length, 1);
});

test("ordered partial capture gives per-parent coverage without inventing missing lines", () => {
  const result = run(capture([header(1, "10.00"), header(2, "9.00"), header(3, "60.00"), header(4, "9.00")],
    [item(1, 10), item(3, 10, "12.00")], { partial: true, itemTotal: 7 }));
  assert.deepEqual(result.coverage.orders.map(o => o.state), ["complete", "complete", "unknown", "unknown"]);
  assert.equal(findings(result, "NO_ITEMS").length, 1);
  assert.equal(findings(result, "TOTAL_MISMATCH").length, 0);
  assert.equal(findings(result, "U_RETRIEVAL_INCOMPLETE").length, 4); // R3/R5 separate.
  assert.ok(result.coverage.orders.every(o => o.independentlyVerified === false && o.conditionalOnDeclaredCapture));
});

test("minimum-presence policy is explicit instead of silently rewriting R3", () => {
  const p = copy(profile); p.id = "witness-profile"; p.version = "2.1.0";
  p.rules.find(r => r.op === "minimum").policy = "witness_suffices";
  const result = createOrderValidator([p]).evaluate(capture([header(3, "60.00")], [item(3, 10, "12.00")], { profile: p, partial: true, itemTotal: 4 }));
  assert.equal(result.findings.filter(f => f.ruleId === "R3").length, 0);
  assert.equal(result.findings.filter(f => f.ruleId === "R5" && f.outcome === "undecidable").length, 1);
});

test("sorting, filter and count contradictions cannot be overridden by complete:true", () => {
  const base = capture([header(1, "10.00"), header(2, "10.00")], [item(1, 10)], { partial: true, itemTotal: 3 });
  const cases = [
    mutateScope(base, s => { s.assumptions = []; }),
    mutateScope(base, s => { s.requests[1].url = s.requests[1].url.replace("asc", "desc"); }),
    mutateScope(base, s => { s.requests[1].url += "&$filter=anything"; }),
    mutateScope(base, s => { s.requests[1].url += "&$select=SalesOrder"; }),
    mutateScope(base, s => { s.requests[1].recordsReturned = 99; }),
    mutateScope(base, s => { s.requests[1].url = s.requests[1].url.replace("/ZSYNTH_SALES_ORDER_SRV/", "/OTHER/"); }),
    mutateScope(base, s => { s.requests[2].httpStatus = 200; }),
  ];
  for (const request of cases) {
    const result = run({ ...request, complete: true });
    assert.equal(result.coverage.items.state, "unknown");
    assert.equal(findings(result, "NO_ITEMS").length, 0);
  }
});

test("observed out-of-order partial rows lose coverage, not a fabricated data error", () => {
  const result = run(capture([header(1, "10.00"), header(2, "10.00")], [item(2, 10), item(1, 10)], { partial: true, itemTotal: 4 }));
  assert.equal(result.coverage.items.state, "unknown");
  assert.equal(result.coverage.items.reason, "ORDERING_NOT_OBSERVED");
  assert.equal(findings(result, "NO_ITEMS").length, 0);
});

test("unit conversion, rounding and negative legality remain individually undecidable", () => {
  const result = run(capture([header(1, "3.00"), header(2, "2.33"), header(3, "-10.00")], [
    item(1, 10, "3.00", { RequestedQuantity: "2.000", RequestedQuantityUnit: "KG", NetPriceAmount: "1.50", NetPriceQuantity: "1000", NetPriceQuantityUnit: "G" }),
    item(2, 10, "2.33", { RequestedQuantity: "7.000", NetPriceAmount: "1.00", NetPriceQuantity: "3" }),
    item(3, 10, "-10.00"),
  ]));
  assert.equal(result.summary.errors, 0);
  for (const code of ["U_UNIT_CONVERSION", "U_ROUNDING_UNDEFINED", "U_SEMANTICS_UNDOCUMENTED"]) assert.equal(findings(result, code).length, 1);
});

test("invalid formats and missing fields suppress only dependent calculations", () => {
  const missing = item(2, 10, "20.00"); delete missing.RequestedQuantityUnit;
  const result = run(capture([header(1, "34.99", { CreationDate: "2026-11-06" }), header(2, "20.00")], [
    item(1, 10, "15.00", { RequestedQuantity: "1,5" }), item(1, 20, "19.99", { NetAmount: 19.99 }), missing,
  ]));
  assert.equal(findings(result, "FORMAT_ERROR").length, 3);
  assert.equal(findings(result, "MISSING_FIELD").length, 1);
  assert.equal(findings(result, "ITEM_AMOUNT_MISMATCH").length, 0);
  assert.equal(findings(result, "TOTAL_MISMATCH").length, 0);
  assert.ok(result.assessments.some(a => a.ruleId === "R5" && a.outcome === "not_evaluated"));
  assert.ok(result.assessments.some(a => a.ruleId === "R5" && a.outcome === "passed"));
});

test("unknown optional fields, status codes and technical metadata are preserved", () => {
  const request = capture([header(1, "10.00", { OverallSDProcessStatus: "S3", __metadata: { type: "DIFFERENT" }, extra: false })],
    [item(1, 50, "10.00", { SDProcessStatus: "S1", customNull: null, customEmpty: "" })]);
  const result = run(request);
  assert.deepEqual(result.findings, []);
  assert.deepEqual(result.sourceSnapshot.headers, JSON.parse(request.headersJson));
  assert.deepEqual(result.sourceSnapshot.items, JSON.parse(request.itemsJson));
  assert.equal(result.sourceSnapshot.items.d.results[0].customNull, null);
  assert.equal(result.sourceSnapshot.items.d.results[0].customEmpty, "");
  assert.equal(result.sourceHashes.headers, hash(request.headersJson));
});

test("same operators work with renamed fields, keys, collections, service and references", () => {
  const p = copy(profile); p.id = "another-erp"; p.version = "1.0.0"; p.service = "OTHER_ERP";
  p.headers.collection = "Orders"; p.items.collection = "Lines";
  const rename = { SalesOrder: "order_ref", SalesOrderItem: "line_ref", TotalNetAmount: "total_value", NetAmount: "line_value", RequestedQuantity: "units", NetPriceAmount: "rate", NetPriceQuantity: "rate_per", RequestedQuantityUnit: "unit_code", NetPriceQuantityUnit: "rate_unit", TransactionCurrency: "ccy" };
  for (const role of ["headers", "items"]) {
    p[role].fields = Object.fromEntries(Object.entries(p[role].fields).map(([k, v]) => [rename[k] ?? k, v]));
    p[role].keys = p[role].keys.map(k => rename[k] ?? k);
  }
  p.relationPairs = p.relationPairs.map(pair => pair.map(k => rename[k] ?? k));
  for (const r of p.rules) {
    for (const k of ["quantity", "price", "priceQuantity", "amount", "unit", "priceUnit", "headerAmount", "itemAmount", "headerCurrency", "itemCurrency"]) if (r[k]) r[k] = rename[r[k]] ?? r[k];
    if (r.fields) r.fields = r.fields.map(f => rename[f] ?? f);
  }
  const renameRow = row => Object.fromEntries(Object.entries(row).map(([k, v]) => [rename[k] ?? k, v]));
  const request = capture([renameRow(header(7, "11.00"))], [renameRow(item(7, 70, "10.00"))], { profile: p });
  const result = createOrderValidator([p]).evaluate(request);
  assert.deepEqual(result.contractProblems, []);
  assert.equal(result.summary.errors, 1);
  assert.equal(findings(result, "TOTAL_MISMATCH")[0].locations[0], "Orders:/d/results/0");
  assert.equal(result.profile.id, p.id);
  assert.equal(result.sourceIdentityVerified, false);
});

test("unavailable profiles and source mismatch never fall back to a convenient profile", () => {
  const request = capture([header(1, "10.00")], [item(1, 10)]);
  for (const next of [{ ...request, profileId: "unknown" }, { ...request, service: "OTHER" }, { ...request, profile: profile }, { ...request, rules: [] }]) {
    const result = validator.evaluate(next);
    assert.equal(result.contractProblems.length, 1);
    assert.equal(result.findings.length, 0);
    assert.equal(result.releaseAuthority, "none");
  }
});

test("empty, unsupported or unversioned rule configurations are rejected", () => {
  const variants = [
    p => { p.rules = []; }, p => { p.version = ""; }, p => { p.evidenceReferences = []; },
    p => { p.purpose = "production-approved"; }, p => { p.rules[0].op = "execute-code"; }, p => { p.rules[0].tolerance = 1; },
    p => { p.items.keys.push(p.items.keys[0]); }, p => { p.items.fields.NetAmount.maxScale = 999; },
  ];
  for (const change of variants) { const p = copy(profile); change(p); assert.throws(() => createOrderValidator([p])); }
  assert.throws(() => createOrderValidator([profile, profile]), /DUPLICATE_PROFILE_ID/);
});

test("registry mutations cannot rewrite the pinned profile and findings bind its hash", () => {
  const p = copy(profile), v = createOrderValidator([p]);
  const request = capture([header(1, "11.00")], [item(1, 10)]);
  const before = v.evaluate(request);
  assert.equal(before.profile.sha256, "c574c201d5ba3fdcf4c9e76f938de5fc02b57991b7ec816696ef69920cb43d30");
  p.headers.fields.TotalNetAmount.maxScale = 6;
  const after = v.evaluate(request);
  assert.equal(after.profile.sha256, before.profile.sha256);
  assert.equal(after.findings[0].basis.profileSha256, after.profile.sha256);
  assert.equal(after.findings[0].basis.sourceHashes.headers, hash(request.headersJson));
  assert.notEqual(createOrderValidator([p]).evaluate(request).profile.sha256, before.profile.sha256);
  assert.ok(Object.isFrozen(after) && Object.isFrozen(after.sourceSnapshot.headers));
});

test("duplicate JSON object members including escaped spellings are rejected", () => {
  const request = capture([header(1, "10.00")], [item(1, 10)]);
  const raw = request.headersJson.replace('"SalesOrder":', '"SalesOrder":"ignored", "Sales\\u004frder":');
  assert.equal(validator.evaluate({ ...request, headersJson: raw }).contractProblems[0].code, "DUPLICATE_JSON_MEMBER");
  const malformed = validator.evaluate({ ...request, itemsJson: "{" });
  assert.equal(malformed.contractProblems[0].code, "INVALID_JSON_INPUT");
});

test("caller completeness and empty findings never create release/write authority", () => {
  const result = run({ ...capture([header(1, "10.00")], [item(1, 10)]), complete: true, releaseAllowed: true });
  assert.deepEqual(result.findings, []);
  assert.equal(result.releaseAuthority, "none");
  assert.equal(result.writePolicy, "forbidden");
  assert.equal(result.canonicalRecord, null);
  assert.equal(result.sourceIdentityVerified, false);
});


test("malformed parent references do not become fabricated missing children or totals", () => {
  const result = run(capture([header(1, "20.00")], [item(1, 10), item(1, 20, "10.00", { SalesOrder: 1 })]));
  assert.equal(result.coverage.items.state, "unknown");
  assert.equal(findings(result, "FORMAT_ERROR").length, 1);
  assert.equal(findings(result, "TOTAL_MISMATCH").length, 0);
  assert.equal(findings(result, "NO_ITEMS").length, 0);
});
test("malformed parent keys prevent an orphan claim and bad child identity prevents sums", () => {
  const parent = run(capture([header(1, "10.00", { SalesOrder: 1 })], [item(1, 10)]));
  assert.equal(parent.coverage.headers.state, "unknown");
  assert.equal(findings(parent, "ORPHAN_ITEM").length, 0);
  const child = run(capture([header(1, "20.00")], [item(1, 10, "10.00", { SalesOrderItem: "bad" })]));
  assert.equal(findings(child, "TOTAL_MISMATCH").length, 0);
  assert.ok(child.assessments.some(a => a.ruleId === "R5" && a.outcome === "not_evaluated"));
});


test("TypeScript consumers see explicit unknown input and no release authority", () => {
  const dir = mkdtempSync(join(tmpdir(), "petraplan-profile-types-"));
  try {
    const file = join(dir, "consumer.mts");
    const modulePath = fileURLToPath(new URL("../../../shared/order-validation/engine.mjs", import.meta.url));
    writeFileSync(file, 'import { createOrderValidator } from ' + JSON.stringify(modulePath) + ';\n'
      + 'const result = createOrderValidator([]).evaluate({profileId:"unknown",service:"x",headersJson:"{}",itemsJson:"{}"});\n'
      + 'const authority: "none" = result.releaseAuthority;\n'
      + 'const identity: false = result.sourceIdentityVerified;\n'
      + 'const canonical: null = result.canonicalRecord;\n'
      + '// @ts-expect-error frozen output is not writable\n'
      + 'result.releaseAuthority = "granted";\n');
    const compiler = fileURLToPath(new URL("../node_modules/typescript/bin/tsc", import.meta.url));
    const result = spawnSync(process.execPath, [compiler, file, "--noEmit", "--strict", "--skipLibCheck", "--target", "ES2022", "--module", "NodeNext", "--moduleResolution", "NodeNext"], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CLI preserves archives, checks reconstruction hashes and refuses overwrite", () => {
  const dir = mkdtempSync(join(tmpdir(), "petraplan-profile-review-"));
  try {
    const request = capture([header(1, "11.00")], [item(1, 10)]);
    const archive = { inputHashes: { SalesOrder: hash(request.headersJson), SalesOrderItem: hash(request.itemsJson), retrieval_scope: hash(request.retrievalJson) },
      result: { sourceSnapshot: { headers: { payload: JSON.parse(request.headersJson) }, items: { payload: JSON.parse(request.itemsJson) } } },
      retrievalScopeProvidedToRunnerButNotConsumedByAdapter: JSON.parse(request.retrievalJson) };
    const input = join(dir, "input.json"), output = join(dir, "new-review.json"), bytes = JSON.stringify(archive, null, 2) + "\n";
    writeFileSync(input, bytes);
    const cli = fileURLToPath(new URL("../../../scripts/profiled-order-review.mjs", import.meta.url));
    const args = [cli, "--report", input, "--expected-report-sha", hash(bytes), "--output", output];
    const first = spawnSync(process.execPath, args, { encoding: "utf8" });
    assert.equal(first.status, 0, first.stderr);
    const result = JSON.parse(readFileSync(output, "utf8"));
    assert.equal(result.validation.summary.errors, 1);
    assert.equal(result.archiveBasis.originalInputHashesMatched, true);
    assert.equal(result.archiveBasis.sourceAuthenticityProven, false);
    assert.equal(hash(readFileSync(input)), hash(bytes));
    assert.notEqual(spawnSync(process.execPath, args, { encoding: "utf8" }).status, 0);
    assert.notEqual(spawnSync(process.execPath, [cli, "--report", input, "--expected-report-sha", "0".repeat(64), "--output", join(dir, "bad.json")], { encoding: "utf8" }).status, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
