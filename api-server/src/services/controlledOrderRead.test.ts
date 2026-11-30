import { before, after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer, request, type Server } from 'node:https';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createControlledOrderReader, type OrderReadSource, type OrderReadDependencies } from './controlledOrderRead.js';
import { createOrderReadHandler } from './controlledOrderReadHttp.js';
import { openPinnedHttps } from './trustedSourceReader.js';
import { syntheticOrderProfileV2 as profile } from '#bridge/profiles.mjs';
import { createOrderValidator } from '#bridge/engine.mjs';

const hash = (v: string) => createHash('sha256').update(v).digest('hex');
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const token = 'private.test.source-token';
const source: OrderReadSource = {
  id: 'demo-orders', purpose: 'test-only', profileId: profile.id,
  origin: 'https://erp.example', servicePath: '/sap/opu/odata/sap/' + profile.service + '/',
  credentialEnv: 'PETRAPLAN_ORDER_SOURCE_TOKEN_DEMO', allowedActors: ['reviewer'],
  snapshotHeader: 'x-demo-snapshot', snapshotContractReference: 'fixture-static-v1',
  maxPages: 5, maxPageBytes: 32768, maxTotalBytes: 131072, maxDurationMs: 10000,
};
let server: Server, certificate: Buffer, directory: string, port: number;
let mode = '', observed: Array<{ method: string; auth: string; url: string }> = [];
const head = (n: number) => ({ SalesOrder: String(n).padStart(10, '0'), TotalNetAmount: n === 1 ? '10.00' : '20.00', TransactionCurrency: 'EUR' });
const line = (n: number) => ({
  SalesOrder: String(n).padStart(10, '0'), SalesOrderItem: '000010',
  RequestedQuantity: '1.000', RequestedQuantityUnit: 'PC', NetPriceAmount: n === 1 ? '10.00' : '20.00',
  NetPriceQuantity: '1', NetPriceQuantityUnit: 'PC', NetAmount: n === 1 ? '10.00' : '20.00', TransactionCurrency: 'EUR',
});
function payload(url: URL) {
  const second = url.searchParams.has('$skiptoken'), items = url.pathname.endsWith(profile.items.collection);
  const result: any = { d: { __count: '2', results: [items ? line(second ? 2 : 1) : head(second ? 2 : 1)] } };
  if (!second) { const next = new URL(url); next.searchParams.set('$skiptoken', 'second'); result.d.__next = next.href; }
  if (mode === 'wrong-total' && !items && !second) result.d.results[0].TotalNetAmount = '11.00';
  if (mode === 'gap' && !second) delete result.d.__next;
  if (mode === 'changed-count' && second) result.d.__count = '3';
  if (mode === 'host-escape' && !second) result.d.__next = result.d.__next.replace('erp.example', 'unapproved.example');
  if (mode === 'path-escape' && !second) result.d.__next = result.d.__next.replace(profile.headers.collection, 'OtherCollection');
  if (mode === 'filter-escape' && !second) result.d.__next += '&$filter=secret';
  if (mode === 'loop' && second) result.d.__next = url.href;
  if (mode === 'duplicate-rows' && items && second) result.d.results[0] = line(1);
  return result;
}
before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'petraplan-controlled-read-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(directory, 'key.pem'),
    '-out', join(directory, 'cert.pem'), '-subj', '/CN=erp.example', '-addext', 'subjectAltName=DNS:erp.example', '-days', '1'], { stdio: 'ignore' });
  certificate = await readFile(join(directory, 'cert.pem'));
  server = createServer({ key: await readFile(join(directory, 'key.pem')), cert: certificate }, (req, res) => {
    const original = new URL(req.url!, source.origin);
    observed.push({ method: req.method!, auth: String(req.headers.authorization ?? ''), url: original.href });
    if (req.headers.authorization !== 'Bearer ' + token) { res.writeHead(401); res.end(); return; }
    if (mode === 'http-503') { res.writeHead(503); res.end(); return; }
    if (mode === 'redirect') { res.writeHead(302, { Location: 'https://unapproved.example/' }); res.end(); return; }
    if (mode === 'slow') { setTimeout(() => { res.writeHead(200); res.end('{}'); }, 150); return; }
    const second = original.searchParams.has('$skiptoken');
    const body = mode === 'invalid-json' ? '{' : mode === 'invalid-utf8' ? Buffer.from([0xff])
      : JSON.stringify(payload(original));
    const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body);
    const headers: Record<string, string | number> = {
      'Content-Type': mode === 'wrong-type' ? 'text/html' : 'application/json',
      'Content-Length': bytes.length + (mode === 'truncated' ? 20 : 0),
      'X-Demo-Snapshot': mode === 'snapshot-changed' && second ? 'snapshot-v2' : 'snapshot-v1',
    };
    if (mode === 'snapshot-missing') delete headers['X-Demo-Snapshot'];
    if (mode === 'compressed') headers['Content-Encoding'] = 'gzip';
    res.writeHead(200, headers); res.end(bytes);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as { port: number }).port;
});
after(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  if (directory) await rm(directory, { recursive: true, force: true });
});
beforeEach(() => { mode = ''; observed = []; });

