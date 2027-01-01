import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import {
  canonicalSapJson, createSapEvidenceReader, verifySapCoverageEvidence,
} from "../.bridge-test-build/bridge-sap-coverage-proof.js";
import { adaptSapOrderSnapshots } from "../.bridge-test-build/bridge-sap-snapshot-adapter.js";
import { sapCatalogueEdmxSha256 } from "../.bridge-test-build/bridge-sap-catalogue-v1.js";

// Every positive profile, key and source response in these tests is constructed.
// No production/SAP atomicity guarantee is inferred from this fixture.
const fixture = JSON.parse(readFileSync(new URL("./fixtures/sap/constructed-expanded-order.json", import.meta.url)));
const pair = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
const encoder = new TextEncoder();
const clone = value => structuredClone(value);
const profile = (consistency = { kind: "atomic_expansion", contractReference: "test-only:atomic-fixture" }) => ({
  id: "constructed-profile", version: "1", origin: "https://sap-fixture.invalid",
  servicePath: "/odata/test", sourceScope: "constructed:tenant-a",
  catalogueEdmxSha256: sapCatalogueEdmxSha256,
  contractReference: "test-only:service-contract", maxAgeMs: 60000, maxPages: 10, consistency,
});
const trustFor = p => ({ keys: new Map([["test-reader", pair.publicKey]]), keyProfiles: new Map([["test-reader", [p.id]]]), profiles: new Map([[p.id, p]]) });
const response = (url, body, snapshotToken = null) => ({ url, status: 200, contentType: "application/json;charset=utf-8", body: JSON.stringify(body), snapshotToken });
const parent = () => { const h = clone(fixture.d.results[0]); delete h.to_Item; return h; };
const row = () => clone(fixture.d.results[0].to_Item.results[0]);

async function expanded(p = profile(), body = clone(fixture)) {
  const calls = [];
  const reader = createSapEvidenceReader(p, "test-reader", pair.privateKey, async url => { calls.push(url); return response(url, body); });
  return { ...await reader("1"), profile: p, trust: trustFor(p), calls };
}
async function separate({ p = profile({ kind: "snapshot_header", name: "x-test-snapshot", contractReference: "test-only:snapshot-fixture" }), pages = [{ d: { results: [row()] } }], snapshots, header = parent() } = {}) {
  const calls = [];
  const reader = createSapEvidenceReader(p, "test-reader", pair.privateKey, async url => {
    calls.push(url);
    return response(url, calls.length === 1 ? { d: header } : pages[calls.length - 2], snapshots ? snapshots[calls.length - 1] : "test-snapshot-a");
  });
  return { ...await reader("1", "separate"), profile: p, trust: trustFor(p), calls };
}
async function verify(capture) {
  const result = await verifySapCoverageEvidence(capture.batch, capture.evidence, capture.trust);
  assert.equal(result.status, "verified", result.reason);
  return result;
}
function adapt(batch, proof) {
  const before = clone(batch);
  const result = adaptSapOrderSnapshots(batch, { coverage: proof });
  assert.deepEqual(batch, before);
  assert.deepEqual(result.sourceSnapshot, before);
  assert.equal(result.canonicalRecord, null);
  assert.equal(result.releaseAuthority, "none");
  assert.equal(result.semanticMapping, "UNRESOLVED");
  assert.equal(result.writePolicy, "forbidden");
  return result;
}
async function resign(capture, mutate) {
  const payload = JSON.parse(capture.evidence.payload);
  mutate(payload);
  const text = JSON.stringify(payload);
  const signature = new Uint8Array(await crypto.subtle.sign("Ed25519", pair.privateKey, encoder.encode(text)));
  return { ...capture.evidence, payload: text, signature: btoa(String.fromCharCode(...signature)) };
}

test("signed exact expanded receipt opens observed comparison only under configured atomicity", async () => {
  const capture = await expanded();
  const result = await verify(capture);
  assert.equal(result.canCompare, true);
  const output = adapt(capture.batch, result.proof);
  assert.equal(output.orders[0].coverage, "verified_complete");
  assert.equal(output.orders[0].amountComparison, "observed_equal");
  assert.equal(output.items[0].fieldPaths.NetAmount, "/d/results/0/to_Item/results/0/NetAmount");
  assert.equal(capture.calls.length, 1);
  assert.ok(!new URL(capture.calls[0]).searchParams.has("$top"));
});

