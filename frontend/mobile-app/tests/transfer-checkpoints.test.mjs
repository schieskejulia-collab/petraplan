import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, appendFileSync, statSync, symlinkSync, truncateSync, rmSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fork, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createTransferJournal } from '../../../shared/order-validation/transfer-journal.mjs';
import { createTransferCheckpointLog, recoverTransferCheckpoints, checkpointLimits } from '../../../shared/order-validation/transfer-checkpoints.mjs';
import { parseOrderReport } from '../.bridge-test-build/bridge-order-report.js';
import { syntheticOrderProfileV2 as profile } from '../../../shared/order-validation/profiles.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const bytes = value => new TextEncoder().encode(JSON.stringify(value)).buffer;
const createJournal = () => createTransferJournal({ operationId: 'checkpoint-test', sourceKind: 'local_file', scope: 'local-test', resources: [{ id: 'input' }] });
async function temporary(fn) { const dir = mkdtempSync(join(tmpdir(), 'petraplan-checkpoints-')); try { return await fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); } }
async function logAt(dir) { const j = createJournal(), path = join(dir, 'log.ndjson'); const log = await createTransferCheckpointLog(path, j.snapshot()); return { j, path, log }; }
const readRecords = path => readFileSync(path, 'utf8').trimEnd().split('\n').map(JSON.parse);

