import assert from 'node:assert/strict';
import test from 'node:test';
import { buildInvoiceCaseSnapshots } from './invoiceCaseRead.js';

function stored(technical: Record<string, unknown>) {
  const hash = 'a'.repeat(64), report = 'b'.repeat(64);
  const entry = {snapshot_id:'snapshot',validation_id:'validation',created_at:'2026-11-27T12:00:00Z',
    ingestion:{source_hash:hash,extracted_schema:{contract:'en16931-invoice-v1',syntax:'CII',sourceSha256:hash,
      fields:{'BT-115':{status:'observed',values:[{original:'0',path:'/payable',currency:{value:'EUR'}}]}},
      technicalEvidence:{invoiceSha256:hash,reportSha256:report,messages:[],...technical}}}};
  const validation = {id:'validation',evidence:{source_snapshot_id:'snapshot',source_hash:hash,report_sha256:report}};
  return {entry,validation};
}

test('case projection preserves validator acceptance separately from bridge contract rejection', () => {
  const {entry,validation}=stored({accepted:false,validatorDecision:'accept',reportContract:{status:'STEP_SET_MISMATCH'}});
  const result=buildInvoiceCaseSnapshots([entry],'snapshot',[validation])[0];
  assert.equal(result.proof?.accepted,false);
  assert.equal(result.proof?.validatorDecision,'accept');
  assert.equal(result.proof?.reportContractStatus,'STEP_SET_MISMATCH');
  assert.equal(result.payable?.value,'0');
  validation.evidence.source_hash='wrong';
  assert.equal(buildInvoiceCaseSnapshots([entry],'snapshot',[validation])[0].proof,null);
});

test('historical evidence without validator decision remains unknown rather than fabricated rejection', () => {
  const {entry,validation}=stored({accepted:false});
  const result=buildInvoiceCaseSnapshots([entry],'snapshot',[validation])[0];
  assert.equal(result.proof?.validatorDecision,null);
  assert.equal(result.proof?.reportContractStatus,null);
});

test('strict hybrid proof metadata stays bound, redacted, and fails closed if validation is mismatched', () => {
  const {entry,validation}=stored({accepted:true,validatorDecision:'accept'});
  const pdf='c'.repeat(64),pdfa='d'.repeat(64),hash=entry.ingestion.source_hash;
  Object.assign(entry.ingestion.extracted_schema,{
    pdfComparison:{pdfSha256:pdf,xmlSha256:hash,status:'NEEDS_VISUAL_CONFIRMATION',candidates:[]},
    strictHybrid:{contract:'petraplan-hybrid-capture-v1',manualVisualConfirmationRequired:true,
      hybridEvidence:{status:'MATCHED',pdfSha256:pdf,xmlSha256:hash},
      pdfaEvidence:{validator:'veraPDF',version:'1.28.2',profile:'3b',pdfSha256:pdf,accepted:true,reportSha256:pdfa,
        jarSha256:'442bf0d7f53f9ce30caa7b4d350ca9b0d86084b8cafe60ed4e6d67778a597c22'},
      reportBase64:'must-not-expose'
    }
  });
  Object.assign(validation.evidence,{pdf_sha256:pdf,pdfa_report_sha256:pdfa});
  const result=buildInvoiceCaseSnapshots([entry],'snapshot',[validation])[0];
  assert.deepEqual(result.strictHybrid,{proofBound:true,pdfaAccepted:true,hybridMatched:true,reportSha256:pdfa});
  assert.ok(!JSON.stringify(result).includes('must-not-expose'));
  Object.assign(validation.evidence,{pdfa_report_sha256:'1'.repeat(64)});
  assert.deepEqual(buildInvoiceCaseSnapshots([entry],'snapshot',[validation])[0].strictHybrid,
    {proofBound:false,pdfaAccepted:false,hybridMatched:false,reportSha256:null});
});
