import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { parseReviewJson } from './engine.mjs';

export const checkpointLimits = Object.freeze({ bytes: 32 * 1024 * 1024, frameBytes: 512 * 1024, records: 4096 });
const sha = value => createHash('sha256').update(value).digest('hex');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const label = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value);
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const timestamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const clone = value => JSON.parse(JSON.stringify(value));
const fail = code => { throw Error(code); };
function snapshot(value) {
  if (!object(value) || value.schema !== 'transfer-journal-v1' || !label(value.operationId)
    || !['local_file', 'api_response'].includes(value.sourceKind) || !label(value.scope)
    || !['running', 'completed', 'restricted', 'failed'].includes(value.state)
    || value.sourceIdentityVerified !== false || value.independentlyTimestamped !== false
    || value.releaseAuthority !== 'none' || value.rootCause !== 'unknown' || value.dataLossProven !== false
    || !Array.isArray(value.resources) || !Array.isArray(value.stages) || !Array.isArray(value.events)) fail('INVALID_CHECKPOINT_TRACE');
  return value;
}
function reportState(value) {
  if (!object(value) || Object.keys(value).some(k => !['state', 'sha256'].includes(k))
    || !['not_written', 'written', 'write_failed'].includes(value.state)
    || (value.state === 'written' ? !digest(value.sha256) : value.sha256 !== undefined)) fail('INVALID_CHECKPOINT_REPORT_STATE');
  return clone(value);
}
async function syncDirectory(path) {
  const directory = await open(dirname(resolve(path)), constants.O_RDONLY | (constants.O_DIRECTORY ?? 0));
  try { await directory.sync(); } finally { await directory.close(); }
}

/** Exclusive local log, awaited writes and sync. No append-to-old-log or resume API. */
export async function createTransferCheckpointLog(path, initialTrace) {
  if (process.platform !== 'linux' || !constants.O_NOFOLLOW || !constants.O_DIRECTORY) fail('CHECKPOINT_STORAGE_UNSUPPORTED');
  snapshot(initialTrace);
  const handle = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
  let sequence = 0, previous = null, byteLength = 0, broken = false, closing = false, finished = false;
  let chain = Promise.resolve();
  const operationId = initialTrace.operationId;
  function append(boundary, trace, report = { state: 'not_written' }) {
    if (closing) return Promise.reject(Error('CHECKPOINT_LOG_CLOSED'));
    let capture, persisted;
    try {
      snapshot(trace);
      if (trace.operationId !== operationId || !label(boundary)) fail('CHECKPOINT_SCOPE_MISMATCH');
      if (boundary === 'operation_closed' && trace.state === 'running') fail('INVALID_CHECKPOINT_CLOSE');
      capture = clone(trace); persisted = reportState(report);
    } catch (error) { return Promise.reject(error); }
    const task = chain.then(async () => {
      if (broken || finished) fail('CHECKPOINT_LOG_UNAVAILABLE');
      const body = { schema: 'transfer-checkpoint-v1', operationId, sequence: sequence + 1,
        previousSha256: previous, checkpointCreatedAt: new Date().toISOString(), boundary, trace: capture, reportPersistence: persisted,
        timestampBasis: 'local_clock', storageAcknowledgement: 'file_sync_requested',
        durableStorageIndependentlyVerified: false, releaseAuthority: 'none' };
      const recordSha256 = sha(JSON.stringify(body));
      const bytes = Buffer.from(JSON.stringify({ body, sha256: recordSha256 }) + '\n');
      if (bytes.length > checkpointLimits.frameBytes || sequence >= checkpointLimits.records
        || byteLength + bytes.length > checkpointLimits.bytes) fail('CHECKPOINT_LIMIT');
      await handle.writeFile(bytes);
      await handle.sync();
      if (sequence === 0) await syncDirectory(path);
      sequence++; previous = recordSha256; byteLength += bytes.length;
      if (boundary === 'operation_closed') finished = true;
      return Object.freeze({ sequence, sha256: previous, bytes: byteLength,
        acknowledgement: 'file_sync_resolved', durableStorageIndependentlyVerified: false });
    });
    // A partial/failed write poisons this writer. A later caller cannot append past it.
    chain = task.catch(error => { broken = true; throw error; });
    chain.catch(() => {});
    return task;
  }
  try { await append('operation_started', initialTrace); }
  catch (error) { await handle.close().catch(() => {}); throw error; }
  return Object.freeze({ append,
    async close() {
      if (closing) return;
      closing = true;
      try { await chain; } finally { await handle.close(); }
    },
  });
}

