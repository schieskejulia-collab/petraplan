// Test-only process fixture: the parent kills this process after a real persisted HTTPS receipt boundary.
import { readFile } from 'node:fs/promises';
import { request } from 'node:https';
import { createControlledOrderReader, type OrderReadSource } from './controlledOrderRead.js';
import { createOrderCheckpointStore, type OrderCheckpointStore } from './orderCheckpointStore.js';
import { openPinnedHttps } from './trustedSourceReader.js';
import { syntheticOrderProfileV2 } from '#bridge/profiles.mjs';

const [port, certificatePath, root] = process.argv.slice(2);
process.once('message', async ({ source, token }: { source: OrderReadSource; token: string }) => {
  const ca = await readFile(certificatePath), store = createOrderCheckpointStore(root);
  const halted: OrderCheckpointStore = { ...store, create: async (scope, trace) => {
    const writer = await store.create(scope, trace);
    return { ...writer, append: async (boundary, current, report) => {
      const ack = await writer.append(boundary, current, report);
      if (boundary === 'receive_progress') {
        process.send?.({ operationId: current.operationId });
        await new Promise(() => { setInterval(() => {}, 1000); });
      }
      return ack;
    } };
  } };
  const withCA = ((url: any, options: any, callback: any) => request(url, { ...options, ca }, callback)) as typeof request;
  const reader = createControlledOrderReader({ profiles: [syntheticOrderProfileV2], sources: [source],
    authorize: async () => true, credential: () => token, checkpointStore: halted }, {
    resolve: async () => [{ address: '93.184.216.34', family: 4 }],
    open: async (s, _address, options) => {
      const target = new URL(s.source_url); target.port = port;
      return openPinnedHttps({ ...s, source_url: target.href }, { address: '127.0.0.1', family: 4 }, options, withCA);
    },
  });
  await reader.run({ sourceId: source.id }, 'reviewer');
  process.exitCode = 1;
});
