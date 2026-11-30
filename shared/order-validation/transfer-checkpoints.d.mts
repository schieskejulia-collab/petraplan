import type { TransferSnapshot } from './transfer-journal.mjs';
export const checkpointLimits: Readonly<{ bytes: number; frameBytes: number; records: number }>;
export type CheckpointReportState = Readonly<{ state: 'written'; sha256: string } | { state: 'not_written' | 'write_failed' }>;
export type TransferRecovery = Readonly<{
  schema: 'transfer-checkpoint-recovery-v1'; executionTrace: TransferSnapshot; executionTraceSha256: string;
  recovery: Readonly<{
    logSha256: string; lastRecordSha256: string; verifiedRecords: number;
    tailState: 'incomplete_tail_ignored' | 'no_partial_tail_observed'; ignoredTailBytes: number;
    lastBoundary: string; lastCheckpointCreatedAt: string; completionRecorded: boolean; state: 'closed_record_observed' | 'completion_unproven';
    automaticResumeAllowed: false; newOperationRequiredForRestart: true; activeWriterRuledOut: false;
    independentlyTimestamped: false; durableStorageIndependentlyVerified: false; rootCause: 'unknown'; dataLossProven: false;
  }>;
  reportPersistence: CheckpointReportState; validation: null; releaseAuthority: 'none'; writePolicy: 'forbidden'; limitations: readonly string[];
}>;
export function createTransferCheckpointLog(path: string, initialTrace: TransferSnapshot): Promise<Readonly<{
  append(boundary: string, trace: TransferSnapshot, report?: CheckpointReportState): Promise<Readonly<{
    sequence: number; sha256: string; bytes: number; acknowledgement: 'file_sync_resolved'; durableStorageIndependentlyVerified: false;
  }>>;
  close(): Promise<void>;
}>>;
export function recoverTransferCheckpoints(path: string): Promise<TransferRecovery>;
