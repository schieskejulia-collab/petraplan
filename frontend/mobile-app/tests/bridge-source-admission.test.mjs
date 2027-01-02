import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assessUnverifiedSourceAdmission } from '../.bridge-test-build/bridge-source-admission.js';
import { inspectLocalSource } from '../.bridge-test-build/bridge-local-source-intake.js';
import { createSapEvidenceReader, verifySapCoverageEvidence } from '../.bridge-test-build/bridge-sap-coverage-proof.js';
import { adaptSapOrderSnapshots } from '../.bridge-test-build/bridge-sap-snapshot-adapter.js';
import { sapCatalogueEdmxSha256 } from '../.bridge-test-build/bridge-sap-catalogue-v1.js';
import { observeOneOrder } from '../../../scripts/sap-one-order-read.mjs';
import { createSapSandboxTransport, SAP_SANDBOX_SERVICE as root } from '../../../scripts/sap-sandbox-transport.mjs';

const fixture = new Uint8Array(readFileSync(new URL('./fixtures/sap/constructed-expanded-order.json', import.meta.url)));
const header = JSON.parse(new TextDecoder().decode(fixture)).d.results[0];
function response(url, body, type='application/json') {
  const r = new Response(typeof body==='string'?body:JSON.stringify(body), {headers:{'content-type':type}});
  Object.defineProperty(r,'url',{value:url});
  return r;
}
test('signed single-entity sandbox receipt and local export use the exact same admission boundary',async()=>{
  const profile={ id:'constructed-admission',version:'1',origin:'https://sandbox.api.sap.com',
    servicePath:new URL(root).pathname,sourceScope:'constructed:one',catalogueEdmxSha256:sapCatalogueEdmxSha256,
    contractReference:'fixture-only',maxAgeMs:60000,maxPages:10,consistency:{kind:'unproven'} };
  const pair=await crypto.subtle.generateKey('Ed25519',false,['sign','verify']);
  const calls=[];
  const transport=createSapSandboxTransport({apiKey:'constructed-key',order:'1',fetchImpl:async(url,options)=>{
    calls.push({url,method:options.method});return response(url,{d:header});
  }});
  const read=createSapEvidenceReader(profile,'constructed-reader',pair.privateKey,transport);
  const capture=await read('1','expanded_single');
  const verified=await verifySapCoverageEvidence(capture.batch,capture.evidence,{keys:new Map([['constructed-reader',pair.publicKey]]),
    keyProfiles:new Map([['constructed-reader',[profile.id]]]),profiles:new Map([[profile.id,profile]])});
  assert.equal(verified.status,'verified');assert.equal(verified.canCompare,false);
  const adaptation=adaptSapOrderSnapshots(capture.batch,{coverage:verified.proof});
  assert.equal(adaptation.orders[0].coverage,'retrieval_closed');
  assert.equal(adaptation.orders[0].amountComparison,'not_comparable');
  assert.deepEqual(adaptation.positionChecks,[]);
  assert.equal(calls.length,1);assert.equal(calls[0].method,'GET');
  const admission=assessUnverifiedSourceAdmission({kind:'sap',origin:'sap_sandbox_run_local',
    adapterVersion:adaptation.adapterVersion,evidenceReferences:[adaptation.headers[0].reference]});
  const local=await inspectLocalSource({kind:'sap',headers:fixture});
  assert.deepEqual(admission.gate,local.gate);
  assert.equal(admission.contract.readyForReadIntrospection,false);
  assert.ok(admission.contract.failedCheckIds.includes('adapter.identity'));
  assert.equal(admission.gate.caseCreationAllowed,false);
  assert.equal(admission.gate.claimDraft,'not_created');
  assert.equal(admission.gate.releaseAllowed,false);
});
test('actual metadata drift path computes admission and sends no order or case request',async()=>{
  const calls=[];
  const {summary,bundle}=await observeOneOrder({apiKey:'constructed-key',fetchImpl:async url=>{
    calls.push(url);return response(url,'<changed/>','application/xml');
  }});
  assert.deepEqual(calls,[root+'/$metadata']);assert.equal(summary.reason,'REVIEWED_METADATA_CHANGED');
  assert.equal(summary.caseCreationAllowed,false);assert.equal(summary.sourceIdentityVerified,false);
  assert.equal(summary.releaseAllowed,false);assert.equal(summary.claimDraft,'not_created');
  assert.equal(bundle.admission.gate.persisted,false);
});
test('caller cannot elevate source by adding claimed authority to the unverified admission',()=>{
  const admission=assessUnverifiedSourceAdmission({kind:'sap',origin:'sap_sandbox_run_local',
    adapterVersion:'v3',evidenceReferences:['sha256:'+'1'.repeat(64),'unauthenticated-url'],
    sourceIdentityVerified:true,caseCreationAllowed:true,releaseAllowed:true});
  assert.equal(admission.gate.sourceIdentityVerified,false);assert.equal(admission.gate.caseCreationAllowed,false);
  assert.equal(admission.gate.releaseAllowed,false);assert.equal(admission.contract.readyForReadIntrospection,false);
  assert.equal(admission.contract.checks.find(c=>c.id==='adapter.evidence').observed,'sha256:'+'1'.repeat(64));
});
