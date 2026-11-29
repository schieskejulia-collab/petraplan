import { createHash, randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";

const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const object = v => v !== null && typeof v === "object" && !Array.isArray(v);
const label = v => typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(v);
const count = v => Number.isSafeInteger(v) && v >= 0;
const digest = v => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const freeze = v => {
  if (v && typeof v === "object" && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const child of Object.values(v)) freeze(child);
  }
  return v;
};
const copy = v => JSON.parse(JSON.stringify(v));
const elapsed = start => Math.max(0, performance.now() - start);
const readCodes = new Set(["HTTP_STATUS", "SOURCE_IO", "TIMEOUT", "SIZE_LIMIT", "INVALID_CHUNK", "ABORTED"]);
const processCodes = new Set(["INVALID_JSON", "INVALID_UTF8", "ARCHIVE_HASH_MISMATCH", "SOURCE_HASH_MISMATCH", "RECORD_COUNT_MISMATCH", "PROCESSING_FAILED"]);
const ioCodes = new Set(["ENOENT", "EACCES", "EPERM", "EIO", "ECONNRESET", "ETIMEDOUT"]);

/** Safe observed symptom, not a claim about the source's root cause. */
export class TransferReadError extends Error {
  constructor(code, httpStatus = null) {
    if (!readCodes.has(code) || (code === "HTTP_STATUS" && (!Number.isInteger(httpStatus) || httpStatus < 100 || httpStatus > 599))
      || (code !== "HTTP_STATUS" && httpStatus !== null)) throw Error("INVALID_READ_ERROR");
    super(code);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}
export class TransferProcessingError extends Error {
  constructor(code) {
    if (!processCodes.has(code)) throw Error("INVALID_PROCESSING_ERROR");
    super(code);
    this.code = code;
  }
}

function validateResource(r) {
  if (!object(r) || !label(r.id) || Object.keys(r).some(k => !["id", "expected"].includes(k))) throw Error("INVALID_RESOURCE");
  const e = r.expected;
  if (e === undefined) return { id: r.id, expected: null };
  if (!object(e) || Object.keys(e).some(k => !["byteLength", "sha256", "recordCount", "reference"].includes(k))
    || !label(e.reference) || !["byteLength", "sha256", "recordCount"].some(k => Object.hasOwn(e, k))
    || (e.byteLength !== undefined && !count(e.byteLength)) || (e.recordCount !== undefined && !count(e.recordCount))
    || (e.sha256 !== undefined && !digest(e.sha256))) throw Error("INVALID_EXPECTATION");
  return { id: r.id, expected: { ...copy(e), basis: "caller_declaration", independentlyVerified: false } };
}

/**
 * Receipts concern the supplied stream only. EOF is not ERP collection completeness.
 * Readers should honor AbortSignal; timeout still ends observation if they do not.
 * No source identity, independent timestamp, data loss or release authority is proven.
 */
export function createTransferJournal(options) {
  if (!object(options) || Object.keys(options).some(k => !["operationId", "sourceKind", "scope", "resources"].includes(k))
    || !["local_file", "api_response"].includes(options.sourceKind) || !label(options.scope)
    || (options.operationId !== undefined && !label(options.operationId))
    || !Array.isArray(options.resources) || !options.resources.length || options.resources.length > 100) throw Error("INVALID_OPERATION");
  const resources = options.resources.map(validateResource);
  if (new Set(resources.map(r => r.id)).size !== resources.length) throw Error("DUPLICATE_RESOURCE");
  const start = performance.now();
  const log = {
    schema: "transfer-journal-v1", operationId: options.operationId ?? randomUUID(),
    sourceKind: options.sourceKind, scope: options.scope, state: "running",
    startedAt: new Date().toISOString(), endedAt: null, durationMs: null,
    durationClock: "process_monotonic", timestampBasis: "local_clock",
    independentlyTimestamped: false, sourceIdentityVerified: false, dataLossProven: false,
    rootCause: "unknown", releaseAuthority: "none",
    resources: resources.map(r => ({ ...r, state: "not_started", attempts: [] })),
    stages: [], events: [],
  };
  const resourceMap = new Map(log.resources.map(r => [r.id, r]));
  const buffers = new Map();
  const attempts = new Map();
  let sequence = 0;
  const active = new Set();
  const emit = (type, details) => log.events.push({
    sequence: ++sequence, at: new Date().toISOString(), elapsedMs: elapsed(start), type, ...details,
  });
  const ensureRunning = () => { if (log.state !== "running") throw Error("OPERATION_FINISHED"); };
  const snapshot = () => freeze(copy(log));
  emit("operation_started", {});

  return Object.freeze({
    plan(resource) {
      ensureRunning();
      const checked = validateResource(resource);
      if (resourceMap.has(checked.id) || log.resources.length >= 100) throw Error("INVALID_RESOURCE_PLAN");
      const entry = { ...checked, state: "not_started", attempts: [] };
      log.resources.push(entry); resourceMap.set(entry.id, entry);
      emit("resource_planned", { resourceId: entry.id });
    },

    async receive(resourceId, reader, { timeoutMs = 30000, maxBytes = 2 * 1024 * 1024 } = {}) {
      ensureRunning();
      const r = resourceMap.get(resourceId);
      if (!r || typeof reader !== "function" || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300000
        || !Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > 16 * 1024 * 1024) throw Error("INVALID_RECEIVE");
      if (active.has(resourceId)) throw Error("RESOURCE_BUSY");
      if (r.attempts.length >= 20) throw Error("ATTEMPT_LIMIT");
      active.add(resourceId);
      const tick = performance.now();
      const a = {
        id: resourceId + ":" + (r.attempts.length + 1), resourceId, attempt: r.attempts.length + 1,
        startedAt: new Date().toISOString(), endedAt: null, durationMs: null,
        receiveState: "running", processingState: "not_started", streamEnded: false,
        bytesObserved: 0, bytesRetained: 0, observedSha256: null, hashScope: "retained_prefix",
        byteLengthComparison: "not_available", hashComparison: "not_available",
        recordsObserved: null, recordCountComparison: "not_available",
        observation: null, lastConfirmedBoundary: "attempt_started",
        dataLossProven: false, rootCause: "unknown", duplicateOf: null,
      };
      r.attempts.push(a);
      attempts.set(a.id, { resource: r, attempt: a });
      emit("receive_started", { resourceId, attemptId: a.id });
      const chunks = [], hasher = createHash("sha256"), controller = new AbortController();
      let observing = true, timer;
      const work = (async () => {
        const stream = await reader(controller.signal);
        if (!observing) return;
        a.lastConfirmedBoundary = "stream_opened";
        for await (const chunk of stream) {
          if (!observing) break;
          if (!(chunk instanceof Uint8Array)) throw new TransferReadError("INVALID_CHUNK");
          a.bytesObserved += chunk.byteLength;
          if (a.bytesObserved > maxBytes) throw new TransferReadError("SIZE_LIMIT");
          const bytes = Buffer.from(chunk);
          chunks.push(bytes); hasher.update(bytes);
          a.bytesRetained += bytes.length;
          a.lastConfirmedBoundary = "bytes_observed";
        }
        if (!observing) return;
        a.streamEnded = true;
        a.lastConfirmedBoundary = "stream_ended";
      })();
      try {
        await Promise.race([work, new Promise((_, reject) => {
          timer = setTimeout(() => reject(new TransferReadError("TIMEOUT")), timeoutMs);
        })]);
        observing = false;
        a.observedSha256 = hasher.digest("hex");
        a.hashScope = "complete_received_stream";
        const e = r.expected;
        a.byteLengthComparison = e?.byteLength === undefined ? "not_available" : e.byteLength === a.bytesRetained ? "match" : "mismatch";
        a.hashComparison = e?.sha256 === undefined ? "not_available" : e.sha256 === a.observedSha256 ? "match" : "mismatch";
        const previousAccepted = r.attempts.find(p => p !== a && p.receiveState === "accepted");
        if (previousAccepted && (previousAccepted.observedSha256 !== a.observedSha256 || previousAccepted.bytesRetained !== a.bytesRetained)) {
          a.receiveState = "conflict"; a.duplicateOf = previousAccepted.id; r.state = "conflict";
          a.observation = { code: "RETRY_CONTENT_CONFLICT", httpStatus: null };
          buffers.delete(previousAccepted.id);
        } else if ([a.byteLengthComparison, a.hashComparison].includes("mismatch")) {
          a.receiveState = "integrity_mismatch";
          a.observation = { code: "RECEIPT_EXPECTATION_MISMATCH", httpStatus: null };
        } else if (r.state === "conflict") {
          a.receiveState = "conflict";
          a.observation = { code: "RESOURCE_ALREADY_CONFLICTED", httpStatus: null };
        } else {
          const previous = r.attempts.find(p => p !== a && p.receiveState === "accepted");
          if (previous) {
            a.duplicateOf = previous.id;
            a.receiveState = previous.observedSha256 === a.observedSha256 && previous.bytesRetained === a.bytesRetained ? "duplicate" : "conflict";
            if (a.receiveState === "conflict") {
              r.state = "conflict";
              a.observation = { code: "RETRY_CONTENT_CONFLICT", httpStatus: null };
              buffers.delete(previous.id);
            }
          } else {
            a.receiveState = "accepted";
            r.state = "received";
            buffers.set(a.id, Buffer.concat(chunks));
          }
        }
      } catch (error) {
        observing = false;
        controller.abort();
        a.observedSha256 = hasher.digest("hex");
        a.receiveState = "failed";
        a.observation = {
          code: error instanceof TransferReadError ? error.code : "SOURCE_IO",
          httpStatus: error instanceof TransferReadError ? error.httpStatus : null,
          ioCode: ioCodes.has(error?.code) ? error.code : null,
        };
      } finally {
        observing = false;
        clearTimeout(timer);
        active.delete(resourceId);
        a.endedAt = new Date().toISOString(); a.durationMs = elapsed(tick);
        if (r.state === "not_started") r.state = "unreceived";
        emit("receive_finished", { resourceId, attemptId: a.id, state: a.receiveState, bytesObserved: a.bytesObserved,
          bytesRetained: a.bytesRetained, sha256: a.observedSha256, hashScope: a.hashScope, observation: a.observation });
      }
      return freeze({ attemptId: a.id, state: a.receiveState });
    },

    async process(attemptId, processor) {
      ensureRunning();
      const found = attempts.get(attemptId);
      if (!found || typeof processor !== "function") throw Error("INVALID_PROCESS");
      const { resource: r, attempt: a } = found;
      if (r.state === "conflict" || a.receiveState !== "accepted" || a.processingState !== "not_started" || !buffers.has(attemptId)) throw Error("PROCESSING_NOT_ALLOWED");
      if (active.has(r.id)) throw Error("RESOURCE_BUSY");
      active.add(r.id);
      const tick = performance.now();
      a.processingState = "running"; a.processingStartedAt = new Date().toISOString();
      emit("processing_started", { resourceId: r.id, attemptId });
      try {
        const processed = await processor(Buffer.from(buffers.get(attemptId)));
        if (!object(processed) || !Object.hasOwn(processed, "value") || Object.keys(processed).some(k => !["value", "recordsObserved"].includes(k))
          || (processed.recordsObserved !== undefined && !count(processed.recordsObserved))) throw new TransferProcessingError("PROCESSING_FAILED");
        a.recordsObserved = processed.recordsObserved ?? null;
        const expected = r.expected?.recordCount;
        a.recordCountComparison = expected === undefined || a.recordsObserved === null ? "not_available"
          : expected === a.recordsObserved ? "match" : "mismatch";
        if (a.recordCountComparison === "mismatch") throw new TransferProcessingError("RECORD_COUNT_MISMATCH");
        a.processingState = "completed";
        r.state = expected !== undefined && a.recordsObserved === null ? "processing_unconfirmed" : "processed";
        a.lastConfirmedBoundary = "processing_completed";
        return processed.value;
      } catch (error) {
        a.processingState = "failed"; r.state = "processing_failed";
        a.processingObservation = { code: error instanceof TransferProcessingError ? error.code : "PROCESSING_FAILED", rootCause: "unknown" };
        throw error;
      } finally {
        buffers.delete(attemptId); active.delete(r.id);
        a.processingEndedAt = new Date().toISOString(); a.processingDurationMs = elapsed(tick);
        emit("processing_finished", { resourceId: r.id, attemptId, state: a.processingState,
          recordsObserved: a.recordsObserved, recordCountComparison: a.recordCountComparison, observation: a.processingObservation ?? null });
      }
    },

    async step(name, task) {
      ensureRunning();
      if (!label(name) || typeof task !== "function" || log.stages.some(s => s.name === name)) throw Error("INVALID_STAGE");
      const key = Symbol(name);
      active.add(key);
      const tick = performance.now(), stage = { name, startedAt: new Date().toISOString(), state: "running" };
      log.stages.push(stage); emit("stage_started", { name });
      try {
        const result = await task();
        if (!object(result) || !["completed", "restricted"].includes(result.state) || !Object.hasOwn(result, "value")
          || Object.keys(result).some(k => !["state", "value", "code"].includes(k))
          || (result.code !== undefined && !label(result.code))) throw Error("INVALID_STAGE_RESULT");
        stage.state = result.state; stage.code = result.code ?? null;
        return result.value;
      } catch (error) {
        stage.state = "failed"; stage.code = "STAGE_FAILED";
        throw error;
      } finally {
        active.delete(key);
        stage.endedAt = new Date().toISOString(); stage.durationMs = elapsed(tick);
        emit("stage_finished", { name, state: stage.state, code: stage.code });
      }
    },

    finish(requestedState = "completed") {
      ensureRunning();
      if (active.size || !["completed", "restricted", "failed"].includes(requestedState)) throw Error("INVALID_FINISH");
      const severe = log.resources.some(r => ["conflict", "processing_failed"].includes(r.state))
        || log.stages.some(s => s.state === "failed");
      const incomplete = log.resources.some(r => r.state !== "processed") || log.stages.some(s => s.state === "restricted");
      log.state = requestedState === "failed" || severe ? "failed"
        : requestedState === "restricted" || incomplete ? "restricted" : "completed";
      log.endedAt = new Date().toISOString(); log.durationMs = elapsed(start);
      log.summary = {
        plannedResources: log.resources.length,
        receivedResources: log.resources.filter(r => ["received", "processed", "processing_unconfirmed", "processing_failed"].includes(r.state)).length,
        processedResources: log.resources.filter(r => r.state === "processed").length,
        uniqueReceivedBytes: log.resources.filter(r => r.state !== "conflict").reduce((sum, r) =>
          sum + (r.attempts.find(a => a.receiveState === "accepted")?.bytesRetained ?? 0), 0),
        duplicateAttempts: log.resources.flatMap(r => r.attempts).filter(a => a.receiveState === "duplicate").length,
        conflictedResources: log.resources.filter(r => r.state === "conflict").length,
      };
      emit("operation_finished", { state: log.state });
      return snapshot();
    },
    snapshot,
  });
}

/** Preserve declared upstream facts without manufacturing old network timings. */
export function describeDeclaredRetrieval(review, descriptors) {
  if (!object(review) || !object(review.sourceHashes) || !object(review.sourceSnapshot) || !Array.isArray(descriptors)
    || !descriptors.every(d => object(d) && ["headers", "items"].includes(d.role) && label(d.collection))) throw Error("INVALID_CAPTURE_DESCRIPTION");
  const scope = review.sourceSnapshot.retrieval;
  return freeze({
    basis: "supplied_capture_log_not_live_observation", timing: "not_observed",
    sourceIdentityVerified: false, dataLossProven: false, rootCause: "unknown",
    collections: descriptors.map(({ role, collection }) => {
      const payload = review.sourceSnapshot[role];
      const received = Array.isArray(payload?.d?.results) ? payload.d.results.length : null;
      const rawCount = payload?.d?.__count;
      const reported = typeof rawCount === "string" && /^\d{1,12}$/.test(rawCount) ? Number(rawCount) : null;
      return {
        role, collection, inputSha256: review.sourceHashes[role] ?? null,
        reportedRecords: reported, receivedRecords: received,
        reportedGap: reported !== null && received !== null && reported >= received ? reported - received : null,
        continuationPresent: object(payload?.d) ? Object.hasOwn(payload.d, "__next") : null,
        coverage: review.coverage?.[role] ?? null,
        attempts: (Array.isArray(scope?.requests) ? scope.requests : [])
          .filter(r => object(r) && r.collection === collection).map((r, i) => ({
            reference: label(r.id) ? r.id : "unidentified:" + (i + 1),
            httpStatus: Number.isInteger(r.httpStatus) && r.httpStatus >= 100 && r.httpStatus <= 599 ? r.httpStatus : null,
            startedAt: null, endedAt: null, durationMs: null,
            observationBasis: "supplied_log", rootCause: "unknown", dataLossProven: false,
          })),
      };
    }),
  });
}
