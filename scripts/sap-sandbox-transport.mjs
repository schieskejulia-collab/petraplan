import { createHash } from 'node:crypto';

// Node-only transport. Never import credentials into the mobile bundle.
export const SAP_SANDBOX_SERVICE = 'https://sandbox.api.sap.com/s4hanacloud/sap/opu/odata/sap/API_SALES_ORDER_SRV';
const MAX_BODY_BYTES = 10_000_000;
const fail = code => { throw new Error(code); };

/** Fixed sandbox, one order, GET only. This does not approve a service profile. */
export function createSapSandboxTransport({ apiKey, order, fetchImpl = globalThis.fetch }) {
  if (typeof apiKey !== 'string' || !/^[\x21-\x7e]{1,512}$/.test(apiKey)) fail('SAP_API_KEY_MISSING_OR_INVALID');
  if (typeof order !== 'string' || !/^[A-Za-z0-9_-]{1,10}$/.test(order)) fail('ORDER_SCOPE_INVALID');
  if (typeof fetchImpl !== 'function') fail('TRANSPORT_INVALID');
  const service = new URL(SAP_SANDBOX_SERVICE);
  const entity = `${service.pathname}/A_SalesOrder('${order}')`;
  const itemPrefix = `${service.pathname}/A_SalesOrderItem(SalesOrder='${order}',SalesOrderItem='`;

  function authorize(address) {
    let url;
    try { url = new URL(address); } catch { fail('REQUEST_SCOPE_INVALID'); }
    if (url.origin !== service.origin || url.username || url.password || url.hash || url.href !== address) fail('REQUEST_SCOPE_INVALID');
    const path = url.pathname;
    const metadata = path === `${service.pathname}/$metadata`;
    const collection = path === `${service.pathname}/A_SalesOrder`;
    const itemPricing = path.startsWith(itemPrefix) && /^\d{1,6}'\)\/to_PricingElement$/.test(path.slice(itemPrefix.length));
    const navigation = path === `${entity}/to_Item` || itemPricing;
    if (!metadata && !collection && path !== entity && !navigation) fail('REQUEST_SCOPE_INVALID');
    const keys = [...url.searchParams.keys()];
    if (collection) {
      if (keys.length !== 2 || new Set(keys).size !== 2 || url.searchParams.get('$filter') !== `SalesOrder eq '${order}'` || url.searchParams.get('$expand') !== 'to_Item') fail('REQUEST_SCOPE_INVALID');
    } else if (keys.length && !(path === entity && keys.length === 1 && keys[0] === '$expand' && url.searchParams.get('$expand') === 'to_Item') && !(navigation && keys.length === 1 && keys[0] === '$skiptoken' && url.searchParams.get('$skiptoken')?.length > 0 && url.searchParams.get('$skiptoken').length <= 4096)) fail('REQUEST_SCOPE_INVALID');
    return { metadata, path };
  }

  return async (address, snapshotHeader) => {
    const { metadata } = authorize(address);
    // A snapshot header must never select an authentication/header value as evidence.
    if (snapshotHeader !== undefined && (typeof snapshotHeader !== 'string' || !/^[a-z0-9-]+$/.test(snapshotHeader) || /authorization|cookie|api.?key|access-token|secret/.test(snapshotHeader))) fail('SNAPSHOT_HEADER_INVALID');
    let response;
    try {
      response = await fetchImpl(address, {
        method: 'GET', headers: { Accept: metadata ? 'application/xml' : 'application/json', APIKey: apiKey },
        redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(15000),
      });
    } catch { fail('SAP_TRANSPORT_FAILED'); }
    if (response.url !== address || response.redirected) fail('SAP_RESPONSE_SCOPE_INVALID');
    if (response.status !== 200) {
      try { await response.body?.cancel(); } catch { /* No response details in errors. */ }
      fail(response.status === 401 || response.status === 403 ? 'SAP_AUTHORIZATION_FAILED' : 'SAP_HTTP_FAILED');
    }
    const contentType = response.headers.get('content-type') ?? '';
    const mime = contentType.split(';', 1)[0].trim().toLowerCase();
    if (!(metadata ? ['application/xml', 'text/xml'].includes(mime) : mime === 'application/json')) {
      try { await response.body?.cancel(); } catch { /* Static error below. */ }
      fail('SAP_CONTENT_TYPE_INVALID');
    }
    const reader = response.body?.getReader();
    if (!reader) fail('SAP_RESPONSE_BODY_MISSING');
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BODY_BYTES) { await reader.cancel(); fail('SAP_BODY_LIMIT'); }
        chunks.push(value);
      }
    } catch (error) {
      if (error?.message === 'SAP_BODY_LIMIT') throw error;
      fail('SAP_RESPONSE_READ_FAILED');
    }
    const bytes = Buffer.concat(chunks, size);
    let body;
    try { body = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
    catch { fail('SAP_RESPONSE_ENCODING_INVALID'); }
    return { url: response.url, status: response.status, contentType, body, snapshotToken: snapshotHeader ? response.headers.get(snapshotHeader) : null };
  };
}

/** Raw metadata observation only: not a parsed, accepted or signed service profile. */
export async function captureSapSandboxMetadata(transport) {
  const requestUrl = `${SAP_SANDBOX_SERVICE}/$metadata`;
  const response = await transport(requestUrl);
  if (response.status !== 200 || response.url !== requestUrl || typeof response.body !== 'string') fail('METADATA_CAPTURE_INVALID');
  return {
    kind: 'sap_metadata_observation_v1', trust: 'transport_observation_only',
    method: 'GET', requestUrl, responseUrl: response.url, status: response.status,
    contentType: response.contentType, receivedAt: new Date().toISOString(), body: response.body,
    bodySha256: createHash('sha256').update(response.body, 'utf8').digest('hex'),
    profileApproval: 'unproven', consistency: 'unproven', releaseAuthority: 'none',
  };
}