test("closed retrieval without documented consistency stays incomparable", async () => {
  const capture = await expanded(profile({ kind: "unproven" }));
  const verified = await verify(capture);
  assert.equal(verified.canCompare, false);
  const result = adapt(capture.batch, verified.proof);
  assert.equal(result.orders[0].coverage, "retrieval_closed");
  assert.equal(result.orders[0].amountComparison, "not_comparable");
  assert.ok(result.issues.some(i => i.code === "SNAPSHOT_CONSISTENCY_UNPROVEN"));
});

test("shared documented snapshot across separate receipts opens exact comparison", async () => {
  const capture = await separate();
  const { proof } = await verify(capture);
  const result = adapt(capture.batch, proof);
  assert.equal(result.orders[0].amountComparison, "observed_equal");
  assert.equal(result.headers[0].path, "/d");
  assert.equal(result.headers[0].fieldPaths.TotalNetAmount, "/d/TotalNetAmount");
  assert.equal(result.items[0].reference, "sha256:" + capture.batch.items.receipts[0].bodySha256);
});

test("separate header may retain its original deferred item navigation", async () => {
  const h = parent(); h.to_Item = { __deferred: { uri: "test:deferred-item-link" } };
  const capture = await separate({ header: h });
  const { proof } = await verify(capture);
  assert.equal(adapt(capture.batch, proof).orders[0].amountComparison, "observed_equal");
});

test("all continuation pages are read; each row retains its own original receipt and pointer", async () => {
  const a = row(); a.NetAmount = "5.00";
  const b = row(); b.SalesOrderItem = "20"; b.NetAmount = "7.50";
  const capture = await separate({ pages: [
    { d: { results: [a], __count: "2", __next: "?%24skiptoken=opaque-test-token" } },
    { d: { results: [b], __count: "2" } },
  ] });
  const { proof } = await verify(capture);
  const result = adapt(capture.batch, proof);
  assert.equal(result.items.length, 2);
  assert.equal(result.orders[0].amountComparison, "observed_equal");
  assert.deepEqual(result.items.map(i => i.path), ["/d/results/0", "/d/results/0"]);
  assert.notEqual(result.items[0].reference, result.items[1].reference);
  assert.deepEqual(result.orders[0].candidateItemIndices, [0, 1]);
  assert.equal(new URL(capture.calls[2]).searchParams.get("$skiptoken"), "opaque-test-token");
});

test("same count with changed snapshot cannot authorize comparison", async () => {
  const capture = await separate({ snapshots: ["test-snapshot-a", "test-snapshot-b"] });
  const result = await verify(capture);
  assert.equal(result.canCompare, false);
  assert.equal(adapt(capture.batch, result.proof).orders[0].amountComparison, "not_comparable");
});

test("missing snapshot token does not establish a shared version", async () => {
  const capture = await separate({ snapshots: [null, null] });
  assert.equal((await verify(capture)).canCompare, false);
});

test("empty complete scoped receipt is not turned into a business NO_ITEMS error", async () => {
  const capture = await separate({ pages: [{ d: { results: [], __count: "0" } }] });
  const { proof } = await verify(capture);
  const result = adapt(capture.batch, proof);
  assert.equal(result.orders[0].coverage, "verified_complete");
  assert.equal(result.items.length, 0);
  assert.ok(!result.issues.some(i => i.code === "NO_ITEMS"));
});

test("a valid source receipt can expose a different amount without granting a release", async () => {
  const body = clone(fixture); body.d.results[0].to_Item.results[0].NetAmount = "99.99";
  const capture = await expanded(profile(), body);
  const { proof } = await verify(capture);
  assert.equal(adapt(capture.batch, proof).orders[0].amountComparison, "observed_different");
});

test("JSON flags and copied runtime proof cannot impersonate verified evidence", async () => {
  const capture = await expanded();
  const { proof } = await verify(capture);
  for (const forged of [{ complete: true, canCompare: true }, JSON.parse(JSON.stringify(proof))]) {
    const result = adapt(capture.batch, forged);
    assert.ok(result.issues.some(i => i.code === "COVERAGE_EVIDENCE_REJECTED"));
    assert.equal(result.orders[0].amountComparison, "not_comparable");
  }
});

test("changing the batch after verification invalidates its runtime capability", async () => {
  const capture = await expanded();
  const { proof } = await verify(capture);
  capture.batch.headers.payload.d.results[0].TotalNetAmount = "99.99";
  const result = adapt(capture.batch, proof);
  assert.ok(result.issues.some(i => i.code === "COVERAGE_EVIDENCE_REJECTED"));
});

