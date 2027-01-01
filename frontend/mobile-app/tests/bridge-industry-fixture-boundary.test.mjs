// One common access/evidence gate for the two recovered original adapters.
// This is a fixture acceptance test, not a live reader or a semantic mapper.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { adaptSapOrderSnapshots } from '../.bridge-test-build/bridge-sap-snapshot-adapter.js';
import { assessAdapterContract } from '../.bridge-test-build/bridge-adapter-contract.js';
import { observeSourceStructure } from '../.bridge-test-build/bridge-source-observation.js';
import { buildStinoDinoProofBundle } from '../../../tests/edifact/stinodino-proof-bundle.mjs';

const sap=readFileSync(new URL('./fixtures/sap/constructed-expanded-order.json',import.meta.url));
const edi="UNH+1+ORDERS:D:96A:UN'BGM+220+STINODINO-001+9'LIN+1++4000862141404:EN'QTY+21:48:PCE'LIN+2++4000862141411:EN'QTY+21:12:CT'UNT+7+1'";
const sha=bytes=>'sha256:'+createHash('sha256').update(bytes).digest('hex');
function contract(kind,name,version,reference){
  return assessAdapterContract({
    sourceAddress:reference,sourceIdentity:'unverified-fixture',sourceIdentityVerified:false,
    adapterKind:kind,adapterName:name,adapterVersion:version,accessMode:'read_only',
    metadataDiscovery:'unknown',capabilityDiscovery:'unknown',errorSemantics:'unknown',
    emptyResultSemantics:'unknown',portability:'unknown',
    selfDescription:{tablesOrCollections:'unknown',fields:'unknown',dataTypes:'unknown',nullability:'unknown',precisionAndScale:'unknown'},
    evidenceReferences:[reference]
  });
}
test('SAP and EDIFACT preserve source evidence and remain blocked at the existing adapter identity boundary',()=>{
  const header={sourceScope:'constructed-fixture',reference:sha(sap),status:'received',payload:JSON.parse(sap)};
  const original=structuredClone(header);
  const a=adaptSapOrderSnapshots({headers:header}),b=buildStinoDinoProofBundle(edi);
  assert.deepEqual(header,original);
  assert.equal(a.structurallyReadable,true);assert.equal(a.sourceIdentityVerified,false);
  assert.equal(a.canonicalRecord,null);assert.equal(a.semanticMapping,'UNRESOLVED');
  assert.equal(a.releaseAuthority,'none');assert.equal(a.writePolicy,'forbidden');
  assert.equal(b.snapshot.ref,sha(edi));assert.equal(b.snapshot.identityVerified,false);
  assert.equal(b.handoff.candidates.length,2);
  assert.equal(b.gate.claimDraft,'not_created');assert.equal(b.gate.releaseAllowed,false);
  assert.equal(b.handoff.candidates.every(x=>x.meaning==='unconfirmed'&&x.claimStatus==='candidate_only'),true);
  for(const g of [contract('sap','sap-order-snapshot',a.adapterVersion,sha(sap)),contract('other','stinodino',b.schemaVersion,b.snapshot.ref)]){
    assert.equal(g.readyForReadIntrospection,false);assert.ok(g.failedCheckIds.includes('adapter.identity'));
    assert.equal(g.releaseAuthority,'none');assert.equal(g.writePolicy,'forbidden');
  }
  for(const source of [header.payload,b.handoff.candidates]){
    const observed=observeSourceStructure(source);
    assert.equal(observed.semanticPolicy,'do_not_infer');assert.equal(observed.policy,'observe_only');
  }
});
