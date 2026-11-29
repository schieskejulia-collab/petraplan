export type ReceiptState = "accepted" | "duplicate" | "conflict" | "integrity_mismatch" | "failed";
export type OperationState = "running" | "completed" | "restricted" | "failed";
export type TransferExpectation = Readonly<{
  reference: string;
  byteLength?: number;
  sha256?: string;
  recordCount?: number;
}>;
export type TransferResource = Readonly<{ id: string; expected?: TransferExpectation }>;
export type TransferAttempt = Readonly<{
  id: string;
  resourceId: string;
  attempt: number;
  startedAt: string;
  endedAt: string | null;
  durationMs: number | null;
  receiveState: ReceiptState | "running";
  processingState: "not_started" | "running" | "completed" | "failed";
  streamEnded: boolean;
  bytesObserved: number;
  bytesRetained: number;
  observedSha256: string | null;
  hashScope: "retained_prefix" | "complete_received_stream";
  byteLengthComparison: "not_available" | "match" | "mismatch";
  hashComparison: "not_available" | "match" | "mismatch";
  recordsObserved: number | null;
  recordCountComparison: "not_available" | "match" | "mismatch";
  lastConfirmedBoundary: string;
  observation: Readonly<{ code: string; httpStatus: number | null; ioCode?: string | null }> | null;
  processingObservation?: Readonly<{ code: string; rootCause: "unknown" }>;
  processingStartedAt?: string;
  processingEndedAt?: string;
  processingDurationMs?: number;
  duplicateOf: string | null;
  dataLossProven: false;
  rootCause: "unknown";
}>;
export type TransferSnapshot = Readonly<{
  schema: "transfer-journal-v1";
  operationId: string;
  sourceKind: "local_file" | "api_response";
  scope: string;
  state: OperationState;
  startedAt: string;
  endedAt: string | null;
  durationMs: number | null;
  durationClock: "process_monotonic";
  timestampBasis: "local_clock";
  independentlyTimestamped: false;
  sourceIdentityVerified: false;
  dataLossProven: false;
  rootCause: "unknown";
  releaseAuthority: "none";
  resources: readonly Readonly<{
    id: string;
    expected: (TransferExpectation & Readonly<{ basis: "caller_declaration"; independentlyVerified: false }>) | null;
    state: "not_started" | "received" | "unreceived" | "processed" | "processing_unconfirmed" | "processing_failed" | "conflict";
    attempts: readonly TransferAttempt[];
  }>[];
  stages: readonly Readonly<{
    name: string; startedAt: string; endedAt?: string; durationMs?: number;
    state: OperationState; code?: string | null;
  }>[];
  events: readonly Readonly<{
    sequence: number; at: string; elapsedMs: number; type: string;
    [key: string]: unknown;
  }>[];
  summary?: Readonly<{
    plannedResources: number; receivedResources: number; processedResources: number;
    uniqueReceivedBytes: number; duplicateAttempts: number; conflictedResources: number;
  }>;
}>;
export class TransferReadError extends Error {
  readonly code: string;
  readonly httpStatus: number | null;
  constructor(code: "HTTP_STATUS" | "SOURCE_IO" | "TIMEOUT" | "SIZE_LIMIT" | "INVALID_CHUNK" | "ABORTED", httpStatus?: number | null);
}
export class TransferProcessingError extends Error {
  readonly code: string;
  constructor(code: "INVALID_JSON" | "INVALID_UTF8" | "ARCHIVE_HASH_MISMATCH" | "SOURCE_HASH_MISMATCH" | "RECORD_COUNT_MISMATCH" | "PROCESSING_FAILED");
}
export function createTransferJournal(options: Readonly<{
  operationId?: string;
  sourceKind: "local_file" | "api_response";
  scope: string;
  resources: readonly TransferResource[];
}>): Readonly<{
  plan(resource: TransferResource): void;
  receive(resourceId: string, reader: (signal: AbortSignal) =>
    AsyncIterable<Uint8Array> | Iterable<Uint8Array> | Promise<AsyncIterable<Uint8Array> | Iterable<Uint8Array>>,
    options?: Readonly<{ timeoutMs?: number; maxBytes?: number }>): Promise<Readonly<{ attemptId: string; state: ReceiptState }>>;
  process<T>(attemptId: string, processor: (bytes: Uint8Array) =>
    { value: T; recordsObserved?: number } | Promise<{ value: T; recordsObserved?: number }>): Promise<T>;
  step<T>(name: string, task: () =>
    { state: "completed" | "restricted"; value: T; code?: string }
    | Promise<{ state: "completed" | "restricted"; value: T; code?: string }>): Promise<T>;
  finish(requestedState?: Exclude<OperationState, "running">): TransferSnapshot;
  snapshot(): TransferSnapshot;
}>;
export function describeDeclaredRetrieval(review: unknown, descriptors: readonly Readonly<{
  role: "headers" | "items"; collection: string;
}>[]): Readonly<{
  basis: "supplied_capture_log_not_live_observation";
  timing: "not_observed"; sourceIdentityVerified: false; dataLossProven: false; rootCause: "unknown";
  collections: readonly Readonly<{
    role: "headers" | "items"; collection: string; inputSha256: string | null;
    reportedRecords: number | null; receivedRecords: number | null; reportedGap: number | null;
    continuationPresent: boolean | null; coverage: unknown;
    attempts: readonly Readonly<{
      reference: string; httpStatus: number | null;
      startedAt: null; endedAt: null; durationMs: null;
      observationBasis: "supplied_log"; rootCause: "unknown"; dataLossProven: false;
    }>[];
  }>[];
}>;
