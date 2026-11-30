import { before, after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createServer, request, type Server } from 'node:https';
import { mkdtemp, readFile, rm, readdir, chmod, symlink, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, fork } from 'node:child_process';
import { once } from 'node:events';
import { createControlledOrderReader, type OrderReadSource, type OrderReadDependencies } from './controlledOrderRead.js';
import { createOrderReadHandler, createOrderRecoveryHandler } from './controlledOrderReadHttp.js';
import { createOrderCheckpointStore, type OrderCheckpointStore } from './orderCheckpointStore.js';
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
  checkpointStore?: OrderCheckpointStore;
} = {}) {
  return createControlledOrderReader({
    profiles: [profile], sources: [options.source ?? source],
    authorize: options.authorize ?? (async () => true), credential: options.credential ?? (() => token),
    checkpointStore: options.checkpointStore,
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

test('actual HTTPS pages produce scoped checkpoints that a fresh reader can recover without rule results', async () => {
  const root = await mkdtemp(join(directory, 'checkpoints-')), store = createOrderCheckpointStore(root);
  const report = await reader({ checkpointStore: store }).run({ sourceId: source.id }, 'reviewer');
  assert.equal(report.state, 'completed', JSON.stringify(report.failure)); assert.equal(report.checkpoints.state, 'closed');
  const fresh = reader({ checkpointStore: createOrderCheckpointStore(root) });
  const listing = await fresh.listCheckpoints({ sourceId: source.id }, 'reviewer');
  assert.deepEqual(listing.operations, [report.executionTrace.operationId]); assert.equal(listing.truncated, false);
  const recovered = await fresh.recover({ sourceId: source.id, operationId: listing.operations[0] }, 'reviewer');
  assert.equal(recovered.recovery.state, 'closed_record_observed'); assert.equal(recovered.validation, null);
  assert.equal(recovered.executionTrace.summary?.processedResources, 4); assert.equal(recovered.recovery.automaticResumeAllowed, false);
  const encoded = JSON.stringify(recovered);
  for (const secret of [token, source.origin, 'snapshot-v1', 'TotalNetAmount', root]) assert.equal(encoded.includes(secret), false);
  assert.equal(observed.length, 4); // Listing/recovery never performs another source GET.
});

test('checkpoint scopes separate two granted actors, two sources and changed source/profile contracts', async () => {
  const root = await mkdtemp(join(directory, 'isolated-')), store = createOrderCheckpointStore(root);
  const shared = { ...source, allowedActors: ['reviewer', 'other-user'] }, other = { ...shared, id: 'other-orders' };
  const configured = (p = profile, first = shared) => createControlledOrderReader({ profiles: [p], sources: [first, other],
    authorize: async () => true, credential: () => token, checkpointStore: store }, dependencies());
  const r = configured(), result = await r.run({ sourceId: source.id }, 'reviewer');
  const operationId = result.executionTrace.operationId;
  assert.deepEqual((await r.listCheckpoints({ sourceId: source.id }, 'other-user')).operations, []);
  await assert.rejects(r.recover({ sourceId: source.id, operationId }, 'other-user'));
  assert.deepEqual((await r.listCheckpoints({ sourceId: other.id }, 'reviewer')).operations, []);
  await assert.rejects(r.recover({ sourceId: other.id, operationId }, 'reviewer'));
  await assert.rejects(configured(profile, { ...shared, snapshotContractReference: 'changed-contract' }).recover({ sourceId: source.id, operationId }, 'reviewer'));
  await assert.rejects(configured({ ...profile, version: '2.0.1' }).recover({ sourceId: source.id, operationId }, 'reviewer'));
  assert.equal(observed.length, 4);
});
test('checkpoint listings stop at a bounded number of directory entries and report truncation', async () => {
  const root = await mkdtemp(join(directory, 'listing-limit-')), r = reader({ checkpointStore: createOrderCheckpointStore(root) });
  await r.run({ sourceId: source.id }, 'reviewer'); const [scope] = await readdir(root);
  for (let i = 0; i < 101; i++) await writeFile(join(root, scope, randomUUID() + '.ndjson'), '', { flag: 'wx', mode: 0o600 });
  const list = await r.listCheckpoints({ sourceId: source.id }, 'reviewer');
  assert.equal(list.truncated, true); assert.equal(list.operations.length, 100);
  assert.equal(JSON.stringify(list).includes(root), false);
});

test('artifact access checks a live role and the source grant before any storage operation', async () => {
  let accesses = 0;
  const forbidden: OrderCheckpointStore = {
    create: async () => { accesses++; throw Error('must not be used'); },
    recover: async () => { accesses++; throw Error('must not be used'); },
    list: async () => { accesses++; throw Error('must not be used'); },
  };
  for (const options of [{ authorize: async () => false }, {}]) {
    const r = reader({ ...options, checkpointStore: forbidden });
    const actor = options.authorize ? 'reviewer' : 'ungranted';
    await assert.rejects(r.listCheckpoints({ sourceId: source.id }, actor), /READ_NOT_AUTHORIZED/);
    await assert.rejects(r.recover({ sourceId: source.id, operationId: '12345678-1234-4234-8234-123456789abc' }, actor), /READ_NOT_AUTHORIZED/);
  }
  assert.equal(accesses, 0); assert.equal(observed.length, 0);
});

test('revocation while reading either an artifact or its listing prevents delivery', async () => {
  const root = await mkdtemp(join(directory, 'revoke-')), store = createOrderCheckpointStore(root);
  const run = await reader({ checkpointStore: store }).run({ sourceId: source.id }, 'reviewer');
  let allowed = true;
  const changing: OrderCheckpointStore = { ...store,
    list: async scope => { const list = await store.list(scope); allowed = false; return list; },
    recover: async (scope, id) => { const report = await store.recover(scope, id); allowed = false; return report; },
  };
  const r = reader({ checkpointStore: changing, authorize: async () => allowed });
  await assert.rejects(r.listCheckpoints({ sourceId: source.id }, 'reviewer'), /READ_NOT_AUTHORIZED/);
  allowed = true;
  await assert.rejects(r.recover({ sourceId: source.id, operationId: run.executionTrace.operationId }, 'reviewer'), /READ_NOT_AUTHORIZED/);
});

test('invalid paths, extra grants or malformed operation IDs never become storage paths', async () => {
  const root = await mkdtemp(join(directory, 'paths-')), r = reader({ checkpointStore: createOrderCheckpointStore(root) });
  for (const request of [{ sourceId: source.id, operationId: '../../outside' }, { sourceId: source.id, operationId: 'x', actor: 'reviewer' },
    { sourceId: source.id, operationId: '12345678-1234-4234-8234-123456789abc', path: '/tmp/arbitrary' }])
    await assert.rejects(r.recover(request, 'reviewer'), /INVALID_RECOVERY_REQUEST/);
  assert.deepEqual(await readdir(root), []); assert.equal(observed.length, 0);
});

test('configured storage failures block the first HTTPS request instead of silently falling back to memory', async () => {
  const root = await mkdtemp(join(directory, 'bad-root-')); await chmod(root, 0o755);
  const result = await reader({ checkpointStore: createOrderCheckpointStore(root) }).run({ sourceId: source.id }, 'reviewer');
  assert.equal(result.failure?.code, 'CHECKPOINT_STORAGE_UNAVAILABLE'); assert.equal(result.checkpoints.state, 'failed');
  assert.equal(result.validation, null); assert.equal(observed.length, 0);
  await chmod(root, 0o700);
  const link = join(directory, 'root-link'); await symlink(root, link);
  const linked = await reader({ checkpointStore: createOrderCheckpointStore(link) }).run({ sourceId: source.id }, 'reviewer');
  assert.equal(linked.state, 'blocked'); assert.equal(observed.length, 0);
});
test('delayed checkpoint creation cannot start a late HTTPS request or turn a transfer deadline into a false role denial', async () => {
  const root = await mkdtemp(join(directory, 'storage-deadline-')), real = createOrderCheckpointStore(root);
  const slow: OrderCheckpointStore = { ...real, create: async (scope, trace) => {
    const writer = await real.create(scope, trace); await new Promise(resolve => setTimeout(resolve, 40)); return writer;
  } };
  const result = await reader({ source: { ...source, maxDurationMs: 10 }, checkpointStore: slow }).run({ sourceId: source.id }, 'reviewer');
  assert.equal(result.failure?.code, 'OPERATION_TIMEOUT'); assert.equal(result.validation, null); assert.equal(observed.length, 0);
});

test('scope-directory symlinks cannot redirect listing or recovery into another directory', async () => {
  const root = await mkdtemp(join(directory, 'scope-links-')), store = createOrderCheckpointStore(root);
  const r = reader({ checkpointStore: store }), report = await r.run({ sourceId: source.id }, 'reviewer');
  const [scope] = await readdir(root); await rename(join(root, scope), join(root, scope + '.saved'));
  await symlink(join(root, scope + '.saved'), join(root, scope));
  await assert.rejects(r.listCheckpoints({ sourceId: source.id }, 'reviewer'));
  await assert.rejects(r.recover({ sourceId: source.id, operationId: report.executionTrace.operationId }, 'reviewer'));
});

test('checkpoint failure after receiving bytes blocks validation and keeps the failure distinct', async () => {
  const root = await mkdtemp(join(directory, 'write-error-')), real = createOrderCheckpointStore(root);
  const failing: OrderCheckpointStore = { ...real, create: async (scope, trace) => {
    const writer = await real.create(scope, trace);
    return { ...writer, append: async (boundary, current, report) => {
      if (boundary === 'processing_finished') throw Error('injected storage failure');
      return writer.append(boundary, current, report);
    } };
  } };
  const result = await reader({ checkpointStore: failing }).run({ sourceId: source.id }, 'reviewer');
  assert.equal(result.state, 'blocked'); assert.equal(result.failure?.code, 'CHECKPOINT_WRITE_FAILED');
  assert.equal(result.checkpoints.state, 'failed'); assert.equal(result.validation, null); assert.equal(observed.length, 1);
});

test('revocation during checkpoint close is caught again before returning source values', async () => {
  const root = await mkdtemp(join(directory, 'closing-revoke-')), real = createOrderCheckpointStore(root);
  let allowed = true;
  const revoking: OrderCheckpointStore = { ...real, create: async (scope, trace) => {
    const writer = await real.create(scope, trace);
    return { ...writer, close: async () => { await writer.close(); allowed = false; } };
  } };
  const auth = async () => ({ user: { id: 'reviewer' }, role: { active: true, can_review: allowed } });
  const h = createOrderReadHandler(auth, () => ({ ...environment(), PETRAPLAN_ORDER_CHECKPOINT_ROOT: root }),
    opts => createControlledOrderReader({ ...opts, checkpointStore: revoking }, dependencies()));
  const res = response(); await h({ method: 'POST', body: { sourceId: source.id } }, res);
  assert.equal(res.statusCode, 403); assert.deepEqual(Object.keys(res.body), ['error']); assert.equal(observed.length, 4);
});

test('HTTP recovery is off by default, accepts identifiers only and shares the authenticated read policy', async () => {
  const root = await mkdtemp(join(directory, 'http-recovery-'));
  const env = () => ({ ...environment(), PETRAPLAN_ORDER_CHECKPOINT_ROOT: root });
  const auth = async () => ({ user: { id: 'reviewer' }, role: { active: true, can_review: true } });
  const factory = (opts: Parameters<typeof createControlledOrderReader>[0]) => createControlledOrderReader(opts, dependencies());
  const runHandler = createOrderReadHandler(auth, env, factory), runRes = response();
  await runHandler({ method: 'POST', body: { sourceId: source.id } }, runRes); assert.equal(runRes.statusCode, 200);
  const operationId = runRes.body.executionTrace.operationId;
  const disabled = createOrderRecoveryHandler(auth, environment, factory), no = response();
  await disabled({ method: 'POST', body: { sourceId: source.id } }, no); assert.equal(no.statusCode, 404);
  const h = createOrderRecoveryHandler(auth, env, factory), list = response(), detail = response();
  await h({ method: 'POST', body: { sourceId: source.id } }, list); assert.deepEqual(list.body.operations, [operationId]);
  await h({ method: 'POST', body: { sourceId: source.id, operationId } }, detail);
  assert.equal(detail.statusCode, 200); assert.equal(detail.body.validation, null); assert.equal(detail.headers['Cache-Control'], 'no-store');
  for (const body of [{ sourceId: source.id, path: root }, { sourceId: source.id, operationId: '../x' }]) {
    const invalid = response(); await h({ method: 'POST', body }, invalid); assert.equal(invalid.statusCode, 400);
  }
  const ungranted = createOrderRecoveryHandler(async () => ({ user: { id: 'other-user' }, role: { can_review: true } }), env, factory), denied = response();
  await ungranted({ method: 'POST', body: { sourceId: source.id, operationId } }, denied);
  assert.equal(denied.statusCode, 403); assert.deepEqual(Object.keys(denied.body), ['error']); assert.equal(observed.length, 4);
});
test('a source-grant change during recovery is rechecked even when the user keeps can_review', async () => {
  const root = await mkdtemp(join(directory, 'source-grant-revoke-')), real = createOrderCheckpointStore(root);
  const result = await reader({ checkpointStore: real }).run({ sourceId: source.id }, 'reviewer');
  let sourceDefinitions = JSON.stringify([source]);
  const env = () => ({ ...environment(), PETRAPLAN_ORDER_CHECKPOINT_ROOT: root, PETRAPLAN_ORDER_TEST_SOURCES: sourceDefinitions });
  const auth = async () => ({ user: { id: 'reviewer' }, role: { can_review: true } });
  const store: OrderCheckpointStore = { ...real, recover: async (scope, id) => {
    const recovered = await real.recover(scope, id);
    sourceDefinitions = JSON.stringify([{ ...source, allowedActors: ['other-user'] }]); return recovered;
  } };
  const h = createOrderRecoveryHandler(auth, env, opts => createControlledOrderReader({ ...opts, checkpointStore: store }, dependencies()));
  const res = response(); await h({ method: 'POST', body: { sourceId: source.id, operationId: result.executionTrace.operationId } }, res);
  assert.equal(res.statusCode, 403); assert.deepEqual(Object.keys(res.body), ['error']);
});

test('real SIGKILL during an HTTPS response leaves only a scoped metadata checkpoint recoverable by a new reader', async () => {
  const root = await mkdtemp(join(directory, 'https-crash-'));
  const child = fork(new URL('./orderCheckpointCrashWorker.fixture.js', import.meta.url), [String(port), join(directory, 'cert.pem'), root], { silent: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    child.send({ source, token });
    const event = await Promise.race([once(child, 'message'), once(child, 'exit').then(() => { throw Error('worker exited before checkpoint'); }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(Error('worker checkpoint timeout')), 10000); })]);
    if (timer) clearTimeout(timer);
    const operationId = event[0].operationId;
    const exit = once(child, 'exit'); child.kill('SIGKILL'); const [, signal] = await exit; assert.equal(signal, 'SIGKILL');
    const fresh = reader({ checkpointStore: createOrderCheckpointStore(root) });
    const recovered = await fresh.recover({ sourceId: source.id, operationId }, 'reviewer');
    assert.equal(recovered.recovery.lastBoundary, 'receive_progress'); assert.equal(recovered.recovery.completionRecorded, false);
    assert.equal(recovered.executionTrace.resources[0].attempts[0].receiveState, 'running');
    assert.ok(recovered.executionTrace.resources[0].attempts[0].bytesRetained > 0);
    assert.equal(recovered.validation, null); assert.equal(recovered.recovery.automaticResumeAllowed, false);
    assert.equal(JSON.stringify(recovered).includes(token), false); assert.equal(observed.length, 1);
  } finally { if (timer) clearTimeout(timer); if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); }
});
