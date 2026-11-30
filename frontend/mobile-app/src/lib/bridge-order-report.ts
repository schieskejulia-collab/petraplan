import { z } from "zod";

export const orderReportByteLimit = 2 * 1024 * 1024;
const label = z.string().max(4000);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const duration = z.number().finite().nonnegative().nullable();
const timestamp = z.string().datetime({ offset: true });
const hashes = z.record(hash);
const outcome = z.enum(["passed", "error", "undecidable", "not_evaluated"]);
const assessment = z.object({
  ruleId: label, ruleInstance: label, outcome, code: label,
  locations: z.array(label).max(10000), related: z.array(label).max(10000),
  observed: z.record(z.unknown()),
  basis: z.object({ profileId: label, profileVersion: label, profileSha256: hash,
    sourceHashes: hashes, sourceIdentityVerified: z.literal(false) }),
});
const coverage = z.object({
  state: z.enum(["complete", "ordered_prefix", "unknown"]), reason: label,
  conditionalOnDeclaredCapture: z.literal(true), independentlyVerified: z.literal(false),
}).passthrough();
const review = z.object({
  engineVersion: z.literal("profiled-order-review-v1"),
  profile: z.object({ id: label, version: label, sha256: hash, purpose: z.literal("test-only"),
    evidenceReferences: z.array(label), binding: z.literal("pinned_application_registry") }).nullable(),
  sourceHashes: hashes, contractProblems: z.array(z.object({ code: label })),
  assessments: z.array(assessment).max(50000), findings: z.array(assessment).max(50000),
  coverage: z.object({ headers: coverage, items: coverage,
    orders: z.array(z.object({ key: z.array(label), headerIndices: z.array(count),
      state: z.enum(["complete", "unknown"]), conditionalOnDeclaredCapture: z.literal(true),
      independentlyVerified: z.literal(false) })).max(10000) }).nullable(),
  sourceSnapshot: z.unknown(),
  summary: z.object({ errors: count, undecidable: count, notEvaluated: count }).optional(),
  canonicalRecord: z.null(), sourceIdentityVerified: z.literal(false),
  releaseAuthority: z.literal("none"), writePolicy: z.literal("forbidden"),
});
const attempt = z.object({
  id: label, resourceId: label, attempt: count, startedAt: timestamp,
  endedAt: timestamp.nullable(), durationMs: duration,
  receiveState: z.enum(["accepted", "duplicate", "conflict", "integrity_mismatch", "failed", "running"]),
  processingState: z.enum(["not_started", "running", "completed", "failed"]),
  streamEnded: z.boolean(), bytesObserved: count, bytesRetained: count,
  observedSha256: hash.nullable(), hashScope: z.enum(["retained_prefix", "complete_received_stream"]),
  byteLengthComparison: z.enum(["not_available", "match", "mismatch"]),
  hashComparison: z.enum(["not_available", "match", "mismatch"]),
  recordsObserved: count.nullable(), recordCountComparison: z.enum(["not_available", "match", "mismatch"]),
  lastConfirmedBoundary: label,
  observation: z.object({ code: label, httpStatus: count.nullable() }).passthrough().nullable(),
  duplicateOf: label.nullable(), dataLossProven: z.literal(false), rootCause: z.literal("unknown"),
}).passthrough();
const trace = z.object({
  schema: z.literal("transfer-journal-v1"), operationId: label,
  sourceKind: z.enum(["local_file", "api_response"]), scope: label,
  state: z.enum(["running", "completed", "restricted", "failed"]),
  startedAt: timestamp, endedAt: timestamp.nullable(), durationMs: duration,
  durationClock: z.literal("process_monotonic"), timestampBasis: z.literal("local_clock"),
  independentlyTimestamped: z.literal(false), sourceIdentityVerified: z.literal(false),
  dataLossProven: z.literal(false), rootCause: z.literal("unknown"), releaseAuthority: z.literal("none"),
  resources: z.array(z.object({ id: label, expected: z.object({
    reference: label, byteLength: count.optional(), sha256: hash.optional(), recordCount: count.optional(),
    basis: z.literal("caller_declaration"), independentlyVerified: z.literal(false),
  }).nullable(), state: z.enum(["not_started", "received", "unreceived", "processed", "processing_unconfirmed", "processing_failed", "conflict"]), attempts: z.array(attempt).max(1000) })).max(1000),
  stages: z.array(z.object({ name: label, startedAt: timestamp, endedAt: timestamp.optional(),
    durationMs: duration.optional(), state: z.enum(["running", "completed", "restricted", "failed"]), code: label.nullable().optional() })).max(1000),
  events: z.array(z.object({ sequence: count, at: timestamp, elapsedMs: duration, type: label }).passthrough()).max(50000),
  summary: z.object({ plannedResources: count, receivedResources: count, processedResources: count,
    uniqueReceivedBytes: count, duplicateAttempts: count, conflictedResources: count }).optional(),
}).passthrough();
const local = z.object({ reportType: z.literal("profiled-order-review-v1"),
  completedAt: timestamp, validation: review, executionTrace: trace, executionTraceSha256: hash }).passthrough();
