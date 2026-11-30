import { createTransferJournal } from '../../../../shared/order-validation/transfer-journal.mjs';
import { createTransferCheckpointLog } from '../../../../shared/order-validation/transfer-checkpoints.mjs';
const [path, phase] = process.argv.slice(2);
const j = createTransferJournal({ operationId: 'crash-test', sourceKind: 'local_file', scope: 'crash-test', resources: [{ id: 'input' }] });
const log = await createTransferCheckpointLog(path, j.snapshot());
const waitForKill = async boundary => {
  process.send({ boundary });
  await new Promise(() => { setInterval(() => {}, 1000); });
};
const r = await j.receive('input', async () => {
  await log.append('receive_started', j.snapshot());
  return (async function* () {
    yield Buffer.from('first-chunk');
    await log.append('receive_progress', j.snapshot());
    if (phase === 'receive') await waitForKill('receive_progress');
  })();
});
await log.append('receive_finished', j.snapshot());
await j.process(r.attemptId, async () => {
  await log.append('processing_started', j.snapshot());
  if (phase === 'processing') await waitForKill('processing_started');
  return { value: null };
});
await log.append('report_write_started', j.finish());
await waitForKill('report_write_started');
