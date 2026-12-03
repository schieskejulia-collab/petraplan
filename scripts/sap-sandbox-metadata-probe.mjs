import { spawnSync } from 'node:child_process';
import { readFileSync, appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createSapSandboxTransport, captureSapSandboxMetadata } from './sap-sandbox-transport.mjs';

const codes = new Set(['SAP_API_KEY_MISSING_OR_INVALID', 'SAP_AUTHORIZATION_FAILED', 'SAP_HTTP_FAILED', 'SAP_TRANSPORT_FAILED', 'SAP_RESPONSE_SCOPE_INVALID', 'SAP_CONTENT_TYPE_INVALID', 'SAP_RESPONSE_BODY_MISSING', 'SAP_RESPONSE_READ_FAILED', 'SAP_BODY_LIMIT', 'SAP_RESPONSE_ENCODING_INVALID']);
try {
  const apiKey = process.env.SAP_SANDBOX_API_KEY;
  const transport = createSapSandboxTransport({ apiKey, order: '1' });
  // Exactly one network request, metadata only. No order/item/condition requests.
  const observation = await captureSapSandboxMetadata(transport);
  if (observation.body.includes(apiKey)) throw new Error('RESPONSE_REJECTED');
  const parser = spawnSync('python3', [fileURLToPath(new URL('./sap-metadata-summary.py', import.meta.url))], {
    input: observation.body, encoding: 'utf8', timeout: 10000, maxBuffer: 100000,
    // The parser receives no SAP key or other parent environment secrets.
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin', PYTHONDONTWRITEBYTECODE: '1' },
  });
  if (parser.status !== 0 || parser.error) throw new Error('METADATA_STRUCTURE_REJECTED');
  const structure = JSON.parse(parser.stdout);
  const catalogue = readFileSync(new URL('../frontend/mobile-app/src/lib/bridge-sap-catalogue-v1.ts', import.meta.url), 'utf8');
  const expectedHash = catalogue.match(/sapCatalogueEdmxSha256 = "([a-f0-9]{64})"/)?.[1];
  if (!expectedHash) throw new Error('CATALOGUE_REFERENCE_MISSING');
  const report = {
    kind: 'sap_metadata_preflight_v1', requestUrl: observation.requestUrl,
    httpStatus: observation.status, receivedAt: observation.receivedAt,
    bodySha256: observation.bodySha256, catalogueEdmxSha256: expectedHash,
    catalogueBytesMatch: observation.bodySha256 === expectedHash,
    rawBodyArchived: false, ...structure, releaseAuthority: 'none',
  };
  const output = JSON.stringify(report);
  if (output.includes(apiKey)) throw new Error('REPORT_REJECTED');
  console.log('SAP_METADATA_PREFLIGHT ' + output);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    'SAP metadata preflight completed. Raw response not published or archived. Profile approval and consistency remain unproven.\n\n```json\n' + JSON.stringify(report, null, 2) + '\n```\n');
} catch (error) {
  // Do not surface arbitrary exception messages, stack traces or response bodies.
  console.error(codes.has(error?.message) ? error.message : 'SAP_METADATA_PREFLIGHT_FAILED');
  process.exitCode = 1;
}
