import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

// Historical inventory lookup only. A matching scope is never a pricing grant.
export const scopeBindingFields = Object.freeze([
  'caseId', 'sourceId', 'sourceOrigin', 'servicePath', 'environment',
  'workflowRun', 'codeCommit', 'metadataSha256', 'bundleSha256',
  'observationStartedAt', 'observationEndedAt',
]);
export const scopeBoundaryFields = Object.freeze([
  'sourceSystemVersion','businessEffectiveFrom','businessEffectiveUntil',
  'snapshotConsistency','sourceIdentityEvidence','pricingSignatureVerified',
]);
const kinds = {OBSERVATION:'OBSERVED', IMPLEMENTED_GUARD:'IMPLEMENTED',
  DOCUMENTED_RULE:'DOCUMENTED', HYPOTHESIS:'TESTED_HYPOTHESIS', CONCLUSION:'EVIDENCE_LIMIT_REACHED'};
const applicable = {OBSERVATION:'OBSERVED_FOR_CAPTURE', IMPLEMENTED_GUARD:'IMPLEMENTED_FOR_READER_PROFILE',
  DOCUMENTED_RULE:'UNPROVEN', HYPOTHESIS:'UNPROVEN', CONCLUSION:'CONCLUSION_FOR_CAPTURE'};
const fail = () => { throw new Error('SCOPE_INVENTORY_INVALID'); };
const text = s => typeof s === 'string' && s.length > 0 && s !== '*';

export function validateScopeInventory(registry) {
  if (registry?.kind !== 'sap_scope_inventory_v1' || registry.version !== '1' ||
      registry.automaticPriceDecisionPermitted !== false || registry.releaseAuthority !== 'none' ||
      registry.writePolicy !== 'forbidden' || !Array.isArray(registry.entries) || !registry.entries.length) fail();
  const keys = new Set();
  for (const entry of registry.entries) {
    const context = registry.contexts?.[entry.scopeRef];
    if (!text(entry.id) || !text(entry.version) || !Object.hasOwn(kinds,entry.kind) ||
        entry.evidenceState !== kinds[entry.kind] || entry.caseApplicability !== applicable[entry.kind] ||
        !text(entry.statement) || !text(entry.ruleDomain) || !Array.isArray(entry.evidenceReferences) ||
        !entry.evidenceReferences.length || !entry.evidenceReferences.every(text) || !Array.isArray(entry.missingEvidence) ||
        entry.automaticPriceDecisionPermitted !== false || entry.releaseAuthority !== 'none' || entry.writePolicy !== 'forbidden' ||
        !context || !scopeBindingFields.every(f=>text(context[f]))) fail();
    if (keys.has(entry.id+'@'+entry.version)) fail(); keys.add(entry.id+'@'+entry.version);
    if (!/^[a-f0-9]{64}$/.test(context.bundleSha256) || !/^[a-f0-9]{64}$/.test(context.metadataSha256) ||
        !/^[a-f0-9]{40}$/.test(context.codeCommit) || !Number.isFinite(Date.parse(context.observationStartedAt)) ||
        !Number.isFinite(Date.parse(context.observationEndedAt)) ||
        Date.parse(context.observationStartedAt)>Date.parse(context.observationEndedAt) ||
        context.snapshotConsistency !== 'unproven' || context.pricingSignatureVerified !== false ||
        context.sourceIdentityEvidence !== 'configured_endpoint_only' || context.sourceSystemVersion !== null ||
        context.businessEffectiveFrom !== null || context.businessEffectiveUntil !== null) fail();
  }
  return registry;
}

export function findScopedEntry(registry, id, version, requestedContext) {
  validateScopeInventory(registry);
  const entry = registry.entries.find(e=>e.id===id && e.version===version);
  const expected = entry && registry.contexts[entry.scopeRef];
  if (!expected || !scopeBindingFields.every(f=>text(requestedContext?.[f]) && requestedContext[f]===expected[f]) ||
      !scopeBoundaryFields.every(f=>Object.hasOwn(requestedContext,f) && requestedContext[f]===expected[f]))
    return {status:'SCOPE_NOT_MATCHED', automaticPriceDecisionPermitted:false, releaseAuthority:'none', writePolicy:'forbidden'};
  return {status:'MATCHED_CAPTURE_FOR_INVENTORY', entry:structuredClone(entry), context:structuredClone(expected),
    automaticPriceDecisionPermitted:false, releaseAuthority:'none', writePolicy:'forbidden'};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const registry=validateScopeInventory(JSON.parse(readFileSync(new URL('../docs/evidence/sap-scope-inventory-v1.json',import.meta.url),'utf8')));
  console.log(JSON.stringify({kind:registry.kind,entries:registry.entries.length,
    counts:Object.fromEntries(Object.keys(kinds).map(k=>[k,registry.entries.filter(e=>e.kind===k).length])),
    automaticPriceDecisionPermitted:false,releaseAuthority:'none',writePolicy:'forbidden'}));
}
