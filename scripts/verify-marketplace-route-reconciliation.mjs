import assert from 'node:assert/strict';
import { reconcileMarketplaceRoute } from './reconcile-marketplace-route.mjs';

const expected = {
  settlementId: 'setl_example', transferId: 'trf_example', paymentId: 'pay_example',
  linkedAccountId: 'acc_example', amountPaise: 15000, reversedPaise: 0,
};
const credentials = { keyId: 'rzp_test_example', keySecret: 'fixture-only' };
const transfer = {
  id: expected.transferId, entity: 'transfer', status: 'processed', source: expected.paymentId,
  recipient: expected.linkedAccountId, currency: 'INR', amount: 15000, amount_reversed: 0,
  on_hold: false, recipient_settlement_id: expected.settlementId, settlement_status: 'settled',
};
const response = (row) => async (url, options) => {
  assert.equal(url.origin, 'https://api.razorpay.com');
  assert.equal(url.searchParams.get('recipient_settlement_id'), expected.settlementId);
  assert.equal(options.redirect, 'error');
  return Response.json({ entity: 'collection', items: [row] });
};

assert.equal((await reconcileMarketplaceRoute(expected, credentials, response(transfer))).amountPaise, 15000);
assert.equal((await reconcileMarketplaceRoute(
  { ...expected, reversedPaise: 2000 }, credentials,
  response({ ...transfer, status: 'partially_reversed', amount_reversed: 2000 }),
)).reversedPaise, 2000);
for (const patch of [
  { amount: 15001 }, { amount_reversed: 1 }, { on_hold: true },
  { recipient: 'acc_wrong' }, { source: 'pay_wrong' }, { settlement_status: 'pending' },
]) {
  await assert.rejects(reconcileMarketplaceRoute(expected, credentials, response({ ...transfer, ...patch })), /does not match/);
}
await assert.rejects(reconcileMarketplaceRoute(expected, {}, () => assert.fail('attempted an unauthenticated request')), /credentials/);
console.log('PASS: read-only Route settlement matching, partial reversal and mismatch rejection.');
