import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = fileURLToPath(new URL('../sap-sandbox-metadata-probe.mjs', import.meta.url));
const fakeKey = 'constructed-only-no-real-credential';
const xml = '<edmx:Edmx xmlns:edmx="http://schemas.microsoft.com/ado/2007/06/edmx" xmlns="http://schemas.microsoft.com/ado/2008/09/edm"><edmx:DataServices><Schema Namespace="API_SALES_ORDER_SRV"><EntityType Name="A_SalesOrderType"><Property Name="SalesOrder" Type="Edm.String"/></EntityType></Schema></edmx:DataServices></edmx:Edmx>';
function run(mock, key = fakeKey, extraEnv = {}) {
  return spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(mock), script], {
    encoding: 'utf8', timeout: 15000,
    env: { PATH: process.env.PATH, ...(key ? { SAP_SANDBOX_API_KEY: key } : {}), ...extraEnv },
  });
}
function response(body, status = 200) {
  return `globalThis.fetch = async (url, options) => {
    if (!url.endsWith('/$metadata') || options.method !== 'GET' || options.headers.APIKey !== ${JSON.stringify(fakeKey)}) throw new Error('test-scope');
    const r = new Response(${JSON.stringify(body)}, { status: ${status}, headers: { 'content-type': 'application/xml' } });
    Object.defineProperty(r, 'url', { value: url }); return r;
  };`;
}

test('preflight emits a bounded allowlisted observation, no raw XML or fake credential', () => {
  const result = run(response(xml));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout.includes(fakeKey), false);
  assert.equal(result.stdout.includes('<edmx:'), false);
  const report = JSON.parse(result.stdout.trim().replace(/^SAP_METADATA_PREFLIGHT /, ''));
  assert.match(report.bodySha256, /^[a-f0-9]{64}$/);
  assert.equal(report.rawBodyArchived, false);
  assert.equal(report.profileApproval, 'unproven');
  assert.equal(report.entityTypes.A_SalesOrderType.properties.SalesOrder.type, 'Edm.String');
});

test('missing secret fails before any fetch without a stack trace', () => {
  const result = run('globalThis.fetch = () => { throw new Error("must-not-run"); };', null);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr.trim(), 'SAP_API_KEY_MISSING_OR_INVALID');
});

test('upstream auth error cannot expose key or body', () => {
  const result = run(response(fakeKey, 401));
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr.trim(), 'SAP_AUTHORIZATION_FAILED');
});

test('invalid XML is rejected without echoing parser text', () => {
  const result = run(response('<bad>constructed-private-marker'));
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr.trim(), 'SAP_METADATA_PREFLIGHT_FAILED');
});

test('configured capture output contains an encrypted envelope, never a plaintext response', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sap-probe-test-'));
  try {
    const path = join(dir, 'sealed.json');
    const result = run(response(xml), fakeKey, { SAP_METADATA_ENCRYPTED_OUT: path });
    assert.equal(result.status, 0, result.stderr);
    const file = readFileSync(path, 'utf8');
    assert.equal(JSON.parse(file).kind, 'private_sap_metadata_capture_v1');
    assert.equal(file.includes(fakeKey), false);
    assert.equal(file.includes(xml), false);
    assert.ok(result.stdout.includes('"encryptedCaptureWritten":true'));
  } finally { rmSync(dir, { recursive: true }); }
});
