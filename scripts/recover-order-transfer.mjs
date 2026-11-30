import { open } from 'node:fs/promises';
import { resolve } from 'node:path';
import { recoverTransferCheckpoints } from '../shared/order-validation/transfer-checkpoints.mjs';

async function main() {
  const args = new Map();
  for (let i = 2; i < process.argv.length; i += 2) {
    const key = process.argv[i], value = process.argv[i + 1];
    if (!['--journal', '--output'].includes(key) || !value || args.has(key)) throw Error('INVALID_RECOVERY_ARGUMENTS');
    args.set(key, value);
  }
  if (args.size !== 2 || resolve(args.get('--journal')) === resolve(args.get('--output'))) throw Error('INVALID_RECOVERY_ARGUMENTS');
  const report = await recoverTransferCheckpoints(args.get('--journal'));
  const file = await open(args.get('--output'), 'wx', 0o600);
  try { await file.writeFile(JSON.stringify(report, null, 2) + '\n'); await file.sync(); }
  finally { await file.close(); }
  console.log(JSON.stringify({ state: report.recovery.state, verifiedRecords: report.recovery.verifiedRecords,
    lastBoundary: report.recovery.lastBoundary, automaticResumeAllowed: false, releaseAuthority: 'none' }));
}
main().catch(() => { console.error('RECOVERY_FAILED: no recovery or release was confirmed.'); process.exitCode = 1; });
