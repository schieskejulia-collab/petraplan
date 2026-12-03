import test from 'node:test';
import assert from 'node:assert/strict';
import { readPositionPricing } from '../sap-position-pricing-read.mjs';
const row = { SalesOrder: '1', SalesOrderItem: '10', PricingProcedureStep: '10', PricingProcedureCounter: '1', ConditionAmount: '12.30' };
const reply = (url, d) => ({ url, status: 200, contentType: 'application/json', body: JSON.stringify({d}) });
test('pricing observations retain originals and pointers without granting arithmetic or signatures', async () => {
  const r = await readPositionPricing(async url => reply(url, {results:[row]}), '1', '10');
  assert.equal(r.status, 'observed'); assert.deepEqual(r.rows, [row]);
  assert.equal(r.observations[0].fieldPaths.ConditionAmount, '/d/results/0/ConditionAmount');
  assert.equal(r.amountComparison, 'not_comparable'); assert.equal(r.pricingSignatureVerified, false);
  assert.equal(r.releaseAuthority, 'none'); assert.equal(r.writePolicy, 'forbidden');
});
test('foreign parent and duplicate condition keys block the observation', async () => {
  for (const [rows, reason] of [[[ {...row, SalesOrder:'2'} ],'PRICING_PARENT_MISMATCH'], [[row,row],'PRICING_DUPLICATE_KEY']]) {
    const r=await readPositionPricing(async url=>reply(url,{results:rows}),'1','10'); assert.equal(r.reason,reason); assert.equal(r.retrieval,'unproven');
  }
});
test('a malicious continuation is rejected before receiving a credentialed request', async () => {
  let calls=0;
  const r=await readPositionPricing(async url=>{calls++;return reply(url,{results:[row],__next:'https://attacker.invalid/'});},'1','10');
  assert.equal(calls,1); assert.equal(r.reason,'PRICING_CONTINUATION_INVALID');
});
test('counts and opaque continuation are checked over all pages with distinct source pointers', async () => {
  let calls=0;
  const r=await readPositionPricing(async url=>reply(url,++calls===1?{results:[row],__count:'2',__next:url+'?$skiptoken=last'}:{results:[{...row,PricingProcedureStep:'20'}],__count:'2'}),'1','10');
  assert.equal(r.status,'observed');assert.equal(r.receipts.length,2);assert.notEqual(r.observations[0].reference,r.observations[1].reference);
  const bad=await readPositionPricing(async url=>reply(url,{results:[row],__count:'2'}),'1','10');assert.equal(bad.reason,'PRICING_COUNT_MISMATCH');
});
