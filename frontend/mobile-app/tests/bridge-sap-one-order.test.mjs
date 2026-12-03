import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSapEvidenceReader, verifySapCoverageEvidence } from '../.bridge-test-build/bridge-sap-coverage-proof.js';
import { adaptSapOrderSnapshots } from '../.bridge-test-build/bridge-sap-snapshot-adapter.js';
import { sapCatalogueEdmxSha256 } from '../.bridge-test-build/bridge-sap-catalogue-v1.js';
import { createSapSandboxTransport, SAP_SANDBOX_SERVICE as root } from '../../../scripts/sap-sandbox-transport.mjs';
import { observeOneOrder } from '../../../scripts/sap-one-order-read.mjs';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/sap/constructed-expanded-order.json', import.meta.url))).d.results[0];
const pair = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']);
const profile = (consistency = { kind: 'unproven' }) => ({ id: 'constructed-single', version: '1', origin: 'https://sandbox.api.sap.com', servicePath: new URL(root).pathname, sourceScope: 'constructed:single', catalogueEdmxSha256: sapCatalogueEdmxSha256, contractReference: 'test-only:single', maxAgeMs: 60000, maxPages: 10, consistency });
function response(url, body, type = 'application/json') {
  const r = new Response(typeof body === 'string' ? body : JSON.stringify(body), { headers: { 'content-type': type, 'x-test-snapshot': 'constructed-token' } });
  Object.defineProperty(r, 'url', { value: url }); return r;
}
function readerFor(body, p = profile()) {
  const calls = [];
  const transport = createSapSandboxTransport({ apiKey: 'constructed-key', order: '1', fetchImpl: async (url, options) => { calls.push({url,options}); return response(url, body); } });
  return { calls, p, read: createSapEvidenceReader(p, 'constructed-reader', pair.privateKey, transport) };
}
const trustFor = p => ({ keys: new Map([['constructed-reader', pair.publicKey]]), keyProfiles: new Map([['constructed-reader', [p.id]]]), profiles: new Map([[p.id, p]]) });

test('single expanded entity keeps raw /d and nested item addresses with closed retrieval only', async () => {
  const input = { d: structuredClone(fixture) };
  const before = structuredClone(input);
  const { calls, p, read } = readerFor(input);
  const capture = await read('1', 'expanded_single');
  assert.deepEqual(input, before);
  assert.equal(calls.length, 1);
  const requested = new URL(calls[0].url);
  assert.equal(requested.pathname, new URL(`${root}/A_SalesOrder('1')`).pathname);
  assert.deepEqual([...requested.searchParams], [['$expand', 'to_Item']]);
  assert.equal(calls[0].options.method, 'GET');
  const verified = await verifySapCoverageEvidence(capture.batch, capture.evidence, trustFor(p));
  assert.equal(verified.status, 'verified');
  assert.equal(verified.canCompare, false);
  const observed = adaptSapOrderSnapshots(capture.batch, { coverage: verified.proof });
  assert.equal(observed.headers[0].path, '/d');
  assert.equal(observed.items[0].fieldPaths.NetAmount, '/d/to_Item/results/0/NetAmount');
  assert.equal(observed.orders[0].coverage, 'retrieval_closed');
  assert.equal(observed.orders[0].amountComparison, 'not_comparable');
  assert.equal(observed.releaseAuthority, 'none');
  assert.equal(observed.writePolicy, 'forbidden');
  assert.equal(observed.items[0].values.YY1_TestNote_SDI, fixture.to_Item.results[0].YY1_TestNote_SDI);
  assert.ok(observed.issues.some(x => x.code === 'FIELD_ABSENT_FROM_CATALOGUE'));
});

test('old atomicity and snapshot declarations do not approve the new single-entity mode', async () => {
  for (const consistency of [{ kind: 'atomic_expansion', contractReference: 'test-only:collection' }, { kind: 'snapshot_header', name: 'x-test-snapshot', contractReference: 'test-only:other-mode' }]) {
    const { p, read } = readerFor({ d: fixture }, profile(consistency));
    const capture = await read('1', 'expanded_single');
    const verified = await verifySapCoverageEvidence(capture.batch, capture.evidence, trustFor(p));
    assert.equal(verified.status, 'verified');
    assert.equal(verified.canCompare, false);
  }
});

test('embedded continuation cannot be silently truncated or replaced by another fetch', async () => {
  const header = structuredClone(fixture);
  header.to_Item.__next = `${root}/A_SalesOrder('1')/to_Item?$skiptoken=more`;
  const { calls, read } = readerFor({ d: header });
  await assert.rejects(read('1', 'expanded_single'), /EXPANDED_PAGING_REQUIRES_SEPARATE_READ/);
  assert.equal(calls.length, 1);
});

test('wrong order and duplicate position keys fail before a successful signature', async () => {
  const wrong = structuredClone(fixture); wrong.SalesOrder = '2';
  await assert.rejects(readerFor({ d: wrong }).read('1', 'expanded_single'), /HEADER_ORDER_MISMATCH/);
  const duplicate = structuredClone(fixture); duplicate.to_Item.results.push(structuredClone(duplicate.to_Item.results[0]));
  await assert.rejects(readerFor({ d: duplicate }).read('1', 'expanded_single'), /DUPLICATE_ITEM_KEY/);
});

test('changed metadata blocks the pinned live runner before any order request', async () => {
  const calls = [];
  const { summary, bundle } = await observeOneOrder({ apiKey: 'constructed-key', fetchImpl: async url => { calls.push(url); return response(url, '<constructed-metadata/>', 'application/xml'); } });
  assert.equal(summary.status, 'blocked');
  assert.equal(summary.reason, 'REVIEWED_METADATA_CHANGED');
  assert.deepEqual(calls, [`${root}/$metadata`]);
  assert.equal(bundle.capture, null);
  assert.equal(summary.releaseAuthority, 'none');
});
