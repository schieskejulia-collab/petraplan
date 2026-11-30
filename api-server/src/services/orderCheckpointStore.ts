import { createHash } from 'node:crypto';
import { lstat, mkdir, opendir, realpath } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { createTransferCheckpointLog, recoverTransferCheckpoints, type TransferRecovery } from '#bridge/transfer-checkpoints.mjs';
import type { TransferSnapshot } from '#bridge/transfer-journal.mjs';

export type OrderCheckpointScope = Readonly<{ actor: string; sourceId: string; sourceBindingSha256: string }>;
export type OrderCheckpointWriter = Awaited<ReturnType<typeof createTransferCheckpointLog>>;
export type OrderCheckpointStore = Readonly<{
  create(scope: OrderCheckpointScope, trace: TransferSnapshot): Promise<OrderCheckpointWriter>;
  recover(scope: OrderCheckpointScope, operationId: string): Promise<TransferRecovery>;
  list(scope: OrderCheckpointScope): Promise<Readonly<{ operations: readonly string[]; truncated: boolean }>>;
}>;
const label = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(s);
export const isOrderOperationId = (s: unknown): s is string => typeof s === 'string'
  && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(s);
const hash = (s: string) => createHash('sha256').update(s).digest('hex');

/** Application-owned Linux directory. Authorization remains the reader's responsibility. */
export function createOrderCheckpointStore(root: string): OrderCheckpointStore {
  if (typeof root !== 'string' || !isAbsolute(root) || root !== resolve(root) || process.platform !== 'linux')
    throw Error('CHECKPOINT_STORAGE_UNAVAILABLE');
  const privateDirectory = async (path: string) => {
    const stat = await lstat(path);
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0)
      throw Error('CHECKPOINT_STORAGE_UNAVAILABLE');
  };
  const directory = async (scope: OrderCheckpointScope, create: boolean) => {
    if (!scope || !label(scope.actor) || !label(scope.sourceId) || !/^[a-f0-9]{64}$/.test(scope.sourceBindingSha256))
      throw Error('INVALID_CHECKPOINT_SCOPE');
    await privateDirectory(root);
    if (await realpath(root) !== root) throw Error('CHECKPOINT_STORAGE_UNAVAILABLE');
    const name = hash(JSON.stringify([scope.actor, scope.sourceId, scope.sourceBindingSha256]));
    const path = join(root, name);
    if (create) {
      try { await mkdir(path, { mode: 0o700 }); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
    }
    try { await privateDirectory(path); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw Object.assign(Error('CHECKPOINT_SCOPE_NOT_FOUND'), { code: 'CHECKPOINT_SCOPE_NOT_FOUND' });
      throw error;
    }
    return path;
  };
  return Object.freeze({
    async create(scope, trace) {
      if (!isOrderOperationId(trace.operationId) || trace.sourceKind !== 'api_response' || trace.scope !== 'controlled_test_order_read')
        throw Error('INVALID_CHECKPOINT_SCOPE');
      return createTransferCheckpointLog(join(await directory(scope, true), trace.operationId + '.ndjson'), trace);
    },
    async recover(scope, operationId) {
      if (!isOrderOperationId(operationId)) throw Error('INVALID_OPERATION_ID');
      const report = await recoverTransferCheckpoints(join(await directory(scope, false), operationId + '.ndjson'));
      if (report.executionTrace.operationId !== operationId || report.executionTrace.sourceKind !== 'api_response'
        || report.executionTrace.scope !== 'controlled_test_order_read') throw Error('CHECKPOINT_SCOPE_MISMATCH');
      return report;
    },
    async list(scope) {
      let path: string;
      try { path = await directory(scope, false); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === 'CHECKPOINT_SCOPE_NOT_FOUND') return { operations: [], truncated: false }; throw error; }
      const operations: string[] = [];
      const stream = await opendir(path);
      let scanned = 0, truncated = false;
      for await (const entry of stream) {
        if (++scanned > 100) { truncated = true; break; }
        const id = entry.name.endsWith('.ndjson') ? entry.name.slice(0, -7) : '';
        if (entry.isFile() && isOrderOperationId(id)) operations.push(id);
      }
      return Object.freeze({ operations: Object.freeze(operations.sort()), truncated });
    },
  });
}
