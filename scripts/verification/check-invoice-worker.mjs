import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { inspectViaWorker } from '../invoice-worker/protocol.mjs';

const origin=new URL(process.env.PETRAPLAN_INVOICE_WORKER_URL);
if(!['localhost','127.0.0.1','[::1]'].includes(origin.hostname))
  throw new Error('Container smoke probe is limited to a local test worker');
const deadline=Date.now()+15_000;
while(true) {
  try {
    const response=await fetch(new URL('/health',origin),{signal:AbortSignal.timeout(2000)});
    assert.equal(response.ok,true);
    assert.equal((await response.json()).status,'up');
    break;
  } catch(error) {
    if(Date.now()>=deadline)throw new Error('Local invoice worker did not become ready',{cause:error});
    await pause(250);
  }
}
const warmBudget = process.env.PETRAPLAN_WORKER_PROBE_MAX_MS;
const limit = warmBudget === undefined ? null : Number(warmBudget);
if (limit !== null) assert.ok(Number.isFinite(limit) && limit > 0, 'Invalid warm probe time budget');
for(const file of ['0114-ubl.xml','positive.pdf']) {
  const bytes=await readFile(resolve(process.env.PETRAPLAN_INVOICE_FIXTURES,file));
  const started = performance.now();
  const result=await inspectViaWorker(bytes,{origin:origin.origin,token:process.env.PETRAPLAN_INVOICE_WORKER_TOKEN});
  assert.equal(result.result.technicalEvidence.validatorDecision,'accept');
  assert.equal(result.result.technicalEvidence.accepted,true);
  assert.equal(result.result.technicalEvidence.reportContract.status,'MATCHED');
  assert.equal(result.result.decision.status,'READY_FOR_REVIEW');
  assert.equal(result.result.decision.releaseAllowed,false);
  if(file.endsWith('.pdf'))assert.equal(result.result.pdfComparison.status,'NEEDS_VISUAL_CONFIRMATION');
  const elapsed = Math.round(performance.now()-started);
  console.log(`Synthetic ${file.endsWith('.pdf') ? 'PDF' : 'XML'} warm request: ${elapsed} ms`);
  if (limit !== null) assert.ok(elapsed <= limit, `Warm request exceeded ${limit} ms budget`);
}
console.log('Local container processed XML and PDF through KoSIT/OCR; no release authority.');