// Policy sees the registered public origin and public DNS answer. Only this
// test-owned transport adapter routes it to the local HTTPS fixture and test CA.
const withCA = ((url: any, options: any, callback: any) => request(url, { ...options, ca: certificate }, callback)) as typeof request;
const dependencies = (trust = true, hostname = 'erp.example'): OrderReadDependencies => ({
  resolve: async () => [{ address: '93.184.216.34', family: 4 }],
  open: async (s, _address, opts) => {
    const target = new URL(s.source_url); target.hostname = hostname; target.port = String(port);
    return openPinnedHttps({ ...s, source_url: target.href }, { address: '127.0.0.1', family: 4 }, opts, trust ? withCA : request);
  },
});
function reader(options: {
  source?: OrderReadSource; authorize?: (actor: string, sourceId: string) => Promise<boolean>;
  credential?: () => string | undefined; dependencies?: OrderReadDependencies;
} = {}) {
  return createControlledOrderReader({
    profiles: [profile], sources: [options.source ?? source],
    authorize: options.authorize ?? (async () => true), credential: options.credential ?? (() => token),
  }, options.dependencies ?? dependencies());
}
const run = () => reader().run({ sourceId: source.id }, 'reviewer');

test('complete HTTPS page chain reaches the actual validator with bound page bytes and receipts', async () => {
  const result = await run();
  assert.equal(result.state, 'completed', JSON.stringify(result.failure));
  assert.equal(observed.length, 4);
  assert.ok(observed.every(r => r.method === 'GET' && r.auth === 'Bearer ' + token));
  assert.equal(result.validation?.summary?.errors, 0);
  assert.equal(result.validation?.coverage?.headers.reason, 'PAGE_BYTES_AND_CHAIN_BOUND');
  assert.equal(result.validation?.coverage?.items.state, 'complete');
  assert.equal(result.executionTrace.summary?.processedResources, 4);
  assert.equal(result.executionTrace.resources.length, 4);
  assert.equal(result.executionTraceSha256, hash(JSON.stringify(result.executionTrace)));
  assert.ok(result.network.every(n => typeof n.tlsPeerSha256 === 'string' && String(n.tlsPeerSha256).length === 64));
  assert.equal(result.consistency.guaranteeIndependentlyVerified, false);
  assert.equal(result.validation?.sourceIdentityVerified, false);
  assert.equal(result.releaseAuthority, 'none');
  assert.equal(result.writePolicy, 'forbidden');
  assert.equal(JSON.stringify(result).includes(token), false);
  assert.ok(Object.isFrozen(result.executionTrace.resources[0]));
});

test('a business error remains a finding in a completed read, not a transport success claim of correctness', async () => {
  mode = 'wrong-total';
  const result = await run();
  assert.equal(result.state, 'completed');
  assert.equal(result.validation?.summary?.errors, 1);
  assert.equal(result.validation?.findings[0].code, 'TOTAL_MISMATCH');
});

