import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createOrderValidator } from '../../../shared/order-validation/engine.mjs';
import { syntheticOrderProfileV2 as profile } from '../../../shared/order-validation/profiles.mjs';
import { createTransferJournal, TransferReadError } from '../../../shared/order-validation/transfer-journal.mjs';
import { parseOrderReport, originalAtLocation, reviewCounts, orderReportByteLimit } from '../.bridge-test-build/bridge-order-report.js';

const hash = v => createHash('sha256').update(v).digest('hex');
const bytes = v => new TextEncoder().encode(typeof v === 'string' ? v : JSON.stringify(v)).buffer;
const copy = structuredClone;
const id = n => String(n).padStart(10, '0');
const header = (n, total) => ({ SalesOrder: id(n), TotalNetAmount: total, TransactionCurrency: 'EUR' });
const item = (n, i, amount, extra = {}) => ({ SalesOrder: id(n), SalesOrderItem: String(i).padStart(6, '0'), RequestedQuantity: '1.000', RequestedQuantityUnit: 'PC',
  NetPriceAmount: amount, NetPriceQuantity: '1', NetPriceQuantityUnit: 'PC', NetAmount: amount, TransactionCurrency: 'EUR', ...extra });
function regression() {
  // Newly invented small example; outputs come from the real shared engine, not a solution key.
  const heads = [header(1, '160.00'), header(2, '60.97'), header(3, '100.00'), header(4, '9.00')];
  const lines = [item(1, 10, '100.00'), item(1, 20, '50.00'), item(2, 10, '30.97', { RequestedQuantity: '3.000', NetPriceAmount: '9.99' }),
    item(2, 20, '30.00'), item(3, 10, '40.00'), item(3, 20, '60.00', { TransactionCurrency: 'USD' })];
  const payload = rows => ({ d: { results: rows, __count: String(rows.length) } });
  const scope = { service: profile.service, assumptions: [...profile.coverage.assumptions], requests: ['headers', 'items'].map(role => ({
    id: role, collection: profile[role].collection, url: `https://synthetic.invalid/${profile.service}/${profile[role].collection}?$orderby=${profile[role].keys.map(k => k + ' asc').join(',')}`,
    httpStatus: 200, recordsReturned: role === 'headers' ? heads.length : lines.length,
    'd.__count': String(role === 'headers' ? heads.length : lines.length), 'd.__next': null, storedIn: role + '.json',
  })) };
  return createOrderValidator([profile]).evaluate({ profileId: profile.id, service: profile.service,
    headersJson: JSON.stringify(payload(heads)), itemsJson: JSON.stringify(payload(lines)), retrievalJson: JSON.stringify(scope) });
}
async function journal(failed = false) {
  const j = createTransferJournal({ operationId: 'viewer-test', sourceKind: 'api_response', scope: 'test-only', resources: [{ id: 'headers:1' }] });
  const r = await j.receive('headers:1', async function* () { yield Buffer.from('abc'); if (failed) throw new TransferReadError('SOURCE_IO'); });
  if (!failed) await j.process(r.attemptId, () => ({ value: [], recordsObserved: 0 }));
  return j.finish(failed ? 'failed' : 'completed');
}
async function controlled(failed = false) {
  const trace = copy(await journal(failed));
  // Shape compatibility fixture, deliberately not a live network observation.
  return { reportType: 'controlled-order-read-v1', state: failed ? 'blocked' : 'completed', sourceId: 'fixture', purpose: 'test-only', releaseAuthority: 'none', writePolicy: 'forbidden',
    failure: failed ? { phase: 'receive', code: 'SOURCE_IO', rootCause: 'unknown', dataLossProven: false } : null,
    authorizationChecks: [{ at: new Date().toISOString(), durationMs: 0, permitted: true, basis: 'server_authorizer' }],
    consistency: { state: 'unobserved', tokenSha256: null, contractReference: 'fixture', guaranteeIndependentlyVerified: false }, network: [],
    validation: failed ? null : regression(), executionTrace: trace, executionTraceSha256: hash(JSON.stringify(trace)), limitations: ['invented envelope fixture'] };
}
test('real engine output exposes all four formerly missing error classes with original observations', async () => {
  const source = regression();
  assert.equal(source.summary.errors, 4);
  const parsed = await parseOrderReport(bytes(source));
  assert.equal(reviewCounts(parsed.validation).errors, 4);
  for (const code of ['TOTAL_MISMATCH', 'ITEM_AMOUNT_MISMATCH', 'CURRENCY_MISMATCH', 'NO_ITEMS']) assert.ok(parsed.validation.findings.some(f => f.code === code));
  const a = parsed.validation.findings.find(f => f.code === 'ITEM_AMOUNT_MISMATCH');
  assert.equal(a.observed.expected, '29.97'); assert.equal(a.observed.actual, '30.97');
  assert.deepEqual(originalAtLocation(parsed, a.locations[0]), { state: 'present', value: '30.97' });
  assert.equal(parsed.trace, null); assert.equal(parsed.traceHashChecked, false);
  assert.equal(parsed.fileSha256, hash(Buffer.from(bytes(source))));
});
test('local CLI envelope preserves real transfer journal and verifies its hash', async () => {
  const executionTrace = await journal();
  const parsed = await parseOrderReport(bytes({ reportType: 'profiled-order-review-v1', completedAt: new Date().toISOString(), validation: regression(), executionTrace, executionTraceSha256: hash(JSON.stringify(executionTrace)) }));
  assert.equal(parsed.traceHashChecked, true); assert.equal(parsed.trace.resources[0].attempts[0].processingState, 'completed');
  assert.equal(parsed.trace.resources[0].attempts[0].hashComparison, 'not_available');
});
test('completed controlled transport can still contain business errors', async () => {
  const parsed = await parseOrderReport(bytes(await controlled()));
  assert.equal(parsed.controlled.state, 'completed'); assert.equal(reviewCounts(parsed.validation).errors, 4);
  assert.equal(parsed.validation.releaseAuthority, 'none');
});
test('network checkpoint metadata distinguishes memory-only and closed local logs without claiming independent durability', async () => {
  for (const checkpoints of [{ mode: 'memory_only', state: 'disabled', durableStorageIndependentlyVerified: false },
    { mode: 'scoped_local_metadata', state: 'closed', durableStorageIndependentlyVerified: false }]) {
    const r = await controlled(); r.checkpoints = checkpoints;
    const parsed = await parseOrderReport(bytes(r)); assert.deepEqual(parsed.controlled.checkpoints, checkpoints);
  }
});
test('failed checkpoint persistence cannot accompany a completed financial report', async () => {
  const r = await controlled(); r.checkpoints = { mode: 'scoped_local_metadata', state: 'failed', durableStorageIndependentlyVerified: false };
  await assert.rejects(parseOrderReport(bytes(r)), /widersprüchlich/);
  const blocked = await controlled(true); blocked.checkpoints = r.checkpoints;
  assert.equal((await parseOrderReport(bytes(blocked))).validation, null);
});
test('checkpoint mode contradictions and claims of independently durable storage are rejected', async () => {
  for (const checkpoints of [{ mode: 'memory_only', state: 'closed', durableStorageIndependentlyVerified: false },
    { mode: 'scoped_local_metadata', state: 'disabled', durableStorageIndependentlyVerified: false },
    { mode: 'scoped_local_metadata', state: 'closed', durableStorageIndependentlyVerified: true }]) {
    const r = await controlled(); r.checkpoints = checkpoints; await assert.rejects(parseOrderReport(bytes(r)));
  }
});
test('aborted controlled transfer retains prefix evidence without financial evaluation', async () => {
  const parsed = await parseOrderReport(bytes(await controlled(true)));
  assert.equal(parsed.validation, null); assert.equal(parsed.controlled.failure.code, 'SOURCE_IO');
  const a = parsed.trace.resources[0].attempts[0];
  assert.equal(a.bytesRetained, 3); assert.equal(a.hashScope, 'retained_prefix');
  assert.equal(a.observedSha256, hash('abc')); assert.equal(a.rootCause, 'unknown'); assert.equal(a.dataLossProven, false);
});
test('findings cannot disappear, become passed, or change their rule or hash basis', async () => {
  for (const mutate of [r => r.findings.pop(), r => r.summary.errors = 0, r => r.assessments[0].basis.profileId = 'other',
    r => r.assessments[0].basis.sourceHashes = {}, r => r.findings[0].outcome = 'passed']) {
    const r = copy(regression()); mutate(r); await assert.rejects(parseOrderReport(bytes(r)), /widersprüchlich/);
  }
});
test('journal modifications and a false completed stream are rejected', async () => {
  const r = await controlled(); r.executionTrace.durationMs++;
  await assert.rejects(parseOrderReport(bytes(r)), /Prüfsumme/);
  const bad = await controlled(true); bad.executionTrace.resources[0].attempts[0].hashScope = 'complete_received_stream';
  bad.executionTraceSha256 = hash(JSON.stringify(bad.executionTrace));
  await assert.rejects(parseOrderReport(bytes(bad)), /widersprüchlich/);
  const counts = await controlled(); counts.executionTrace.summary.uniqueReceivedBytes = 999;
  counts.executionTraceSha256 = hash(JSON.stringify(counts.executionTrace));
  await assert.rejects(parseOrderReport(bytes(counts)), /widersprüchlich/);
});
test('blocked reports never carry a financial result, including a falsely completed status', async () => {
  for (const mutate of [r => r.validation = regression(), r => r.state = 'completed']) {
    const r = await controlled(true); mutate(r); await assert.rejects(parseOrderReport(bytes(r)), /widersprüchlich/);
  }
});
test('claims of release, writes, verified identity or timestamps are not accepted', async () => {
  for (const [key, value] of [['releaseAuthority', 'granted'], ['writePolicy', 'allowed'], ['sourceIdentityVerified', true], ['canonicalRecord', {}]]) {
    const r = copy(regression()); r[key] = value; await assert.rejects(parseOrderReport(bytes(r)), /Kein unterstützter/);
  }
  const r = await controlled(); r.executionTrace.independentlyTimestamped = true;
  r.executionTraceSha256 = hash(JSON.stringify(r.executionTrace)); await assert.rejects(parseOrderReport(bytes(r)), /Kein unterstützter/);
});
test('original lookup keeps false, zero, null, empty and absent distinct with escaped fields', async () => {
  const r = copy(regression()); const row = r.sourceSnapshot.items.d.results[0];
  Object.assign(row, { zero: 0, no: false, nil: null, empty: '', 'a/b~c': 'value' });
  const parsed = await parseOrderReport(bytes(r));
  for (const [key, value] of [['zero', 0], ['no', false], ['nil', null], ['empty', ''], ['a~1b~0c', 'value']])
    assert.deepEqual(originalAtLocation(parsed, 'A_SalesOrderItem:/d/results/0/' + key), { state: 'present', value });
  assert.deepEqual(originalAtLocation(parsed, 'A_SalesOrderItem:/d/results/0/constructor'), { state: 'missing' });
  assert.deepEqual(originalAtLocation(parsed, 'Other:/d/results/0'), { state: 'unmapped' });
  assert.deepEqual(originalAtLocation(parsed, 'constructor:/d/results/0'), { state: 'unmapped' });
});
test('unrecognized profile hash cannot inherit source addressing from a familiar profile name', async () => {
  const r = copy(regression()); r.profile.sha256 = 'a'.repeat(64);
  r.assessments.forEach(a => a.basis.profileSha256 = r.profile.sha256);
  r.findings.forEach(a => a.basis.profileSha256 = r.profile.sha256);
  const parsed = await parseOrderReport(bytes(r));
  assert.deepEqual(parsed.collections, {}); assert.equal(originalAtLocation(parsed, 'A_SalesOrder:/d/results/0').state, 'unmapped');
});
test('malformed, duplicate-member, invalid UTF-8, excessively nested and oversized files fail', async () => {
  for (const b of [bytes('{'), bytes('{"findings":[],"findings":[]}'), new Uint8Array([0xff]).buffer, bytes('['.repeat(81) + '0' + ']'.repeat(81)), new ArrayBuffer(orderReportByteLimit + 1)])
    await assert.rejects(parseOrderReport(b));
});
test('solution keys and raw ERP payloads never become evaluation reports', async () => {
  for (const r of [{ synthetic: true, findings: [], expectedCounts: { total: 23 } }, { d: { results: [] } }]) await assert.rejects(parseOrderReport(bytes(r)), /Kein unterstützter/);
});
test('a stopped engine contract remains visible without invented zero-error acceptance', async () => {
  const r = createOrderValidator([profile]).evaluate({ profileId: 'missing' });
  const parsed = await parseOrderReport(bytes(r)); assert.equal(parsed.validation.contractProblems[0].code, 'PROFILE_UNAVAILABLE'); assert.equal(parsed.validation.summary, undefined);
});
test('source addressing rejects out-of-range rows instead of displaying them as absent fields', async () => {
  const r = copy(regression());
  r.assessments.find(a => a.outcome === 'error').locations[0] = 'A_SalesOrder:/d/results/999';
  r.findings = r.assessments.filter(a => a.outcome === 'error' || a.outcome === 'undecidable');
  await assert.rejects(parseOrderReport(bytes(r)), /widersprüchlich/);
});
test('actual CLI reads files, evaluates and emits a report the mobile parser accepts; a missing input leaves a readable failed sidecar', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'petraplan-mobile-report-'));
  try {
    const snapshot = regression().sourceSnapshot;
    for (const [key, value] of Object.entries(snapshot)) writeFileSync(join(dir, key + '.json'), JSON.stringify(value));
    const cli = fileURLToPath(new URL('../../../scripts/profiled-order-review.mjs', import.meta.url));
    const args = output => [cli, '--headers', join(dir, 'headers.json'), '--items', join(dir, 'items.json'), '--scope', join(dir, 'retrieval.json'), '--output', join(dir, output)];
    const run = spawnSync(process.execPath, args('report.json'), { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const parsed = await parseOrderReport(bytes(readFileSync(join(dir, 'report.json'), 'utf8')));
    assert.equal(reviewCounts(parsed.validation).errors, 4); assert.equal(parsed.trace.sourceKind, 'local_file');
    assert.ok(parsed.trace.stages.some(s => s.name === 'order_validation' && s.state === 'completed'));
    rmSync(join(dir, 'items.json'));
    const failed = spawnSync(process.execPath, args('failed.json'), { encoding: 'utf8' });
    assert.equal(failed.status, 1);
    const evidence = await parseOrderReport(bytes(readFileSync(join(dir, 'failed.json.transfer.json'), 'utf8')));
    assert.equal(evidence.validation, null); assert.equal(evidence.trace.state, 'failed'); assert.equal(evidence.traceHashChecked, true);
    assert.ok(evidence.trace.resources.some(r => r.attempts.some(a => a.receiveState === 'failed')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