test("a grant for another order/batch cannot be transplanted", async () => {
  const capture = await expanded();
  const { proof } = await verify(capture);
  const other = clone(capture.batch); other.headers.payload.d.results[0].SalesOrder = "2";
  assert.equal(adapt(other, proof).orders[0].amountComparison, "not_comparable");
});

test("unsigned claimed complete evidence is rejected", async () => {
  const capture = await expanded();
  const result = await verifySapCoverageEvidence(capture.batch, { complete: true }, capture.trust);
  assert.equal(result.status, "rejected");
  assert.equal(result.reason, "EVIDENCE_SHAPE_INVALID");
});

test("tampering signed payload is rejected before trusting its contents", async () => {
  const capture = await expanded();
  const evidence = { ...capture.evidence, payload: capture.evidence.payload.replace('"order":"1"', '"order":"2"') };
  const result = await verifySapCoverageEvidence(capture.batch, evidence, capture.trust);
  assert.equal(result.reason, "EVIDENCE_SIGNATURE_INVALID");
});

test("unrecognised reader and service profile remain untrusted", async () => {
  const capture = await expanded();
  capture.trust.keys.clear();
  assert.equal((await verifySapCoverageEvidence(capture.batch, capture.evidence, capture.trust)).reason, "UNTRUSTED_READER_KEY");
  capture.trust = trustFor(capture.profile); capture.trust.profiles.clear();
  assert.equal((await verifySapCoverageEvidence(capture.batch, capture.evidence, capture.trust)).reason, "UNTRUSTED_SERVICE_PROFILE");
});

test("reader keys are authorised per service profile", async () => {
  const capture = await expanded(); capture.trust.keyProfiles.clear();
  assert.equal((await verifySapCoverageEvidence(capture.batch, capture.evidence, capture.trust)).reason, "READER_PROFILE_NOT_AUTHORIZED");
});

test("key/profile revocation is checked again when the adapter uses a proof", async () => {
  const capture = await expanded(); const { proof } = await verify(capture);
  capture.trust.keyProfiles.clear();
  assert.ok(adapt(capture.batch, proof).issues.some(i => i.code === "COVERAGE_EVIDENCE_REJECTED"));
});

test("changing a configured profile requires a newly bound attestation", async () => {
  const capture = await expanded(); capture.profile.version = "2";
  assert.equal((await verifySapCoverageEvidence(capture.batch, capture.evidence, capture.trust)).reason, "PROFILE_BINDING_MISMATCH");
});

test("an attestation cannot substitute unrelated batch contents", async () => {
  const capture = await expanded(); capture.batch.headers.sourceScope = "constructed:tenant-b";
  assert.equal((await verifySapCoverageEvidence(capture.batch, capture.evidence, capture.trust)).reason, "BATCH_BINDING_MISMATCH");
});

test("signed reader bugs do not bypass receipt-byte verification", async () => {
  const capture = await expanded();
  const evidence = await resign(capture, value => { value.receipts[0].body += " "; });
  assert.equal((await verifySapCoverageEvidence(capture.batch, evidence, capture.trust)).reason, "RECEIPT_BYTES_MISMATCH");
});

test("a scoped truncated request and unresolved request placeholder are rejected", async () => {
  const capture = await expanded();
  for (const suffix of ["&%24top=50", "&unexpected={SalesOrder}"]) {
    const evidence = await resign(capture, value => { value.receipts[0].requestUrl += suffix; value.receipts[0].responseUrl += suffix; });
    assert.equal((await verifySapCoverageEvidence(capture.batch, evidence, capture.trust)).reason, "HEADER_REQUEST_MISMATCH");
  }
});

test("even a signed HTTP failure cannot establish coverage", async () => {
  const capture = await expanded();
  const evidence = await resign(capture, value => { value.receipts[0].status = 503; });
  assert.equal((await verifySapCoverageEvidence(capture.batch, evidence, capture.trust)).reason, "RECEIPT_FAILED");
});

test("expired attestation is rejected", async () => {
  const capture = await expanded();
  const evidence = await resign(capture, value => { value.issuedAt = "2000-01-01T00:00:00.000Z"; });
  assert.equal((await verifySapCoverageEvidence(capture.batch, evidence, capture.trust)).reason, "EVIDENCE_EXPIRED_OR_FUTURE");
});

test("runtime grant also expires without an intervening network request", async () => {
  const capture = await expanded(); const { proof } = await verify(capture);
  const saved = Date.now;
  try { Date.now = () => saved() + 120000; assert.ok(adapt(capture.batch, proof).issues.some(i => i.code === "COVERAGE_EVIDENCE_REJECTED")); }
  finally { Date.now = saved; }
});