test('missing or revoked permission prevents the next network request and never returns partial source data', async () => {
  const denied = await reader({ authorize: async () => false }).run({ sourceId: source.id }, 'reviewer');
  assert.equal(denied.failure?.code, 'READ_NOT_AUTHORIZED');
  assert.equal(observed.length, 0);
  let checks = 0;
  const revoked = await reader({ authorize: async () => ++checks < 3 }).run({ sourceId: source.id }, 'reviewer');
  assert.equal(observed.length, 1);
  assert.equal(revoked.failure?.code, 'READ_NOT_AUTHORIZED');
  assert.equal(revoked.validation, null);
});

test('authorization is checked again after validation before returning source content', async () => {
  let checks = 0;
  const result = await reader({ authorize: async () => ++checks < 7 }).run({ sourceId: source.id }, 'reviewer');
  assert.equal(observed.length, 4);
  assert.equal(result.failure?.code, 'READ_NOT_AUTHORIZED');
  assert.equal(result.validation, null);
  assert.ok(result.executionTrace.stages.some(s => s.name === 'order_validation' && s.state === 'completed'));
});

test('a caller cannot supply URL, profile, actor grant, credential or arbitrary source', async () => {
  for (const request of [
    { sourceId: source.id, url: 'https://unapproved.example' }, { sourceId: source.id, authorized: true },
    { sourceId: source.id, profile: profile }, { sourceId: source.id, token },
    { sourceId: 'unknown' },
  ]) {
    const result = await reader().run(request, 'reviewer');
    assert.equal(result.state, 'blocked'); assert.equal(result.validation, null);
  }
  assert.equal(observed.length, 0);
  assert.equal((await reader().run({ sourceId: source.id }, 'other-user')).failure?.code, 'READ_NOT_AUTHORIZED');
});

test('missing credentials stop before DNS or HTTP, and wrong credentials produce recorded HTTP 401', async () => {
  const missing = await reader({ credential: () => undefined }).run({ sourceId: source.id }, 'reviewer');
  assert.equal(missing.failure?.code, 'CREDENTIAL_UNAVAILABLE');
  assert.equal(observed.length, 0);
  const invalid = await reader({ credential: () => 'wrong-token' }).run({ sourceId: source.id }, 'reviewer');
  assert.equal(invalid.network[0].status, 401);
  assert.equal(invalid.validation, null);
});

test('certificate trust and hostname validation are enforced by the real HTTPS transport', async () => {
  for (const deps of [dependencies(false), dependencies(true, 'wrong.example')]) {
    const result = await reader({ dependencies: deps }).run({ sourceId: source.id }, 'reviewer');
    assert.equal(result.state, 'blocked');
    assert.equal(result.failure?.code, 'TLS_VALIDATION_FAILED');
    assert.equal(result.validation, null);
  }
  assert.equal(observed.length, 0);
});

test('mixed public/private DNS is rejected before opening a connection', async () => {
  let opened = false;
  const deps = dependencies();
  deps.resolve = async () => [{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }];
  deps.open = async () => { opened = true; throw Error('must never open'); };
  const result = await reader({ dependencies: deps }).run({ sourceId: source.id }, 'reviewer');
  assert.equal(result.failure?.code, 'DNS_TARGET_NOT_ALLOWED');
  assert.equal(opened, false); assert.equal(observed.length, 0);
});

test('redirects, wrong media type and compression stop without being followed', async () => {
  for (const scenario of ['redirect', 'wrong-type', 'compressed', 'http-503']) {
    mode = scenario; const before = observed.length, result = await run();
    assert.equal(result.state, 'blocked', scenario); assert.equal(result.validation, null);
    assert.equal(observed.length, before + 1);
    assert.equal(result.executionTrace.dataLossProven, false);
  }
});

test('continuation cannot escape approved origin, collection or query scope', async () => {
  for (const scenario of ['host-escape', 'path-escape', 'filter-escape']) {
    mode = scenario; const before = observed.length, result = await run();
    assert.equal(result.state, 'blocked', scenario);
    assert.equal(observed.length, before + 1);
    assert.equal(result.validation, null);
  }
});

test('loops, count changes and missing pages never reach financial validation', async () => {
  for (const [scenario, expected] of [['loop', 'CONTINUATION_LOOP'], ['changed-count', 'COUNT_CHANGED'], ['gap', 'COUNT_MISMATCH']]) {
    mode = scenario; const result = await run();
    assert.equal(result.failure?.code, expected, JSON.stringify(result.failure));
    assert.equal(result.validation, null);
  }
});

