import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSapSandboxTransport, SAP_SANDBOX_SERVICE as root } from '../../../scripts/sap-sandbox-transport.mjs';
import { createSapEvidenceReader, verifySapCoverageEvidence } from '../.bridge-test-build/bridge-sap-coverage-proof.js';
import { sapCatalogueEdmxSha256 } from '../.bridge-test-build/bridge-sap-catalogue-v1.js';
import { adaptSapOrderSnapshots } from '../.bridge-test-build/bridge-sap-snapshot-adapter.js';

test('sandbox transport composes with the signed reader without granting snapshot consistency', async () => {
  // All responses, profile declarations, credentials and keys are constructed.
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/sap/constructed-expanded-order.json', import.meta.url)));
  const header = structuredClone(fixture.d.results[0]);
  const item = structuredClone(header.to_Item.results[0]);
  delete header.to_Item;
  const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
  const profile = {
    id: 'constructed-sandbox-profile', version: '1', origin: 'https://sandbox.api.sap.com',
    servicePath: new URL(root).pathname, sourceScope: 'constructed:sandbox-test',
    catalogueEdmxSha256: sapCatalogueEdmxSha256, contractReference: 'test-only:service-contract',
    maxAgeMs: 60000, maxPages: 10, consistency: { kind: 'unproven' },
  };
  const calls = [];
  const transport = createSapSandboxTransport({ apiKey: 'constructed-test-key', order: '1', fetchImpl: async (url, options) => {
    calls.push({ url, options });
    const body = calls.length === 1 ? { d: header } : calls.length === 2
      ? { d: { results: [item], __next: `${root}/A_SalesOrder('1')/to_Item?$skiptoken=last` } }
      : { d: { results: [] } };
    const response = new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
    Object.defineProperty(response, 'url', { value: url });
    return response;
  } });
  const reader = createSapEvidenceReader(profile, 'constructed-reader', pair.privateKey, transport);
  const capture = await reader('1', 'separate');
  const trust = {
    keys: new Map([['constructed-reader', pair.publicKey]]),
    keyProfiles: new Map([['constructed-reader', [profile.id]]]), profiles: new Map([[profile.id, profile]]),
  };
  const verified = await verifySapCoverageEvidence(capture.batch, capture.evidence, trust);
  assert.equal(verified.status, 'verified');
  assert.equal(verified.canCompare, false);
  assert.equal(calls.length, 3);
  assert.equal(calls.every(call => call.options.method === 'GET'), true);
  assert.equal(JSON.stringify(capture).includes('constructed-test-key'), false);
  const observed = adaptSapOrderSnapshots(capture.batch, { coverage: verified.proof });
  assert.equal(observed.orders[0].coverage, 'retrieval_closed');
  assert.equal(observed.orders[0].amountComparison, 'not_comparable');
  assert.equal(observed.releaseAuthority, 'none');
  assert.equal(observed.writePolicy, 'forbidden');
});