const sidecar = z.object({ schema: z.literal("profiled-review-transfer-evidence-v1"),
  executionTrace: trace, executionTraceSha256: hash, tracePersistenceIndependentlyVerified: z.literal(false),
  reportPersistence: z.object({ state: z.enum(["not_written", "written", "write_failed"]) }).passthrough(),
}).passthrough();
const recovered = z.object({ schema: z.literal("transfer-checkpoint-recovery-v1"),
  executionTrace: trace, executionTraceSha256: hash,
  recovery: z.object({ logSha256: hash, lastRecordSha256: hash, verifiedRecords: count.min(1).max(4096),
    tailState: z.enum(["incomplete_tail_ignored", "no_partial_tail_observed"]), ignoredTailBytes: count,
    lastBoundary: label, lastCheckpointCreatedAt: timestamp, completionRecorded: z.boolean(), state: z.enum(["closed_record_observed", "completion_unproven"]),
    automaticResumeAllowed: z.literal(false), newOperationRequiredForRestart: z.literal(true), activeWriterRuledOut: z.literal(false),
    independentlyTimestamped: z.literal(false), durableStorageIndependentlyVerified: z.literal(false), rootCause: z.literal("unknown"), dataLossProven: z.literal(false),
  }),
  reportPersistence: z.object({ state: z.enum(["not_written", "written", "write_failed"]), sha256: hash.optional() }),
  validation: z.null(), releaseAuthority: z.literal("none"), writePolicy: z.literal("forbidden"),
}).passthrough();
const controlled = z.object({ reportType: z.literal("controlled-order-read-v1"),
  state: z.enum(["completed", "restricted", "blocked"]), sourceId: label.nullable(),
  purpose: z.literal("test-only"), releaseAuthority: z.literal("none"), writePolicy: z.literal("forbidden"),
  failure: z.object({ phase: label, code: label, rootCause: z.literal("unknown"), dataLossProven: z.literal(false) }).nullable(),
  authorizationChecks: z.array(z.object({ at: timestamp, durationMs: duration, permitted: z.boolean(), basis: z.literal("server_authorizer") })).max(1000),
  consistency: z.object({ state: z.enum(["token_observed", "unobserved"]), tokenSha256: hash.nullable(),
    contractReference: label.nullable(), guaranteeIndependentlyVerified: z.literal(false) }),
  validation: review.nullable(), executionTrace: trace, executionTraceSha256: hash,
  network: z.array(z.object({ resourceId: label, status: count.nullable(), observedFailure: label.nullable(),
    startedAt: timestamp, endedAt: timestamp.nullable(), durationMs: duration }).passthrough()).max(1000),
  limitations: z.array(label),
  checkpoints: z.object({ mode: z.enum(["memory_only", "scoped_local_metadata"]),
    state: z.enum(["disabled", "not_created", "open", "closed", "failed"]),
    durableStorageIndependentlyVerified: z.literal(false) }).optional(),
}).passthrough();

export type DisplayAssessment = z.infer<typeof assessment>;
export type DisplayTrace = z.infer<typeof trace>;
export type OrderReport = { kind: "local" | "controlled"; validation: z.infer<typeof review> | null;
  trace: DisplayTrace | null; traceHashChecked: boolean; fileSha256: string;
  collections: Record<string, "headers" | "items">;
  controlled: z.infer<typeof controlled> | null; recovery: (z.infer<typeof recovered>["recovery"] & {
    reportPersistence: z.infer<typeof recovered>["reportPersistence"];
  }) | null };
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
// Display addressing only, not a second rule implementation. Tests bind this to the engine's profile.
const addressedProfile = { id: "synthetic-order-review-v2", version: "2.0.0",
  sha256: "c574c201d5ba3fdcf4c9e76f938de5fc02b57991b7ec816696ef69920cb43d30" };
export async function sha256Bytes(bytes: BufferSource): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2, "0")).join("");
}
const equal = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => equal(v, b[i]));
  return object(a) && object(b) && Object.keys(a).length === Object.keys(b).length
    && Object.keys(a).every(k => Object.hasOwn(b, k) && equal(a[k], b[k]));
};
function inconsistent(): never { throw Error("Der Bericht ist widersprüchlich: Befunde, Regelbasis, Zähler oder Übertragungsnachweise passen nicht zusammen."); }

