import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createSapSandboxTransport, SAP_SANDBOX_SERVICE as root } from './sap-sandbox-transport.mjs';
import { sealOrderCapture } from './sap-metadata-seal.mjs';

const hash = body => createHash('sha256').update(body).digest('hex');
const code = error => /^[A-Z_]{1,80}$/.test(error?.message ?? '') ? error.message : 'PRICING_READ_FAILED';
const requireThat = (ok, message) => { if (!ok) throw new Error(message); };

/** Observations only. This is not a signed pricing coverage or price procedure. */
export async function readPositionPricing(transport, order, item) {
  const result = { status: 'blocked', reason: null, receipts: [], rows: [], observations: [],
    retrieval: 'unproven', consistency: 'unproven', pricingSignatureVerified: false,
    amountComparison: 'not_comparable', releaseAuthority: 'none', writePolicy: 'forbidden' };
  try {
    requireThat(order === '1' && typeof item === 'string' && /^\d{1,6}$/.test(item), 'PRICING_SCOPE_INVALID');
    const first = `${root}/A_SalesOrderItem(SalesOrder='${order}',SalesOrderItem='${item}')/to_PricingElement`;
    const expected = new URL(first), seen = new Set(), keys = new Set();
    let next = first, count = null, bytes = 0;
    while (next !== null) {
      const url = new URL(next);
      const params = [...url.searchParams];
      requireThat(url.origin === expected.origin && url.pathname === expected.pathname && !url.username && !url.password && !url.hash && (params.length === 0 || params.length === 1 && params[0][0] === '$skiptoken' && params[0][1].length > 0), 'PRICING_CONTINUATION_INVALID');
      requireThat(result.receipts.length < 100 && !seen.has(url.href), 'PRICING_PAGE_LIMIT_OR_LOOP');
      seen.add(url.href);
      const r = await transport(url.href);
      requireThat(r.status === 200 && r.url === url.href && typeof r.body === 'string', 'PRICING_RECEIPT_INVALID');
      const receipt = { method: 'GET', requestUrl: url.href, responseUrl: r.url, status: r.status, contentType: r.contentType, receivedAt: new Date().toISOString(), body: r.body, bodySha256: hash(r.body) };
      result.receipts.push(receipt);
      bytes += Buffer.byteLength(r.body);
      requireThat(bytes <= 10_000_000, 'PRICING_BODY_LIMIT');
      const d = JSON.parse(r.body)?.d;
      requireThat(d && Array.isArray(d.results), 'PRICING_COLLECTION_INVALID');
      if (Object.hasOwn(d, '__count')) {
        requireThat(typeof d.__count === 'string' && /^\d{1,20}$/.test(d.__count), 'PRICING_COUNT_INVALID');
        requireThat(count === null || count === BigInt(d.__count), 'PRICING_COUNT_CHANGED');
        count = BigInt(d.__count);
      }
      for (const [index, row] of d.results.entries()) {
        requireThat(row && row.SalesOrder === order && row.SalesOrderItem === item, 'PRICING_PARENT_MISMATCH');
        requireThat([row.PricingProcedureStep, row.PricingProcedureCounter].every(x => typeof x === 'string' && /^\d{1,3}$/.test(x)), 'PRICING_KEY_INVALID');
        const key = JSON.stringify([row.SalesOrder, row.SalesOrderItem, row.PricingProcedureStep, row.PricingProcedureCounter]);
        requireThat(!keys.has(key), 'PRICING_DUPLICATE_KEY'); keys.add(key);
        requireThat(result.rows.length < 10000, 'PRICING_ROW_LIMIT');
        result.rows.push(structuredClone(row));
        result.observations.push({ reference: 'sha256:' + receipt.bodySha256, path: `/d/results/${index}`,
          fieldPaths: Object.fromEntries(Object.keys(row).map(f => [f, `/d/results/${index}/${f.replaceAll('~','~0').replaceAll('/','~1')}`])) });
      }
      if (Object.hasOwn(d, '__next')) {
        requireThat(typeof d.__next === 'string' && d.__next.length > 0, 'PRICING_NEXT_INVALID');
        next = new URL(d.__next, url).href;
      } else next = null;
    }
    requireThat(count === null || count === BigInt(result.rows.length), 'PRICING_COUNT_MISMATCH');
    result.status = 'observed'; result.retrieval = 'terminal_observed_under_configured_scope';
  } catch (error) { result.reason = code(error); }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    requireThat(Boolean(process.env.SAP_PRICING_ENCRYPTED_OUT), 'PRIVATE_CAPTURE_DESTINATION_REQUIRED');
    const apiKey = process.env.SAP_SANDBOX_API_KEY;
    const { observeOneOrder } = await import('./sap-one-order-read.mjs');
    const order = await observeOneOrder({ apiKey, runId: process.env.GITHUB_RUN_ID, commit: process.env.GITHUB_SHA });
    const bundle = { kind: 'sap_one_position_pricing_observation_v1', order, pricing: null };
    if (order.summary.status === 'observed') {
      requireThat(order.bundle.observations.items.length === 1, 'ONE_POSITION_REQUIRED');
      const item = order.bundle.observations.items[0].values.SalesOrderItem;
      const base = createSapSandboxTransport({ apiKey, order: '1' });
      const transport = async url => { const r = await base(url); requireThat(!r.body.includes(apiKey), 'CREDENTIAL_ECHO_REJECTED'); return r; };
      bundle.pricing = await readPositionPricing(transport, '1', item);
    }
    const body = JSON.stringify(bundle);
    requireThat(Buffer.byteLength(body) <= 14_000_000, 'PRIVATE_CAPTURE_LIMIT');
    const sealed = sealOrderCapture({ body, bodySha256: hash(body) }, readFileSync(new URL('./fixtures/sap-metadata-recipient-public.pem', import.meta.url), 'utf8'));
    writeFileSync(process.env.SAP_PRICING_ENCRYPTED_OUT, JSON.stringify(sealed), { mode: 0o600, flag: 'wx' });
    const report = { kind: bundle.kind, status: bundle.pricing?.status ?? 'blocked', reason: bundle.pricing?.reason ?? order.summary.reason,
      observedHeaderCount: order.summary.observedHeaderCount, observedItemCount: order.summary.observedItemCount,
      pricingRowsObserved: bundle.pricing?.rows.length ?? 0, pricingPagesObserved: bundle.pricing?.receipts.length ?? 0,
      pricingRetrieval: bundle.pricing?.retrieval ?? 'unproven', consistency: 'unproven', amountComparison: 'not_comparable',
      pricingSignatureVerified: false, sourceIdentityVerified: order.summary.sourceIdentityVerified,
      caseCreationAllowed: order.summary.caseCreationAllowed, claimDraft: order.summary.claimDraft,
      releaseAllowed: order.summary.releaseAllowed, readerPublicKeySha256: order.bundle.readerPublicKey?.sha256 ?? null, releaseAuthority: 'none', writePolicy: 'forbidden', bundleSha256: hash(body), encryptedCaptureWritten: true };
    const output = JSON.stringify(report);
    requireThat(!output.includes(apiKey), 'REPORT_REJECTED');
    console.log('SAP_POSITION_PRICING_OBSERVATION ' + output);
    if (report.status !== 'observed') process.exitCode = 1;
  } catch (error) { console.error(code(error)); process.exitCode = 1; }
}
