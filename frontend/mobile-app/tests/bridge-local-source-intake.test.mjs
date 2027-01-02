import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inspectLocalSource, checkLocalSourceSize, localSourceLimits } from '../.bridge-test-build/bridge-local-source-intake.js';
import { buildExplicitClaimDraft } from '../.bridge-test-build/claimFromCandidate.js';

const file = name => new Uint8Array(readFileSync(new URL('./fixtures/sap/'+name, import.meta.url)));
const edi = new Uint8Array(readFileSync(new URL('../../../tests/edifact/fixtures/orders-d96a-synthetic.edi', import.meta.url)));
const encode = value => new TextEncoder().encode(typeof value==='string'?value:JSON.stringify(value));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const expanded = () => file('constructed-expanded-order.json');
function noAuthority(r) {
  assert.equal(r.gate.sourceIdentityVerified,false);
  assert.equal(r.gate.caseCreationAllowed,false);
  assert.equal(r.gate.canonicalRecord,null);
  assert.equal(r.gate.candidateConfirmation,'not_confirmed');
  assert.equal(r.gate.claimDraft,'not_created');
  assert.equal(r.gate.decisionSnapshot,'not_created');
  assert.equal(r.gate.releaseAllowed,false);
  assert.equal(r.gate.persisted,false);
  assert.equal(r.gate.writePolicy,'forbidden');
  assert.equal(r.contract.readyForReadIntrospection,false);
  assert.ok(r.contract.failedCheckIds.includes('adapter.identity'));
  assert.equal(r.structure.semanticPolicy,'do_not_infer');
  assert.ok(r.observations.every(x=>x.state==='candidate_only'));
}
test('real expanded SAP adapter path binds selected bytes and nested original field locators',async()=>{
  const bytes=expanded(),before=bytes.slice(),r=await inspectLocalSource({kind:'sap',headers:bytes});
  assert.equal(r.adapterVersion,'sap-order-snapshot-v3');
  assert.equal(r.parseState,'OBSERVATIONS_ONLY');
  assert.equal(r.files[0].sha256,sha(before)); assert.equal(r.files[0].bytes,before.length);
  assert.deepEqual(bytes,before);
  const net=r.observations.find(x=>x.field==='NetAmount');
  assert.equal(net.rawValue,'12.50');
  assert.equal(net.locator,'sha256:'+sha(before)+'#/d/results/0/to_Item/results/0/NetAmount');
  noAuthority(r);
});
test('separate SAP receipts bind distinct exact hashes; no assumed completeness',async()=>{
  const source=JSON.parse(new TextDecoder().decode(expanded()));
  const items=encode({d:source.d.results[0].to_Item});delete source.d.results[0].to_Item;
  const headers=encode(source);
  const r=await inspectLocalSource({kind:'sap',headers,items});
  assert.equal(r.files[0].sha256,sha(headers));assert.equal(r.files[1].sha256,sha(items));
  assert.equal(r.observations.find(x=>x.field==='NetAmount').locator,'sha256:'+sha(items)+'#/d/results/0/NetAmount');
  noAuthority(r);
});
test('mixed item collections are blocked by original SAP adapter instead of choosing one',async()=>{
  const source=JSON.parse(new TextDecoder().decode(expanded()));
  const r=await inspectLocalSource({kind:'sap',headers:expanded(),items:encode({d:source.d.results[0].to_Item})});
  assert.equal(r.parseState,'BLOCKED');
  assert.ok(r.findings.some(x=>x.code==='MIXED_ITEM_SOURCES')); noAuthority(r);
});
test('arbitrary JSON or declared authentication does not become an authorized source',async()=>{
  const r=await inspectLocalSource({kind:'sap',headers:encode({sourceIdentityVerified:true,coverage:{complete:true},releaseAllowed:true}),
    sourceIdentityVerified:true,coverage:{complete:true},releaseAllowed:true});
  assert.equal(r.parseState,'BLOCKED');noAuthority(r);
});
test('existing StinoDino parser preserves segment addresses and raw quantity text',async()=>{
  const r=await inspectLocalSource({kind:'edifact',message:edi});
  assert.equal(r.parseState,'OBSERVATIONS_ONLY');
  assert.equal(r.files[0].sha256,sha(edi));
  assert.equal(r.observationCount,2);
  assert.deepEqual(r.observations[0].rawValue,{rawValue:'48',rawUnit:null});
  assert.match(r.observations[0].locator,new RegExp('^sha256:'+sha(edi)+'#segment-'));
  noAuthority(r);
});
test('invalid EDIFACT segment count and unsupported UNA remain blocked',async()=>{
  const bad=new TextDecoder().decode(edi).replace("UNT+7+1","UNT+8+1");
  const r=await inspectLocalSource({kind:'edifact',message:encode(bad)});
  assert.equal(r.parseState,'BLOCKED');assert.ok(r.findings.some(x=>x.code==='UNT_MISMATCH'));noAuthority(r);
  const una=await inspectLocalSource({kind:'edifact',message:encode("UNA:+.? '")});
  assert.equal(una.parseState,'BLOCKED');assert.ok(una.findings.some(x=>x.code==='UNSUPPORTED_UNA'));noAuthority(una);
});
test('local inspection refuses malformed UTF8, huge file, unreadable JSON and oversized depth',async()=>{
  assert.throws(()=>checkLocalSourceSize('sap',localSourceLimits.sap+1));
  assert.throws(()=>checkLocalSourceSize('edifact',0));
  await assert.rejects(inspectLocalSource({kind:'edifact',message:new Uint8Array([0xff])}),/gültiges UTF-8/);
  await assert.rejects(inspectLocalSource({kind:'sap',headers:encode('{')}),/kein lesbares JSON/);
  await assert.rejects(inspectLocalSource({kind:'sap',headers:encode('['.repeat(34)+'0'+']'.repeat(34))}),/Prüfgrenze/);
  await assert.rejects(inspectLocalSource({kind:'sap',headers:encode('{"n":9007199254740993}')}),/JSON-Zahlenwert/);
});
test('same data changed at byte level creates distinct receipts, never a case id',async()=>{
  const before=expanded(),after=encode(new TextDecoder().decode(before)+'\n');
  const a=await inspectLocalSource({kind:'sap',headers:before}),b=await inspectLocalSource({kind:'sap',headers:after});
  assert.notEqual(a.files[0].sha256,b.files[0].sha256); assert.equal(a.observationCount,b.observationCount);
  noAuthority(a);noAuthority(b);
});
test('both actual intake observation states fail the real claim builder',async()=>{
  for(const r of [await inspectLocalSource({kind:'sap',headers:expanded()}),await inspectLocalSource({kind:'edifact',message:edi})]){
    const o=r.observations[0];
    // Isolated negative test only; never promote local locators to real UUIDs.
    assert.throws(()=>buildExplicitClaimDraft({candidate:{state:o.state},sourceAddress:{address:o.locator},
      allowedSubjectAddresses:[],subjectAddress:o.locator,statement:'Unconfirmed source observation',claimType:'SEMANTIC',
      createdBy:'isolated-test'}),/Only confirmed candidates/);
    noAuthority(r);
  }
});