// Duplicate members would silently overwrite evidence. Limit depth before recursive validation.
function decode(raw: string): unknown {
  const stack: ({ keys: Set<string>; key: boolean } | null)[] = [];
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === "{" || c === "[") {
      stack.push(c === "{" ? { keys: new Set(), key: true } : null);
      if (stack.length > 80) throw Error("Die JSON-Verschachtelung ist zu tief.");
    } else if (c === "}" || c === "]") stack.pop();
    else if (c === "," && stack.at(-1)) stack.at(-1)!.key = true;
    else if (c === '"') {
      const start = i++;
      while (i < raw.length) { if (raw[i] === "\\") { i += 2; continue; } if (raw[i] === '"') break; i++; }
      const frame = stack.at(-1);
      if (frame?.key) {
        const k = JSON.parse(raw.slice(start, i + 1));
        if (frame.keys.has(k)) throw Error("Doppelte JSON-Feldnamen sind nicht zulässig.");
        frame.keys.add(k); frame.key = false;
      }
    }
  }
  return JSON.parse(raw);
}

export function reviewCounts(validation: OrderReport["validation"]) {
  const rows = validation?.assessments ?? [];
  return { errors: rows.filter(a => a.outcome === "error").length,
    undecidable: rows.filter(a => a.outcome === "undecidable").length,
    notEvaluated: rows.filter(a => a.outcome === "not_evaluated").length,
    passed: rows.filter(a => a.outcome === "passed").length };
}

