import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {installInvoiceCaseFixture} from './invoice-case-fixture.mjs';
import {read,id,ids} from './atomic-review-fixture.mjs';
import {persistInvoiceCase} from '../../scripts/capture-invoice-case.mjs';
import {sha256} from '../../scripts/invoice-worker/shared-capture-protocol.mjs';
import {hybridFixture} from './invoice-hybrid-artifact-fixture.mjs';
const actor={recordId:id(927),actorId:ids.actor};
const migration='20270102090000_invoice_hybrid_pdfa_evidence.sql';
async function setup(t,apply=true){
 const db=new PGlite(); t.after(()=>db.close());
 await installInvoiceCaseFixture(db);
 for(const file of ['20261117210000_invoice_pdf_exceptions.sql','20261128040000_invoice_duplicate_read.sql','20261128050000_invoice_duplicate_decisions.sql','20261128051000_invoice_duplicate_release_guard.sql',...(apply?[migration]:[])])
   await db.exec(await read('../../supabase/migrations/'+file));
 await db.exec('set role service_role');return db;
}
async function stored(db,id){
 return (await db.query(`select encode(e.invoice_xml,'hex') xml,encode(e.original_pdf,'hex') pdf,
 encode(e.kosit_report,'hex') kosit,encode(e.pdfa_report,'hex') pdfa,e.basis_hash,s.extracted_schema,v.evidence
 from bridge_invoice_evidence e join ingestion_logs s on s.id=e.snapshot_id join validation_results v on v.id=e.validation_id
 where e.snapshot_id=$1`,[id])).rows[0];
}
test('new schema gate refuses strict capture before the migration is installed',async t=>{
 const db=await setup(t,false);
 await assert.rejects(persistInvoiceCase(db,actor,hybridFixture().artifact),{code:'42883'});
 assert.equal((await db.query('select count(*)::int n from bridge_invoice_evidence')).rows[0].n,0);
});
test('original PDF, XML, KoSIT and PDF/A bytes persist once; retry with new report timestamps reuses first evidence',async t=>{
 const db=await setup(t),f=hybridFixture(),result=await persistInvoiceCase(db,actor,f.artifact);
 assert.equal(result.status,'READY_FOR_REVIEW');assert.equal(result.reused,false);
 const row=await stored(db,result.snapshot_id);
 assert.equal(row.xml,f.artifact.invoice.toString('hex'));assert.equal(row.pdf,f.artifact.pdf.toString('hex'));
 assert.equal(row.kosit,f.artifact.report.toString('hex'));assert.equal(row.pdfa,f.pdfaRaw.toString('hex'));
 assert.equal(row.extracted_schema.strictHybrid.pdfaEvidence.reportSha256,sha256(f.pdfaRaw));
 assert.equal(row.evidence.pdfa_report_sha256,sha256(f.pdfaRaw));
 assert.equal(row.evidence.pdf_sha256,sha256(f.artifact.pdf));
 assert.equal(Object.hasOwn(row.extracted_schema.strictHybrid,'reportBase64'),false);
 const retry=await persistInvoiceCase(db,{...actor,expectedSnapshotId:result.snapshot_id},hybridFixture({stamp:'retry'}).artifact);
 assert.equal(retry.reused,true);assert.equal(retry.snapshot_id,result.snapshot_id);
 assert.deepEqual(await stored(db,result.snapshot_id),row);
 assert.equal((await db.query('select count(*)::int n from release_certificates where record_id=$1',[actor.recordId])).rows[0].n,0);
 await assert.rejects(db.query('update bridge_invoice_evidence set pdfa_report=null where snapshot_id=$1',[result.snapshot_id]));
 const downgrade=structuredClone(f.artifact);delete downgrade.result.strictHybrid;
 await assert.rejects(persistInvoiceCase(db,{...actor,expectedSnapshotId:result.snapshot_id},downgrade),/Strict hybrid snapshot cannot be replaced/);
});
test('hash tampering, missing proof, positive noncompliance and legacy exception bypass fail closed',async t=>{
 const db=await setup(t);
 for(const mutate of [
  x=>{x.result.strictHybrid.reportBase64='YWJjZA=='},
  x=>{delete x.result.strictHybrid.reportBase64},
  x=>{x.result.strictHybrid.pdfaEvidence.pdfSha256='1'.repeat(64)},
  x=>{x.result.strictHybrid.pdfaEvidence.accepted=false;x.result.strictHybrid.pdfaEvidence.code='PDFA_NOT_COMPLIANT'},
  x=>{x.result.decision={status:'BLOCKED',releaseAllowed:false,blockers:['PDF_VISUAL_AMOUNT_CONFLICT']}},
 ]){
  const f=hybridFixture();mutate(f.artifact);
  await assert.rejects(persistInvoiceCase(db,actor,f.artifact),{code:'PT409'});
 }
 assert.equal((await db.query('select count(*)::int n from bridge_invoice_evidence')).rows[0].n,0);
 const blocked=await persistInvoiceCase(db,actor,hybridFixture({blocked:true}).artifact);
 assert.equal(blocked.status,'BLOCKED');
 assert.ok((await stored(db,blocked.snapshot_id)).pdfa);
 await assert.rejects(db.query('select public.bridge_request_invoice_exception($1,$2,$3,$4,$5,$6,$7)',[actor.recordId,blocked.snapshot_id,blocked.validation_id,ids.actor,'test legacy exception','fixture evidence','test only']),{code:'PT409'});
 await db.exec('set role authenticated');
 await assert.rejects(persistInvoiceCase(db,{recordId:id(928),actorId:ids.actor},hybridFixture().artifact),{code:'42501'});
});