async function boundedRead(path) {
  if (process.platform !== 'linux' || !constants.O_NOFOLLOW) fail('CHECKPOINT_STORAGE_UNSUPPORTED');
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) fail('CHECKPOINT_NOT_REGULAR_FILE');
    if (stat.size > checkpointLimits.bytes) fail('CHECKPOINT_LIMIT');
    const chunks = []; let length = 0;
    while (true) {
      const buffer = Buffer.alloc(Math.min(65536, checkpointLimits.bytes + 1 - length));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
      if (!bytesRead) break;
      length += bytesRead;
      if (length > checkpointLimits.bytes) fail('CHECKPOINT_LIMIT');
      chunks.push(buffer.subarray(0, bytesRead));
    }
    return Buffer.concat(chunks);
  } finally { await handle.close(); }
}

/** Reads a bounded snapshot of a log. It does not establish that its writer has stopped. */
export async function recoverTransferCheckpoints(path) {
  const bytes = await boundedRead(path), lastNewline = bytes.lastIndexOf(10);
  if (lastNewline < 0) fail('NO_COMPLETE_CHECKPOINT');
  let last = null, count = 0, start = 0, previous = null;
  while (start <= lastNewline) {
    const end = bytes.indexOf(10, start);
    if (end < 0 || end - start > checkpointLimits.frameBytes || ++count > checkpointLimits.records) fail('CHECKPOINT_LIMIT');
    let record;
    try { record = parseReviewJson(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(start, end))); }
    catch { fail('CHECKPOINT_CORRUPT'); }
    if (!object(record) || Object.keys(record).some(k => !['body', 'sha256'].includes(k))
      || !object(record.body) || !digest(record.sha256) || sha(JSON.stringify(record.body)) !== record.sha256) fail('CHECKPOINT_CORRUPT');
    const body = record.body;
    if (Object.keys(body).some(k => !['schema', 'operationId', 'sequence', 'previousSha256', 'checkpointCreatedAt', 'boundary', 'trace', 'reportPersistence',
      'timestampBasis', 'storageAcknowledgement', 'durableStorageIndependentlyVerified', 'releaseAuthority'].includes(k))
      || body.schema !== 'transfer-checkpoint-v1' || body.sequence !== count || body.previousSha256 !== previous
      || !label(body.boundary) || !timestamp(body.checkpointCreatedAt) || body.timestampBasis !== 'local_clock' || body.storageAcknowledgement !== 'file_sync_requested'
      || body.durableStorageIndependentlyVerified !== false || body.releaseAuthority !== 'none'
      || (last && last.body.operationId !== body.operationId)
      || (count === 1 && body.boundary !== 'operation_started') || last?.body.boundary === 'operation_closed') fail('CHECKPOINT_CORRUPT');
    snapshot(body.trace); reportState(body.reportPersistence);
    if (body.operationId !== body.trace.operationId || (body.boundary === 'operation_closed' && body.trace.state === 'running')) fail('CHECKPOINT_CORRUPT');
    last = record; previous = record.sha256; start = end + 1;
  }
  const complete = last.body.boundary === 'operation_closed';
  const tailBytes = bytes.length - lastNewline - 1;
  const executionTrace = clone(last.body.trace);
  return Object.freeze({
    schema: 'transfer-checkpoint-recovery-v1', executionTrace, executionTraceSha256: sha(JSON.stringify(executionTrace)),
    recovery: {
      logSha256: sha(bytes), lastRecordSha256: last.sha256, verifiedRecords: count,
      tailState: tailBytes ? 'incomplete_tail_ignored' : 'no_partial_tail_observed', ignoredTailBytes: tailBytes,
      lastBoundary: last.body.boundary, completionRecorded: complete,
      lastCheckpointCreatedAt: last.body.checkpointCreatedAt,
      state: complete && !tailBytes ? 'closed_record_observed' : 'completion_unproven',
      automaticResumeAllowed: false, newOperationRequiredForRestart: true,
      activeWriterRuledOut: false, independentlyTimestamped: false, durableStorageIndependentlyVerified: false,
      rootCause: 'unknown', dataLossProven: false,
    },
    reportPersistence: clone(last.body.reportPersistence),
    validation: null, releaseAuthority: 'none', writePolicy: 'forbidden',
    limitations: ['A readable checkpoint is not a hardware power-loss guarantee',
      'An unanchored hash chain does not detect a complete rewrite or removal of a complete suffix',
      'Only the last complete observed record is recovered; no source bytes or rule results are reused',
      'An active writer or events after the last observed checkpoint are not ruled out'],
  });
}
