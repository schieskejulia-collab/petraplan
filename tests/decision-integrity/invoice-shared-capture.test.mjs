import test from 'node:test';
import assert from 'node:assert/strict';
import { captureSign, checkCaptureRequest, captureRequestProof, makeCaptureArtifact,
  validateCaptureArtifact, inspectSharedCapture, sharedCaptureConfig, sha256 } from '../../scripts/invoice-worker/shared-capture-protocol.mjs';
import { inspectConfiguredInvoice, InvoiceWorkerUnavailable } from '../../scripts/invoice-worker/protocol.mjs';
const bytes=Buffer.from('<Invoice/>'), report=Buffer.from('<SyntheticKoSIT/>'), hash=sha256(bytes), H='a'.repeat(64), key='b'.repeat(64), image='sha256:'+H;
const env={PETRAPLAN_SHARED_CAPTURE_ENABLED:'1',PETRAPLAN_SHARED_CAPTURE_KEY:key,PETRAPLAN_SHARED_CAPTURE_URL:'https://worker.example.invalid/v1/capture',PETRAPLAN_SHARED_CAPTURE_IMAGE_ID:image};
const isolation=Object.fromEntries(['nonRoot','noCapabilities','noNewPrivileges','seccomp','noExternalInterfaces','readOnlyRoot','ramWorkspace','noSwap','boundedMemory','boundedPids','boundedCPU'].map(k=>[k,true]));
const projection={contract:'en16931-invoice-v1',syntax:'UBL',sourceSha256:hash,fields:{},lines:[]};
function runner(blocked=false){
  const technicalEvidence={invoiceSha256:hash,reportSha256:sha256(report),validatorJarSha256:H,scenariosSha256:H,ruleResourcesSha256:H,accepted:true,validatorDecision:'accept',reportContract:{status:'MATCHED'}};
  const decision={status:blocked?'BLOCKED':'READY_FOR_REVIEW',releaseAllowed:false,blockers:blocked?['PP-SYNTHETIC-FINDING']:[]};
  const raw=Buffer.from(JSON.stringify({inputSha256:hash,resourceVerification:true,pdfEvidence:null,projection,technicalEvidence,decision,references:[]}));
  return {inputSha256:hash,reportSha256:sha256(raw),kositReportSha256:sha256(report),resourceVerification:true,technicalAccepted:true,releaseAllowed:false,requiresApproval:true,status:decision.status,evidence:{reportBytes:raw,kositBytes:report,exitCode:blocked?1:0}};
}
test('exact original and original KoSIT proof become the existing RPC shape; never released',()=>{
  for(const block of [false,true]){
    const a=makeCaptureArtifact(bytes,runner(block));const r=validateCaptureArtifact(bytes,a);
    assert.deepEqual(r.invoice,bytes);assert.deepEqual(r.report,report);assert.equal(r.pdf,null);
    assert.equal(r.result.decision.releaseAllowed,false);
    assert.equal(r.result.decision.status,block?'BLOCKED':'READY_FOR_REVIEW');
  }
  for(const patch of [{resourceVerification:false},{reportSha256:H},{kositReportSha256:H},{releaseAllowed:true},{inputSha256:H},{evidence:undefined}])
    assert.throws(()=>makeCaptureArtifact(bytes,{...runner(),...patch}),/SHARED_CAPTURE_INVALID/);
  const a=makeCaptureArtifact(bytes,runner()); assert.throws(()=>validateCaptureArtifact(Buffer.from('<Other/>'),a));
  assert.throws(()=>validateCaptureArtifact(bytes,{...a,report:Buffer.from('other').toString('base64')}));
  assert.throws(()=>validateCaptureArtifact(bytes,{...a,result:{...a.result,decision:{status:'RELEASED',releaseAllowed:true,blockers:[]}}}));
  assert.throws(()=>makeCaptureArtifact(Buffer.from('%PDF-1.7'),runner()));
});
test('independent signing domain validates original hash, freshness and exact capture headers',()=>{
  const now=Date.now(),p=captureRequestProof(key,bytes,now);
  const headers=new Headers({'x-petraplan-timestamp':p.ts,'x-petraplan-nonce':p.nonce,'x-petraplan-input-sha256':p.hash,'x-petraplan-signature':p.signature});
  assert.equal(checkCaptureRequest(headers,key,now).hash,hash);
  assert.throws(()=>checkCaptureRequest(headers,key,now+31000));
  assert.throws(()=>checkCaptureRequest(headers,H,now));
  assert.throws(()=>checkCaptureRequest(new Headers({'x-mila-timestamp':p.ts,'x-mila-nonce':p.nonce,'x-mila-input-sha256':p.hash,'x-mila-signature':p.signature}),key,now));
});
function signedFetch(patch={},tamper=false){
  return async (_url,opts)=>{
    const p=checkCaptureRequest(new Headers(opts.headers),key);
    const raw=Buffer.from(JSON.stringify({success:true,releaseAllowed:false,image,isolation,artifact:makeCaptureArtifact(bytes,runner()),...patch}));
    return new Response(tamper?Buffer.concat([raw,Buffer.from(' ')]):raw,{status:200,headers:{'content-type':'application/json','x-petraplan-response-signature':captureSign(key,'response',p.ts,p.nonce,p.hash,sha256(raw))}});
  };
}
test('client pins signed response, isolation, image, report and source; no local fallback',async()=>{
  const r=await inspectConfiguredInvoice(bytes,env,signedFetch());assert.equal(r.result.sourceSha256,hash);
  for(const patch of [{image:'sha256:'+key},{isolation:{}},{releaseAllowed:true},{artifact:{}}])
    await assert.rejects(inspectConfiguredInvoice(bytes,env,signedFetch(patch)),InvoiceWorkerUnavailable);
  await assert.rejects(inspectConfiguredInvoice(bytes,env,signedFetch({},true)),InvoiceWorkerUnavailable);
  for(const patch of [{PETRAPLAN_SHARED_CAPTURE_ENABLED:'0'},{PETRAPLAN_SHARED_CAPTURE_KEY:undefined},{PETRAPLAN_SHARED_CAPTURE_URL:'http://worker.example.invalid/v1/capture'},{PETRAPLAN_SHARED_CAPTURE_IMAGE_ID:'latest'}]){
    assert.equal(sharedCaptureConfig({...env,...patch}),null);
    await assert.rejects(inspectConfiguredInvoice(bytes,{...env,PETRAPLAN_INVOICE_WORKER_URL:'http://127.0.0.1:8080',PETRAPLAN_INVOICE_WORKER_TOKEN:'old',...patch},()=>assert.fail('fallback')),InvoiceWorkerUnavailable);
  }
  await assert.rejects(inspectConfiguredInvoice(Buffer.from('%PDF-1.7'),env,()=>assert.fail('PDF must not reach capture')),/PDF-Fallaufnahme/);
});