/** Reads saved results only; never executes rules, grants release, or calls an ERP. */
export async function parseOrderReport(bytes: ArrayBuffer): Promise<OrderReport> {
  if (bytes.byteLength > orderReportByteLimit) throw Error("Der Prüfbericht ist zu groß. Erlaubt sind höchstens 2 MiB.");
  let decoded: unknown;
  try { decoded = decode(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch (error) { throw Error(error instanceof Error ? `Unlesbarer Prüfbericht: ${error.message}` : "Unlesbarer Prüfbericht."); }
  const raw = object(decoded) ? decoded : {};
  let validation: OrderReport["validation"], execution: DisplayTrace | null = null;
  let network: OrderReport["controlled"] = null;
  let recovery: OrderReport["recovery"] = null;
  if (raw.reportType === "controlled-order-read-v1") {
    const parsed = controlled.safeParse(raw);
    if (!parsed.success) throw Error("Kein unterstützter kontrollierter Abrufbericht.");
    network = parsed.data; validation = network.validation; execution = network.executionTrace;
    if ((network.state === "blocked") !== (network.failure !== null)
      || (network.failure !== null && validation !== null)
      || (network.state === "completed" && (execution.state !== "completed" || !validation || validation.contractProblems.length))
      || (network.state !== "blocked" && network.authorizationChecks.some(a => !a.permitted))) inconsistent();
    if (network.checkpoints && ((network.checkpoints.mode === "memory_only") !== (network.checkpoints.state === "disabled")
      || (network.checkpoints.state === "failed" && (network.state !== "blocked" || validation !== null)))) inconsistent();
  } else if (raw.schema === "transfer-checkpoint-recovery-v1") {
    const parsed = recovered.safeParse(raw);
    if (!parsed.success) throw Error("Kein unterstützter wiederhergestellter Speicherpunkt.");
    recovery = { ...parsed.data.recovery, reportPersistence: parsed.data.reportPersistence };
    execution = parsed.data.executionTrace; validation = null;
    if (recovery.completionRecorded !== (recovery.lastBoundary === "operation_closed")
      || (recovery.tailState === "incomplete_tail_ignored") !== (recovery.ignoredTailBytes > 0)
      || (recovery.state === "closed_record_observed") !== (recovery.completionRecorded && recovery.ignoredTailBytes === 0)
      || (recovery.completionRecorded && execution.state === "running")
      || (recovery.reportPersistence.state === "written") !== (recovery.reportPersistence.sha256 !== undefined)) inconsistent();
  } else if (raw.schema === "profiled-review-transfer-evidence-v1") {
    const parsed = sidecar.safeParse(raw);
    if (!parsed.success) throw Error("Kein unterstützter separater Übertragungsnachweis.");
    validation = null; execution = parsed.data.executionTrace;
  } else if (raw.reportType === "profiled-order-review-v1") {
    const parsed = local.safeParse(raw);
    if (!parsed.success) throw Error("Kein unterstützter lokaler Regelprüfbericht.");
    validation = parsed.data.validation; execution = parsed.data.executionTrace;
  } else {
    const parsed = review.safeParse(raw);
    if (!parsed.success) throw Error("Kein unterstützter Regelprüfbericht. Quelldaten und Lösungsschlüssel sind eigene Dokumente.");
    validation = parsed.data;
  }
  if (validation) {
    const findings = validation.assessments.filter(a => a.outcome === "error" || a.outcome === "undecidable");
    if (!equal(findings, validation.findings)) inconsistent();
    const counts = reviewCounts(validation);
    if (validation.summary && Object.entries(validation.summary).some(([k, n]) => counts[k as keyof typeof counts] !== n)) inconsistent();
    if (validation.contractProblems.length && validation.assessments.length) inconsistent();
    for (const a of validation.assessments) {
      const p = validation.profile;
      if (!p || a.basis.profileId !== p.id || a.basis.profileVersion !== p.version
        || a.basis.profileSha256 !== p.sha256 || !equal(a.basis.sourceHashes, validation.sourceHashes)) inconsistent();
    }
  }
  if (execution) {
    const digest = await sha256Bytes(new TextEncoder().encode(JSON.stringify(raw.executionTrace)));
    if (digest !== raw.executionTraceSha256) throw Error("Die Prüfsumme des Übertragungsjournals stimmt nicht.");
    const ids = new Set<string>(), attempts = new Set<string>();
    for (const resource of execution.resources) {
      if (ids.has(resource.id)) inconsistent(); ids.add(resource.id);
      for (const a of resource.attempts) {
        if (attempts.has(a.id) || a.resourceId !== resource.id || a.bytesRetained > a.bytesObserved
          || (a.hashScope === "complete_received_stream" && !a.streamEnded)) inconsistent();
        attempts.add(a.id);
      }
    }
    if (execution.state === "completed" && (execution.resources.some(r => r.state !== "processed")
      || execution.stages.some(s => s.state !== "completed"))) inconsistent();
    if (execution.summary) {
      const resources = execution.resources;
      const expected = {
        plannedResources: resources.length,
        receivedResources: resources.filter(r => ["received", "processed", "processing_unconfirmed", "processing_failed"].includes(r.state)).length,
        processedResources: resources.filter(r => r.state === "processed").length,
        uniqueReceivedBytes: resources.filter(r => r.state !== "conflict").reduce((n, r) => n + (r.attempts.find(a => a.receiveState === "accepted")?.bytesRetained ?? 0), 0),
        duplicateAttempts: resources.flatMap(r => r.attempts).filter(a => a.receiveState === "duplicate").length,
        conflictedResources: resources.filter(r => r.state === "conflict").length,
      };
      if (!equal(expected, execution.summary)) inconsistent();
    }
  }
  const collections: OrderReport["collections"] = {};
  const pinned = addressedProfile;
  if (validation?.profile?.id === pinned.id && validation.profile.version === pinned.version
    && validation.profile.sha256 === pinned.sha256) {
    collections.A_SalesOrder = "headers"; collections.A_SalesOrderItem = "items";
  }
  if (validation?.assessments.length && Object.keys(collections).length) {
    const snapshot = validation.sourceSnapshot;
    for (const a of validation.assessments) for (const location of [...a.locations, ...a.related]) {
      const match = /^([^:]+):\/d\/results\/(0|[1-9]\d*)(?:\/(?:[^~]|~[01])*)?$/.exec(location);
      const role = match ? collections[match[1]] : undefined;
      const payload = role && object(snapshot) ? snapshot[role] : null;
      const rows = object(payload) && object(payload.d) ? payload.d.results : null;
      if (!match || !role || !Array.isArray(rows) || Number(match[2]) >= rows.length) inconsistent();
    }
  }
  return { kind: network ? "controlled" : "local", validation, trace: execution, collections,
    controlled: network, recovery, traceHashChecked: execution !== null, fileSha256: await sha256Bytes(bytes) };
}

export const outcomeLabels = { passed: "Regel erfüllt", error: "Fehler", undecidable: "Unentscheidbar", not_evaluated: "Nicht geprüft" } as const;

export function originalAtLocation(report: OrderReport, location: string): { state: "present" | "missing" | "unmapped"; value?: unknown } {
  const split = location.indexOf(":");
  const collection = location.slice(0, split);
  const role = Object.hasOwn(report.collections, collection) ? report.collections[collection] : undefined;
  const pointer = location.slice(split + 1);
  const snapshot = report.validation?.sourceSnapshot;
  if (split < 1 || !role || !pointer.startsWith("/") || /~(?![01])/.test(pointer) || !object(snapshot)) return { state: "unmapped" };
  let value: unknown = snapshot[role];
  for (const token of pointer.split("/").slice(1)) {
    const key = token.replaceAll("~1", "/").replaceAll("~0", "~");
    if ((!object(value) && !Array.isArray(value)) || !Object.hasOwn(value, key)) return { state: "missing" };
    value = (value as Record<string, unknown>)[key];
  }
  return { state: "present", value };
}
