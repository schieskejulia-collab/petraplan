import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createSapSandboxTransport, captureSapSandboxMetadata, SAP_SANDBOX_SERVICE as root } from '../sap-sandbox-transport.mjs';

const apiKey = 'constructed-key-not-a-real-credential';
const entity = `${root}/A_SalesOrder('1')`;
function reply(url, body = '{"d":{"results":[]}}', options = {}) {
  const response = new Response(body, { status: options.status ?? 200, headers: { 'content-type': options.type ?? 'application/json', 'x-snapshot-token': 'test-snapshot' } });
  Object.defineProperty(response, 'url', { value: url });
  return response;
}
function setup(handler = (url) => reply(url)) {
  const calls = [];
  const transport = createSapSandboxTransport({ apiKey, order: '1', fetchImpl: async (url, options) => {
    calls.push({ url, options }); return handler(url, options);
  } });
  return { transport, calls };
}

test('key is required before any request can run', () => {
  for (const key of [undefined, '', 'key\r\nOther: x', 'has space', 'x'.repeat(513)]) assert.throws(() => createSapSandboxTransport({ apiKey: key, order: '1' }), /SAP_API_KEY_MISSING_OR_INVALID/);
});

test('invalid order cannot widen the source scope', () => {
  for (const order of ['', "1')/to_Item", '*', 'x'.repeat(11)]) assert.throws(() => createSapSandboxTransport({ apiKey, order }), /ORDER_SCOPE_INVALID/);
});

test('one-order header and item GET use only header authentication and return no request credentials', async () => {
  const { transport, calls } = setup();
  const output = await transport(entity);
  await transport(`${entity}/to_Item`);
  assert.equal(calls.length, 2);
  const { options } = calls[0];
  assert.equal(options.method, 'GET');
  assert.equal(options.redirect, 'error');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.cache, 'no-store');
  assert.equal(options.headers.APIKey, apiKey);
  assert.equal(options.headers.Accept, 'application/json');
  assert.ok(options.signal instanceof AbortSignal);
  assert.equal(JSON.stringify(output).includes(apiKey), false);
});

test('existing reader expanded query is restricted to exactly this order and to_Item', async () => {
  const { transport } = setup();
  const url = new URL(`${root}/A_SalesOrder`);
  url.searchParams.set('$filter', "SalesOrder eq '1'");
  url.searchParams.set('$expand', 'to_Item');
  await transport(url.href);
  url.searchParams.set('$top', '1');
  await assert.rejects(transport(url.href), /REQUEST_SCOPE_INVALID/);
});

test('same-order item pricing navigation and opaque continuation are allowed without interpretation', async () => {
  const { transport } = setup();
  const pricing = `${root}/A_SalesOrderItem(SalesOrder='1',SalesOrderItem='000010')/to_PricingElement`;
  await transport(pricing);
  await transport(`${pricing}?$skiptoken=opaque%2Btoken`);
  await transport(`${entity}/to_Item?$skiptoken=next`);
});

test('foreign destinations, broad collections, other orders, filters and truncation never receive the key', async () => {
  const { transport, calls } = setup();
  for (const url of [
    entity.replace('sandbox.api.sap.com', 'attacker.invalid'), entity.replace('https:', 'http:'),
    entity.replace('sandbox.api.sap.com', 'user:pass@sandbox.api.sap.com'), entity + '#fragment',
    `${root}/A_SalesOrder`, `${root}/A_SalesOrderItem`, `${root}/A_SalesOrder('2')`,
    `${root}/A_SalesOrderItem(SalesOrder='2',SalesOrderItem='10')/to_PricingElement`,
    `${entity}/to_Item?$top=1`, `${entity}/to_Item?$skip=1`, `${entity}/to_Item?$filter=x`,
    `${entity}/to_Item?APIKey=bad`, `${entity}/to_Item?$skiptoken=`,
    `${entity}/to_Item?$skiptoken=one&$skiptoken=two`, `${root}/$metadata?x=1`,
  ]) await assert.rejects(transport(url), /REQUEST_SCOPE_INVALID/, url);
  assert.equal(calls.length, 0);
});

test('HTTP auth failures are static and never include a response body or key', async () => {
  for (const status of [401, 403, 429, 500]) {
    const { transport } = setup(url => reply(url, apiKey, { status }));
    await assert.rejects(transport(entity), { message: status === 401 || status === 403 ? 'SAP_AUTHORIZATION_FAILED' : 'SAP_HTTP_FAILED' });
  }
});

test('redirected or wrong response address cannot become a receipt', async () => {
  const { transport } = setup(() => reply('https://attacker.invalid/'));
  await assert.rejects(transport(entity), /SAP_RESPONSE_SCOPE_INVALID/);
});

test('network exceptions cannot leak secret-bearing messages', async () => {
  const { transport } = setup(() => { throw new Error(apiKey); });
  await assert.rejects(transport(entity), { message: 'SAP_TRANSPORT_FAILED' });
});

test('response stream errors cannot leak upstream messages', async () => {
  const { transport } = setup(url => reply(url, new ReadableStream({ start(c) { c.error(new Error(apiKey)); } })));
  await assert.rejects(transport(entity), { message: 'SAP_RESPONSE_READ_FAILED' });
});

test('HTML error pages cannot be accepted as JSON or metadata', async () => {
  const { transport } = setup(url => reply(url, '<html/>', { type: 'text/html' }));
  await assert.rejects(transport(entity), /SAP_CONTENT_TYPE_INVALID/);
  await assert.rejects(transport(`${root}/$metadata`), /SAP_CONTENT_TYPE_INVALID/);
});

test('oversized streams are stopped at the byte limit', async () => {
  const { transport } = setup(url => reply(url, new Uint8Array(10_000_001)));
  await assert.rejects(transport(entity), /SAP_BODY_LIMIT/);
});

test('invalid UTF-8 is rejected instead of silently changing receipt bytes', async () => {
  const { transport } = setup(url => reply(url, new Uint8Array([0xc3, 0x28])));
  await assert.rejects(transport(entity), /SAP_RESPONSE_ENCODING_INVALID/);
});

test('metadata capture preserves BOM and exact UTF-8 bytes but grants no profile approval', async () => {
  const body = '\ufeff<edmx:Edmx>ä</edmx:Edmx>';
  const { transport, calls } = setup(url => reply(url, body, { type: 'application/xml; charset=utf-8' }));
  const result = await captureSapSandboxMetadata(transport);
  assert.equal(result.body, body);
  assert.equal(result.bodySha256, createHash('sha256').update(body).digest('hex'));
  assert.equal(result.profileApproval, 'unproven');
  assert.equal(result.consistency, 'unproven');
  assert.equal(result.releaseAuthority, 'none');
  assert.equal(calls[0].options.headers.Accept, 'application/xml');
  assert.equal(JSON.stringify(result).includes(apiKey), false);
});

test('snapshot evidence cannot select credential headers, but allows a declared snapshot token', async () => {
  const { transport, calls } = setup();
  for (const name of ['apikey', 'api-key', 'authorization', 'set-cookie', 'x-access-token', 'X-Bad']) await assert.rejects(transport(entity, name), /SNAPSHOT_HEADER_INVALID/);
  assert.equal(calls.length, 0);
  assert.equal((await transport(entity, 'x-snapshot-token')).snapshotToken, 'test-snapshot');
});