test("wrong response type is rejected even with a valid signature", async () => {
  const capture = await expanded();
  const evidence = await resign(capture, value => { value.receipts[0].contentType = "text/html"; });
  assert.equal((await verifySapCoverageEvidence(capture.batch, evidence, capture.trust)).reason, "RESPONSE_CONTENT_TYPE_INVALID");
});

test("reader refuses header request redirects", async () => {
  const p = profile();
  const reader = createSapEvidenceReader(p, "test-reader", pair.privateKey, async url => ({ ...response(url, fixture), url: "https://other.invalid/" }));
  await assert.rejects(reader("1"), /RECEIPT_FAILED_OR_REDIRECTED/);
});

test("out-of-scope next link is rejected before making a request to it", async () => {
  const p = profile(); let calls = 0;
  const reader = createSapEvidenceReader(p, "test-reader", pair.privateKey, async url => {
    calls++; return response(url, calls === 1 ? { d: parent() } : { d: { results: [row()], __next: "https://other.invalid/stolen" } });
  });
  await assert.rejects(reader("1", "separate"), /RECEIPT_SCOPE_INVALID/);
  assert.equal(calls, 2);
});

test("continuation loop and page cap cannot silently truncate and sign a success", async () => {
  const p = profile(); p.maxPages = 1;
  let calls = 0;
  const reader = createSapEvidenceReader(p, "test-reader", pair.privateKey, async url => {
    calls++; return response(url, calls === 1 ? { d: parent() } : { d: { results: [row()], __next: "?%24skiptoken=again" } });
  });
  await assert.rejects(reader("1", "separate"), /PAGING_LIMIT_OR_LOOP/);
});

test("continuation cannot silently narrow scope with a new filter or top limit", async () => {
  await assert.rejects(separate({ pages: [{ d: { results: [row()], __next: "?%24top=1&%24skiptoken=bad" } }] }), /CONTINUATION_QUERY_UNSUPPORTED/);
});

test("unmatched catalogue is rejected before reading from the network", () => {
  const p = profile(); p.catalogueEdmxSha256 = "test:other-catalogue";
  assert.throws(() => createSapEvidenceReader(p, "test-reader", pair.privateKey), /PROFILE_CATALOGUE_MISMATCH/);
});

test("duplicate item keys are rejected instead of deduplicated to match the count", async () => {
  await assert.rejects(separate({ pages: [{ d: { results: [row(), row()], __count: "2" } }] }), /DUPLICATE_ITEM_KEY/);
});

test("wrong item parent cannot establish a collection for the requested order", async () => {
  const item = row(); item.SalesOrder = "2";
  await assert.rejects(separate({ pages: [{ d: { results: [item] } }] }), /ITEM_ORDER_OR_KEY_INVALID/);
});

test("count mismatch and changed counts remain invalid", async () => {
  await assert.rejects(separate({ pages: [{ d: { results: [row()], __count: "2" } }] }), /ITEM_COUNT_MISMATCH/);
  await assert.rejects(separate({ pages: [
    { d: { results: [row()], __count: "2", __next: "?%24skiptoken=next" } },
    { d: { results: [], __count: "3" } },
  ] }), /COUNT_CHANGED/);
});

test("empty next marker is not a terminal page", async () => {
  await assert.rejects(separate({ pages: [{ d: { results: [row()], __next: "" } }] }), /INVALID_NEXT_LINK/);
});

test("an expanded continuation requires a new explicit separate read", async () => {
  const body = clone(fixture); body.d.results[0].to_Item.__next = "test:unfetched-page";
  await assert.rejects(expanded(profile(), body), /EXPANDED_PAGING_REQUIRES_SEPARATE_READ/);
});

test("fresh separate response cannot certify an old expanded batch", async () => {
  const current = await separate(); const { proof } = await verify(current);
  const older = { headers: { sourceScope: "constructed:tenant-a", reference: "test:older", status: "received", payload: clone(fixture) } };
  assert.equal(adapt(older, proof).orders[0].amountComparison, "not_comparable");
});