test('exclusive checkpoint creation writes a private, chained initial record and keeps the trace authority-free', async () => temporary(async dir => {
  const { j, path, log } = await logAt(dir);
  const ack = await log.append('before_read', j.snapshot()); await log.close();
  assert.equal(ack.acknowledgement, 'file_sync_resolved'); assert.equal(ack.durableStorageIndependentlyVerified, false);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  const records = readRecords(path); assert.equal(records.length, 2); assert.equal(records[1].body.previousSha256, records[0].sha256);
  assert.equal(records[0].sha256, sha(JSON.stringify(records[0].body)));
  const r = await recoverTransferCheckpoints(path);
  assert.equal(r.recovery.lastBoundary, 'before_read'); assert.equal(r.recovery.completionRecorded, false);
  assert.equal(r.validation, null); assert.equal(r.releaseAuthority, 'none'); assert.equal(r.writePolicy, 'forbidden');
  assert.equal(r.recovery.activeWriterRuledOut, false); assert.equal(r.recovery.rootCause, 'unknown');
}));
test('parallel checkpoint requests serialize without reusing a sequence number', async () => temporary(async dir => {
  const { j, path, log } = await logAt(dir);
  const acks = await Promise.all([log.append('first', j.snapshot()), log.append('second', j.snapshot())]); await log.close();
  assert.deepEqual(acks.map(a => a.sequence), [2, 3]); assert.equal((await recoverTransferCheckpoints(path)).recovery.verifiedRecords, 3);
}));
test('an existing log or symlink cannot be overwritten or reopened for append', async () => temporary(async dir => {
  const { j, path, log } = await logAt(dir); await log.close(); const before = readFileSync(path);
  await assert.rejects(createTransferCheckpointLog(path, j.snapshot()), { code: 'EEXIST' });
  const link = join(dir, 'link'); symlinkSync(path, link);
  await assert.rejects(createTransferCheckpointLog(link, j.snapshot())); await assert.rejects(recoverTransferCheckpoints(link));
  assert.deepEqual(readFileSync(path), before);
}));
test('a closed record keeps business results absent even when the transport was completed', async () => temporary(async dir => {
  const { j, path, log } = await logAt(dir);
  const r = await j.receive('input', async function* () { yield Buffer.from('body'); });
  await j.process(r.attemptId, () => ({ value: null }));
  await log.append('operation_closed', j.finish(), { state: 'written', sha256: 'a'.repeat(64) }); await log.close();
  const recovered = await recoverTransferCheckpoints(path), parsed = await parseOrderReport(bytes(recovered));
  assert.equal(recovered.recovery.state, 'closed_record_observed'); assert.equal(recovered.reportPersistence.sha256, 'a'.repeat(64));
  assert.equal(parsed.validation, null); assert.equal(parsed.recovery.automaticResumeAllowed, false); assert.equal(parsed.traceHashChecked, true);
}));
test('an incomplete final UTF-8/JSON line is ignored, never promoted to a confirmed checkpoint', async () => temporary(async dir => {
  const { path, log } = await logAt(dir); await log.close();
  appendFileSync(path, Buffer.from([123, 34, 0xc3]));
  const r = await recoverTransferCheckpoints(path); assert.equal(r.recovery.verifiedRecords, 1); assert.equal(r.recovery.ignoredTailBytes, 3);
  assert.equal(r.recovery.tailState, 'incomplete_tail_ignored'); assert.equal(r.recovery.state, 'completion_unproven');
  assert.equal((await parseOrderReport(bytes(r))).validation, null);
}));
test('complete corrupted records are rejected rather than skipped to later records', async () => temporary(async dir => {
  const { j, path, log } = await logAt(dir); await log.append('second', j.snapshot()); await log.close();
  const original = readFileSync(path, 'utf8'), records = readRecords(path);
  records[0].body.boundary = 'rewritten'; writeFileSync(path, records.map(JSON.stringify).join('\n') + '\n');
  await assert.rejects(recoverTransferCheckpoints(path), /CORRUPT/);
  writeFileSync(path, original.split('\n').reverse().filter(Boolean).join('\n') + '\n');
  await assert.rejects(recoverTransferCheckpoints(path), /CORRUPT/);
}));
test('duplicate JSON members and a recomputed cross-operation chain are rejected', async () => temporary(async dir => {
  const { j, path, log } = await logAt(dir); await log.append('second', j.snapshot()); await log.close();
  const records = readRecords(path);
  writeFileSync(path, JSON.stringify(records[0]).replace('"body":', '"body":{},"body":') + '\n');
  await assert.rejects(recoverTransferCheckpoints(path), /CORRUPT/);
  records[1].body.operationId = 'other'; records[1].body.trace.operationId = 'other'; records[1].sha256 = sha(JSON.stringify(records[1].body));
  writeFileSync(path, records.map(JSON.stringify).join('\n') + '\n');
  await assert.rejects(recoverTransferCheckpoints(path), /CORRUPT/);
}));
test('no complete record, oversized logs and invalid snapshot authority fail explicitly', async () => temporary(async dir => {
  const path = join(dir, 'log'); writeFileSync(path, '{}'); await assert.rejects(recoverTransferCheckpoints(path), /NO_COMPLETE/);
  truncateSync(path, checkpointLimits.bytes + 1); await assert.rejects(recoverTransferCheckpoints(path), /LIMIT/);
  const j = createJournal(), trace = structuredClone(j.snapshot()); trace.releaseAuthority = 'granted';
  await assert.rejects(createTransferCheckpointLog(join(dir, 'bad'), trace), /INVALID_CHECKPOINT/);
}));
test('wrong operation scope and a running close marker cannot enter the log', async () => temporary(async dir => {
  const { j, path, log } = await logAt(dir), trace = structuredClone(j.snapshot()); trace.operationId = 'other';
  await assert.rejects(log.append('next', trace), /SCOPE/); await assert.rejects(log.append('operation_closed', j.snapshot()), /INVALID_CHECKPOINT_CLOSE/);
  await log.close(); assert.equal((await recoverTransferCheckpoints(path)).recovery.verifiedRecords, 1);
}));
test('a closed operation cannot acquire later records even with a newly computed hash', async () => temporary(async dir => {
  const { j, path, log } = await logAt(dir); const trace = j.finish('failed');
  await log.append('operation_closed', trace);
  await assert.rejects(log.append('after_close', trace), /UNAVAILABLE/); await assert.rejects(log.close());
  const records = readRecords(path), last = records.at(-1);
  const body = { ...last.body, boundary: 'forged_after_close', sequence: last.body.sequence + 1, previousSha256: last.sha256 };
  appendFileSync(path, JSON.stringify({ body, sha256: sha(JSON.stringify(body)) }) + '\n');
  await assert.rejects(recoverTransferCheckpoints(path), /CORRUPT/);
}));
test('an oversized checkpoint frame fails before bytes are appended and poisons later writes', async () => temporary(async dir => {
  const { j, path, log } = await logAt(dir), before = readFileSync(path);
  const trace = structuredClone(j.snapshot()); trace.events.push({ sequence: 2, at: new Date().toISOString(), elapsedMs: 0, type: 'large-test', note: 'x'.repeat(checkpointLimits.frameBytes) });
  await assert.rejects(log.append('too_large', trace), /LIMIT/); await assert.rejects(log.append('after_limit', j.snapshot())); await assert.rejects(log.close());
  assert.deepEqual(readFileSync(path), before);
}));
test('a failed fsync is not acknowledged and cannot be followed by another successful append', async () => temporary(async dir => {
  const { j, path, log } = await logAt(dir);
  const probe = await open(join(dir, 'probe'), 'wx'), prototype = Object.getPrototypeOf(probe), original = prototype.sync;
  try {
    prototype.sync = async () => { throw Object.assign(Error('test sync failure'), { code: 'EIO' }); };
    await assert.rejects(log.append('sync_fails', j.snapshot()), { code: 'EIO' });
    prototype.sync = original;
    await assert.rejects(log.append('after_failure', j.snapshot())); await assert.rejects(log.close());
    const records = readRecords(path); assert.equal(records.at(-1).body.boundary, 'sync_fails');
    assert.equal(records.at(-1).body.storageAcknowledgement, 'file_sync_requested');
  } finally { prototype.sync = original; await probe.close(); }
}));
test('unanchored suffix removal stays unproven rather than being called tamper-proof', async () => temporary(async dir => {
  const { j, path, log } = await logAt(dir); await log.append('operation_closed', j.finish('failed')); await log.close();
  const [first] = readRecords(path); writeFileSync(path, JSON.stringify(first) + '\n');
  const recovered = await recoverTransferCheckpoints(path); assert.equal(recovered.recovery.completionRecorded, false);
  assert.equal(recovered.recovery.durableStorageIndependentlyVerified, false); assert.equal(recovered.validation, null);
}));
for (const phase of ['receive', 'processing', 'report_pending']) test(`real SIGKILL during ${phase} preserves only the last complete checkpoint`, async () => temporary(async dir => {
  const path = join(dir, 'crash.ndjson');
  const child = fork(fileURLToPath(new URL('./fixtures/checkpoint-worker.mjs', import.meta.url)), [path, phase], { silent: true });
  let timer;
  try {
    const message = await Promise.race([once(child, 'message'), once(child, 'exit').then(() => { throw Error('child exited before checkpoint'); }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(Error('checkpoint timeout')), 10000); })]);
    clearTimeout(timer); assert.ok(message[0].boundary);
    const exit = once(child, 'exit'); child.kill('SIGKILL'); const [, signal] = await exit; assert.equal(signal, 'SIGKILL');
    const recovered = await recoverTransferCheckpoints(path), parsed = await parseOrderReport(bytes(recovered));
    assert.equal(recovered.recovery.lastBoundary, message[0].boundary); assert.equal(recovered.recovery.state, 'completion_unproven');
    assert.equal(recovered.recovery.automaticResumeAllowed, false); assert.equal(recovered.recovery.newOperationRequiredForRestart, true);
    assert.equal(parsed.validation, null); assert.equal(recovered.recovery.rootCause, 'unknown');
    const a = recovered.executionTrace.resources[0].attempts[0];
    if (phase === 'receive') { assert.equal(a.receiveState, 'running'); assert.equal(a.bytesRetained, 11); assert.equal(a.observedSha256, null); }
    if (phase === 'processing') { assert.equal(a.processingState, 'running'); assert.equal(a.processingEndedAt, undefined); }
    if (phase === 'report_pending') { assert.equal(recovered.executionTrace.state, 'completed'); assert.equal(recovered.reportPersistence.state, 'not_written'); }
  } finally { clearTimeout(timer); if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); }
}));
test('recovery CLI never modifies its source and refuses to overwrite output files', async () => temporary(async dir => {
  const { path, log } = await logAt(dir); await log.close(); const before = readFileSync(path);
  const cli = fileURLToPath(new URL('../../../scripts/recover-order-transfer.mjs', import.meta.url));
  const output = join(dir, 'recovered.json'); const run = spawnSync(process.execPath, [cli, '--journal', path, '--output', output], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr); assert.equal((await parseOrderReport(bytes(JSON.parse(readFileSync(output, 'utf8'))))).validation, null);
  assert.equal(spawnSync(process.execPath, [cli, '--journal', path, '--output', output]).status, 1);
  assert.equal(spawnSync(process.execPath, [cli, '--journal', path, '--output', path]).status, 1);
  assert.deepEqual(readFileSync(path), before);
}));
test('mobile recovery parser rejects invented continuation, closed-state or finance authority', async () => temporary(async dir => {
  const { path, log } = await logAt(dir); await log.close();
  const original = await recoverTransferCheckpoints(path);
  for (const change of [r => r.recovery.automaticResumeAllowed = true, r => r.recovery.completionRecorded = true,
    r => r.recovery.state = 'closed_record_observed', r => r.validation = {}, r => r.releaseAuthority = 'granted']) {
    const value = structuredClone(original); change(value); await assert.rejects(parseOrderReport(bytes(value)));
  }
}));
test('actual CLI creates checkpoints by default and binds the recorded report receipt to the output bytes', async () => temporary(async dir => {
  const collection = { d: { results: [], __count: '0' } };
  for (const role of ['headers', 'items']) writeFileSync(join(dir, role + '.json'), JSON.stringify(collection));
  const requests = ['headers', 'items'].map(role => ({ id: role, collection: profile[role].collection,
    url: `https://synthetic.invalid/${profile.service}/${profile[role].collection}?$orderby=${profile[role].keys.map(k => k + ' asc').join(',')}`,
    httpStatus: 200, recordsReturned: 0, 'd.__count': '0', 'd.__next': null, storedIn: role }));
  writeFileSync(join(dir, 'scope.json'), JSON.stringify({ service: profile.service, assumptions: profile.coverage.assumptions, requests }));
  const cli = fileURLToPath(new URL('../../../scripts/profiled-order-review.mjs', import.meta.url));
  const output = join(dir, 'review.json');
  const args = [cli, '--headers', join(dir, 'headers.json'), '--items', join(dir, 'items.json'), '--scope', join(dir, 'scope.json'), '--output', output];
  const run = spawnSync(process.execPath, args, { encoding: 'utf8' }); assert.equal(run.status, 0, run.stderr);
  const r = await recoverTransferCheckpoints(output + '.checkpoints.ndjson');
  assert.equal(r.recovery.lastBoundary, 'operation_closed'); assert.equal(r.reportPersistence.state, 'written');
  assert.equal(r.reportPersistence.sha256, sha(readFileSync(output)));
  assert.ok(readRecords(output + '.checkpoints.ndjson').some(r => r.body.boundary === 'order_validation:started'));
  assert.ok(readRecords(output + '.checkpoints.ndjson').some(r => r.body.boundary === 'processing_started'));
  assert.equal(JSON.parse(run.stdout).checkpointOutput, output + '.checkpoints.ndjson');
  const before = readFileSync(join(dir, 'headers.json'));
  const collision = spawnSync(process.execPath, [...args.slice(0, -1), join(dir, 'other.json'), '--checkpoint-output', join(dir, 'headers.json')]);
  assert.equal(collision.status, 1); assert.deepEqual(readFileSync(join(dir, 'headers.json')), before);
}));