test('snapshot token must be present and identical across all collections and pages', async () => {
  for (const [scenario, expected] of [['snapshot-missing', 'SNAPSHOT_TOKEN_MISSING'], ['snapshot-changed', 'SNAPSHOT_CHANGED']]) {
    mode = scenario; const result = await run();
    assert.equal(result.failure?.code, expected);
    assert.equal(result.validation, null);
  }
});

test('malformed UTF-8 or JSON is a processing failure after an accepted physical receipt', async () => {
  for (const [scenario, expected] of [['invalid-utf8', 'INVALID_UTF8'], ['invalid-json', 'INVALID_JSON']]) {
    mode = scenario; const result = await run(), attempt = result.executionTrace.resources[0].attempts[0];
    assert.equal(result.failure?.code, expected);
    assert.equal(attempt.receiveState, 'accepted');
    assert.equal(attempt.processingState, 'failed');
    assert.equal(result.validation, null);
  }
});

test('truncated responses retain their observed prefix and do not produce a validation result', async () => {
  mode = 'truncated';
  const result = await run(), attempt = result.executionTrace.resources[0].attempts[0];
  assert.equal(result.state, 'blocked');
  assert.equal(attempt.receiveState, 'failed');
  assert.ok(attempt.bytesRetained > 0);
  assert.equal(attempt.hashScope, 'retained_prefix');
  assert.equal(result.validation, null);
});

test('page, total byte and operation time limits end the run conservatively', async () => {
  const pageLimit = await reader({ source: { ...source, maxPages: 1 } }).run({ sourceId: source.id }, 'reviewer');
  assert.equal(pageLimit.failure?.code, 'PAGE_LIMIT');
  const bytesLimit = await reader({ source: { ...source, maxPageBytes: 600, maxTotalBytes: 600 } }).run({ sourceId: source.id }, 'reviewer');
  assert.equal(bytesLimit.state, 'blocked'); assert.equal(bytesLimit.validation, null);
  mode = 'slow';
  const timeout = await reader({ source: { ...source, maxDurationMs: 50 } }).run({ sourceId: source.id }, 'reviewer');
  assert.equal(timeout.state, 'blocked'); assert.equal(timeout.validation, null);
  assert.ok(timeout.executionTrace.durationMs! < 1000);
});

test('duplicate source rows are preserved and remain business findings across page assembly', async () => {
  mode = 'duplicate-rows';
  const result = await run();
  assert.equal(result.state, 'completed');
  assert.equal((result.validation?.sourceSnapshot as any).items.d.results.length, 2);
  assert.ok(result.validation?.findings.some(f => f.code === 'DUP_ITEM_KEY'));
  assert.ok(result.validation?.findings.some(f => f.code === 'NO_ITEMS'));
});

test('assembly coverage is revoked if page bytes, request binding, chain or aggregate rows are changed', async () => {
  const report = await run(), snap = report.validation!.sourceSnapshot as any;
  const request = { profileId: profile.id, service: profile.service, headersJson: JSON.stringify(snap.headers),
    itemsJson: JSON.stringify(snap.items), retrievalJson: JSON.stringify(snap.retrieval) };
  const v = createOrderValidator([profile]);
  for (const change of [
    (s: any) => { s.requests[0].bodySha256 = '0'.repeat(64); },
    (s: any) => { s.assemblies.headers.reverse(); },
    (s: any) => { s.assemblies.headers[0].payloadJson = '{}'; },
    (s: any) => { s.requests[0].url += '&$skip=1'; },
  ]) {
    const scope = copy(snap.retrieval); change(scope);
    const result = v.evaluate({ ...request, retrievalJson: JSON.stringify(scope) });
    assert.equal(result.coverage?.headers.state, 'unknown');
  }
  const modified = copy(snap.items); modified.d.results[0].NetAmount = '99.00';
  assert.equal(v.evaluate({ ...request, itemsJson: JSON.stringify(modified) }).coverage?.items.state, 'unknown');
});

