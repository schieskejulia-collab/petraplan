import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {findScopedEntry,validateScopeInventory,scopeBindingFields,scopeBoundaryFields} from '../sap-scope-inventory.mjs';
const load=()=>JSON.parse(readFileSync(new URL('../../docs/evidence/sap-scope-inventory-v1.json',import.meta.url),'utf8'));
const context=r=>r.contexts['capture-47230840592'];

test('every inventoried statement resolves only as a historical capture without price or write authority',()=>{
  const r=load(); assert.equal(r.entries.length,8);
  for(const entry of r.entries){const result=findScopedEntry(r,entry.id,entry.version,context(r));
    assert.equal(result.status,'MATCHED_CAPTURE_FOR_INVENTORY');
    assert.equal(result.automaticPriceDecisionPermitted,false);assert.equal(result.releaseAuthority,'none');
    assert.equal(result.writePolicy,'forbidden');
  }
});
test('different or missing case, source, run, byte state, schema, code or time cannot reuse the capture scope',()=>{
  const r=load(),e=r.entries[0];
  for(const field of scopeBindingFields){
    for(const change of [undefined,'*','different']){
      const request={...context(r),[field]:change};
      assert.equal(findScopedEntry(r,e.id,e.version,request).status,'SCOPE_NOT_MATCHED',field);
    }
  }
  assert.equal(findScopedEntry(r,e.id,'2',context(r)).status,'SCOPE_NOT_MATCHED');
  for(const field of scopeBoundaryFields){
    const changed={...context(r),[field]:'claimed-valid'};
    assert.equal(findScopedEntry(r,e.id,e.version,changed).status,'SCOPE_NOT_MATCHED',field);
    delete changed[field];
    assert.equal(findScopedEntry(r,e.id,e.version,changed).status,'SCOPE_NOT_MATCHED',field);
  }
});
test('matching a hypothesis or documentation reference does not establish its applicability to SAP',()=>{
  const r=load();
  for(const e of r.entries.filter(e=>['HYPOTHESIS','DOCUMENTED_RULE'].includes(e.kind))){
    const found=findScopedEntry(r,e.id,e.version,context(r));
    assert.equal(found.entry.caseApplicability,'UNPROVEN');assert.equal(found.automaticPriceDecisionPermitted,false);
    found.entry.caseApplicability='tampered';assert.equal(e.caseApplicability,'UNPROVEN');
  }
  assert.equal(context(r).businessEffectiveFrom,null);assert.equal(context(r).snapshotConsistency,'unproven');
});
test('duplicates, missing bindings and attempts to promote evidence into authority reject the inventory',()=>{
  for(const mutate of [r=>r.entries.push(structuredClone(r.entries[0])),r=>delete context(r).bundleSha256,
    r=>context(r).caseId='*',r=>r.entries[2].caseApplicability='APPROVED',
    r=>r.entries[0].automaticPriceDecisionPermitted=true,r=>context(r).businessEffectiveFrom=context(r).observationStartedAt]){
    const r=load();mutate(r);assert.throws(()=>validateScopeInventory(r),/SCOPE_INVENTORY_INVALID/);
  }
});