test("signed evidence can be serialized and reverified in a new process", async () => {
  const capture = await expanded();
  const childCode = `
    import fs from 'node:fs';
    import { verifySapCoverageEvidence } from ${JSON.stringify(new URL('../.bridge-test-build/bridge-sap-coverage-proof.js', import.meta.url).href)};
    import { adaptSapOrderSnapshots } from ${JSON.stringify(new URL('../.bridge-test-build/bridge-sap-snapshot-adapter.js', import.meta.url).href)};
    const input=JSON.parse(fs.readFileSync(0,'utf8'));
    const key=await crypto.subtle.importKey('jwk',input.key,'Ed25519',false,['verify']);
    const trust={keys:new Map([['test-reader',key]]),keyProfiles:new Map([['test-reader',[input.profile.id]]]),profiles:new Map([[input.profile.id,input.profile]])};
    const checked=await verifySapCoverageEvidence(input.batch,input.evidence,trust);
    if(checked.status!=='verified')throw Error(checked.reason);
    const result=adaptSapOrderSnapshots(input.batch,{coverage:checked.proof});
    console.log(JSON.stringify({comparison:result.orders[0].amountComparison,release:result.releaseAuthority}));
  `;
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", childCode], {
    input: JSON.stringify({ batch: capture.batch, evidence: capture.evidence, profile: capture.profile, key: await crypto.subtle.exportKey("jwk", pair.publicKey) }), encoding: "utf8",
  });
  assert.equal(child.status, 0, child.stderr);
  assert.deepEqual(JSON.parse(child.stdout), { comparison: "observed_equal", release: "none" });
});

test("canonical binding distinguishes altered values and rejects cyclic input", () => {
  assert.equal(canonicalSapJson({ b: 2, a: 1 }), canonicalSapJson({ a: 1, b: 2 }));
  assert.notEqual(canonicalSapJson({ amount: "1.00" }), canonicalSapJson({ amount: "2.00" }));
  const circular = {}; circular.self = circular;
  assert.throws(() => canonicalSapJson(circular), /CYCLIC_JSON/);
});

test("default transport preserves UTF-8 bytes split across stream chunks", async () => {
  const saved = globalThis.fetch;
  const body = clone(fixture); body.d.results[0].to_Item.results[0].YY1_TestNote_SDI = "test-\u00fc-text";
  const text = JSON.stringify(body); const bytes = encoder.encode(text);
  const split = bytes.indexOf(0xc3) + 1;
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(options.redirect, "error");
      assert.equal(options.cache, "no-store");
      assert.deepEqual(options.headers, { Accept: "application/json" });
      return { url, status: 200, headers: new Headers({ "content-type": "application/json;charset=utf-8" }), body: new ReadableStream({ start(controller) { controller.enqueue(bytes.slice(0, split)); controller.enqueue(bytes.slice(split)); controller.close(); } }) };
    };
    const p = profile(); const read = createSapEvidenceReader(p, "test-reader", pair.privateKey);
    const capture = { ...await read("1"), profile: p, trust: trustFor(p) };
    assert.equal(capture.batch.headers.receipts[0].body, text);
    const { proof } = await verify(capture);
    assert.equal(adapt(capture.batch, proof).orders[0].amountComparison, "observed_equal");
  } finally { globalThis.fetch = saved; }
});

test("default transport cancels an oversized body before parsing or signing it", async () => {
  const saved = globalThis.fetch; let cancelled = false;
  try {
    globalThis.fetch = async url => ({ url, status: 200, headers: new Headers({ "content-type": "application/json" }), body: new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(10_000_001)); }, cancel() { cancelled = true; } }) });
    const read = createSapEvidenceReader(profile(), "test-reader", pair.privateKey);
    await assert.rejects(read("1"), /BODY_LIMIT/);
    assert.equal(cancelled, true);
  } finally { globalThis.fetch = saved; }
});

test("invalid UTF-8 cannot be silently replaced and attested as original bytes", async () => {
  const saved = globalThis.fetch;
  try {
    globalThis.fetch = async url => ({ url, status: 200, headers: new Headers({ "content-type": "application/json" }), body: new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array([0xc3, 0x28])); controller.close(); } }) });
    const read = createSapEvidenceReader(profile(), "test-reader", pair.privateKey);
    await assert.rejects(read("1"), { name: "TypeError" });
  } finally { globalThis.fetch = saved; }
});

test("unverified row-origin claims cannot overwrite original field locations", () => {
  const batch = { headers: { sourceScope: "constructed:unverified", reference: "test:unverified", payload: clone(fixture), rowOrigins: [{ reference: "forged:reference", path: "/forged" }] } };
  const result = adaptSapOrderSnapshots(batch);
  assert.ok(result.issues.some(i => i.code === "SOURCE_ORIGINS_UNVERIFIED"));
  assert.equal(result.headers[0].path, "/d/results/0");
  assert.equal(result.items[0].fieldPaths.NetAmount, "/d/results/0/to_Item/results/0/NetAmount");
  assert.equal(result.orders[0].coverage, "unproven");
});