test('invalid or authority-bearing source definitions and later registry mutations cannot alter a run', async () => {
  for (const mutation of [
    (s: any) => { s.origin = 'http://erp.example'; }, (s: any) => { s.origin = 'https://127.0.0.1'; },
    (s: any) => { s.servicePath = '/wrong/'; }, (s: any) => { s.purpose = 'production'; },
    (s: any) => { s.maxPages = 1000; }, (s: any) => { s.allowedActors = []; }, (s: any) => { s.releaseAllowed = true; },
  ]) { const value = copy(source); mutation(value); assert.throws(() => reader({ source: value })); }
  const value = copy(source), r = reader({ source: value }); value.origin = 'https://unapproved.example';
  assert.equal((await r.run({ sourceId: source.id }, 'reviewer')).state, 'completed');
});

const response = () => ({
  statusCode: 0, headers: {} as Record<string, string>, body: null as any,
  setHeader(k: string, v: string) { this.headers[k] = v; },
  status(code: number) { this.statusCode = code; return this; },
  json(body: unknown) { this.body = body; return this; },
});
const environment = () => ({
  PETRAPLAN_ORDER_READ_TESTS: '1', PETRAPLAN_ORDER_TEST_SOURCES: JSON.stringify([source]),
  PETRAPLAN_ORDER_SOURCE_TOKEN_DEMO: token,
});

test('HTTP entry is disabled by default and rejects extra payload fields before network access', async () => {
  const auth = async () => ({ user: { id: 'reviewer' }, role: { active: true, can_review: true } });
  const disabled = createOrderReadHandler(auth, () => ({})), a = response();
  await disabled({ method: 'POST', body: { sourceId: source.id } }, a);
  assert.equal(a.statusCode, 404);
  const h = createOrderReadHandler(auth, environment), b = response();
  await h({ method: 'POST', body: { sourceId: source.id, url: 'https://elsewhere.example' } }, b);
  assert.equal(b.statusCode, 400);
  assert.equal(b.headers['Cache-Control'], 'no-store');
  assert.equal(observed.length, 0);
});

test('HTTP entry requires an authenticated reviewer and an explicit source grant', async () => {
  for (const [actor, canReview, expected] of [['reviewer', false, 403], ['other-user', true, 403]] as const) {
    const h = createOrderReadHandler(async () => ({ user: { id: actor }, role: { active: true, can_review: canReview } }),
      environment, opts => createControlledOrderReader(opts, dependencies()));
    const res = response(); await h({ method: 'POST', body: { sourceId: source.id } }, res);
    assert.equal(res.statusCode, expected);
  }
  const denied = createOrderReadHandler(async (_req, res) => { res.status(401).json({ error: 'Authentication required' }); return null; }, environment);
  const res = response(); await denied({ method: 'POST', body: { sourceId: source.id } }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(observed.length, 0);
});

test('HTTP entry uses server credentials and returns the complete controlled read report', async () => {
  let checks = 0;
  const h = createOrderReadHandler(async () => { checks++; return { user: { id: 'reviewer' }, role: { active: true, can_review: true } }; },
    environment, opts => createControlledOrderReader(opts, dependencies()));
  const res = response(); await h({ method: 'POST', body: { sourceId: source.id }, headers: { authorization: 'Bearer incoming-user-token' } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.reportType, 'controlled-order-read-v1');
  assert.equal(res.body.state, 'completed');
  assert.ok(checks >= 7);
  assert.equal(JSON.stringify(res.body).includes(token), false);
  assert.ok(observed.every(r => r.auth === 'Bearer ' + token && !r.auth.includes('incoming-user-token')));
});

test('HTTP entry withholds even the partial trace when permission is revoked during the run', async () => {
  let checks = 0;
  const h = createOrderReadHandler(async () => {
    checks++;
    return { user: { id: 'reviewer' }, role: { active: true, can_review: checks < 4 } };
  }, environment, opts => createControlledOrderReader(opts, dependencies()));
  const res = response(); await h({ method: 'POST', body: { sourceId: source.id } }, res);
  assert.equal(observed.length, 1);
  assert.equal(res.statusCode, 403);
  assert.deepEqual(Object.keys(res.body), ['error']);
  assert.equal(JSON.stringify(res.body).includes('executionTrace'), false);
});
