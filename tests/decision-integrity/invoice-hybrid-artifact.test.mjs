import test from 'node:test';
import assert from 'node:assert/strict';
import { captureSign, checkCaptureRequest, inspectSharedCapture, makeCaptureArtifact, validateCaptureArtifact, sha256, sharedCaptureConfig } from '../../scripts/invoice-worker/shared-capture-protocol.mjs';
import { inspectConfiguredInvoice, InvoiceWorkerUnavailable } from '../../scripts/invoice-worker/protocol.mjs';
import {pdf,xml,hybridFixture} from './invoice-hybrid-artifact-fixture.mjs';

test('strict PDF carries the exact embedded XML, original KoSIT and original PDF/A bytes, without release',()=>{
 for(const blocked of [false,true]){
   const f=hybridFixture({blocked});
   const received=validateCaptureArtifact(pdf,f.wire);
   assert.deepEqual(received.invoice,xml);assert.deepEqual(received.pdf,pdf);
   assert.deepEqual(received.report,f.artifact.report);
   assert.deepEqual(Buffer.from(received.result.strictHybrid.reportBase64,'base64'),f.pdfaRaw);
   assert.equal(received.result.strictHybrid.manualVisualConfirmationRequired,true);
   assert.equal(received.result.decision.status,blocked?'BLOCKED':'READY_FOR_REVIEW');
   assert.equal(received.result.decision.releaseAllowed,false);
 }
});
test('tampered or absent embedded XML or validator report, downgrade and fake hybrid acceptance stop',()=>{
 const f=hybridFixture();
 for(const patch of [{invoice:null},{invoice:Buffer.from('<Other/>').toString('base64')},{report:Buffer.from('<Tampered/>').toString('base64')}]){
   assert.throws(()=>validateCaptureArtifact(pdf,{...f.wire,...patch}));
 }
 for(const change of [
   r=>{delete r.strictHybrid},r=>{delete r.strictHybrid.reportBase64},
   r=>{r.strictHybrid.reportBase64=Buffer.from('other').toString('base64')},
   r=>{r.strictHybrid.pdfaEvidence.accepted=false;r.strictHybrid.pdfaEvidence.code='PDFA_NOT_COMPLIANT'},
   r=>{r.strictHybrid.hybridEvidence.status='BLOCKED';r.strictHybrid.hybridEvidence.codes=['bad']},
   r=>{r.strictHybrid.hybridEvidence.attachmentName='other.xml'},
   r=>{r.strictHybrid.pdfaEvidence.pdfSha256='0'.repeat(64)},
   r=>{r.decision={status:'BLOCKED',releaseAllowed:false,blockers:['PDF_VISUAL_AMOUNT_CONFLICT']}},
   r=>{r.decision.releaseAllowed=true},
 ]){
   const copy=structuredClone(f.wire);change(copy.result);assert.throws(()=>validateCaptureArtifact(pdf,copy));
 }
 assert.throws(()=>validateCaptureArtifact(Buffer.from('%PDF-1.7 altered'),f.wire));
 assert.throws(()=>makeCaptureArtifact(pdf,{...f.runner,evidence:{...f.runner.evidence,invoiceBytes:null}}));
 assert.throws(()=>makeCaptureArtifact(pdf,{...f.runner,pdfaReportSha256:null}));
});
test('independent host/client opt-in and signed exact image prevent downgrade or unintended PDF capture',async()=>{
 const key='a'.repeat(64),image='sha256:'+'1'.repeat(64);
 const base={PETRAPLAN_SHARED_CAPTURE_ENABLED:'1',PETRAPLAN_SHARED_CAPTURE_KEY:key,PETRAPLAN_SHARED_CAPTURE_URL:'https://worker.example.invalid/v1/capture',PETRAPLAN_SHARED_CAPTURE_IMAGE_ID:image};
 const env={...base,PETRAPLAN_SHARED_CAPTURE_PDF_ENABLED:'1'};
 const isolation=Object.fromEntries(['nonRoot','noCapabilities','noNewPrivileges','seccomp','noExternalInterfaces','readOnlyRoot','ramWorkspace','noSwap','boundedMemory','boundedPids','boundedCPU'].map(k=>[k,true]));
 const f=hybridFixture();
 const fetcher=async(_url,opts)=>{
   const p=checkCaptureRequest(new Headers(opts.headers),key);
   const payload=Buffer.from(JSON.stringify({success:true,releaseAllowed:false,image,isolation,artifact:f.wire}));
   return new Response(payload,{status:200,headers:{'content-type':'application/json','x-petraplan-response-signature':captureSign(key,'response',p.ts,p.nonce,p.hash,sha256(payload))}});
 };
 assert.equal(sharedCaptureConfig(base).allowPdf,false);
 await assert.rejects(inspectConfiguredInvoice(pdf,base,()=>assert.fail('disabled PDF must not leave backend')),/PDF-Fallaufnahme/);
 assert.equal(sharedCaptureConfig({...base,PETRAPLAN_SHARED_CAPTURE_PDF_ENABLED:'typo'}),null);
 assert.deepEqual((await inspectConfiguredInvoice(pdf,env,fetcher)).invoice,xml);
 await assert.rejects(inspectConfiguredInvoice(pdf,env,async()=>new Response('old worker',{status:415})),InvoiceWorkerUnavailable);
});
