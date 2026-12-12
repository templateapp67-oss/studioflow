import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { eligiblePrepaidVisit, purchasePaise, type SalonPurchase } from '../src/lib/salonCommerce';
import { captureSalonPurchase, handleSalonCommerceCheckout } from '../supabase/functions/studioflow-payments/salonCommerce';

const id = 'bcc00000-0000-4000-8000-000000000015';
const buyer = 'bcc00000-0000-4000-8000-000000000002';
const receipt = 'sfc_bcc00000000040008000000000000015';
const orderId = 'order_Example123';
const paymentId = 'pay_Example123';
const reply = (body: unknown, status = 200) => Response.json(body, { status });
const order = { id, status: 'pending', amount: 82500, name: 'Salon credit', receipt, recipient: 'acc_SalonTest', orderId, claimed: false };
const payment = { id: paymentId, order_id: orderId, status: 'captured', amount: 82500, currency: 'INR' };
const secret = 'isolated-test-key';
const signature = createHmac('sha256', secret).update(orderId + '|' + paymentId).digest('hex');

test('salon commerce amount and prepaid eligibility use exact amounts, time and service scope', () => {
  assert.equal(purchasePaise('180.07'), 18007);
  for (const invalid of ['', '1e4', '0.99', '25000.01', '1.345']) assert.throws(() => purchasePaise(invalid));
  const sale = {
    ...order, product_id: 'sku', kind: 'package', status: 'paid', service_id: 'cut',
    remaining_visits: 2, expires_at: '2099-02-01T00:00:00Z', environment: null,
  } as unknown as SalonPurchase;
  assert.equal(eligiblePrepaidVisit([sale], ['cut'], '2099-01-31'), true);
  assert.equal(eligiblePrepaidVisit([sale], ['cut','wash'], '2099-01-31'), false);
  assert.equal(eligiblePrepaidVisit([sale], ['wash'], '2099-01-31'), false);
  assert.equal(eligiblePrepaidVisit([sale], ['cut'], '2099-02-02'), false);
  assert.equal(eligiblePrepaidVisit([{ ...sale, environment: 'test' }], ['cut'], '2099-01-31'), false);
});

test('Razorpay order is created once with exact INR and the preverified linked account', async () => {
  const seen: { name: string; args: Record<string, unknown> }[] = [];
  const service = { rpc: async (name: string, args: Record<string, unknown>) => {
    seen.push({ name, args });
    if (name === 'studioflow_salon_online_order') return { data: { ...order, orderId: null, claimed: true }, error: null };
    if (name === 'studioflow_bind_salon_online_order') return { data: orderId, error: null };
    throw new Error(name);
  } };
  const provider = async (path: string, options?: RequestInit) => {
    assert.equal(path, 'orders');
    assert.equal(options?.method, 'POST');
    const sent = JSON.parse(String(options?.body));
    assert.equal(sent.amount, 82500);
    assert.equal(sent.receipt, receipt);
    assert.deepEqual(sent.transfers, [{ account: 'acc_SalonTest', amount: 82500, currency: 'INR' }]);
    return { id: orderId, ...sent };
  };
  const result = await handleSalonCommerceCheckout(service, provider, 'test', 'rzp_test_fixture', secret, buyer,
    { action: 'salonPurchaseCreate', purchaseId: id }, reply);
  assert.equal(result.status, 200);
  assert.equal((await result.json()).orderId, orderId);
  assert.equal(seen[0].args.p_customer, buyer);
  assert.equal(seen[1].args.p_mode, 'test');
});

test('checkout verifies the signature and authoritative capture before activating the purchase', async () => {
  let activated = 0;
  const service = { rpc: async (name: string, args: Record<string, unknown>) => {
    if (name === 'studioflow_salon_online_order') return { data: order, error: null };
    assert.equal(name, 'studioflow_capture_salon_online_payment');
    assert.deepEqual(args, { p_order: orderId, p_payment: paymentId, p_amount: 82500, p_currency: 'INR', p_mode: 'test' });
    activated++;
    return { data: true, error: null };
  } };
  const provider = async (path: string) => {
    assert.equal(path, 'payments/' + paymentId);
    return payment;
  };
  const verification = { action: 'salonPurchaseVerify', purchaseId: id, orderId, paymentId };
  const bad = await handleSalonCommerceCheckout(service, provider, 'test', 'rzp_test_fixture', secret, buyer,
    { ...verification, signature: 'forged' }, reply);
  assert.equal(bad.status, 400);
  assert.equal(activated, 0);
  await assert.rejects(captureSalonPurchase(service, async () => ({ ...payment, status: 'authorized' }), 'test', orderId, paymentId),
    /has not verified/);
  assert.equal(activated, 0);
  const verified = await handleSalonCommerceCheckout(service, provider, 'test', 'rzp_test_fixture', secret, buyer,
    { ...verification, signature }, reply);
  assert.deepEqual(await verified.json(), { paid: true, mode: 'test' });
  assert.equal(activated, 1);
});

test('uncertain order creation recovers by receipt and refuses conflicting provider metadata', async () => {
  let bound = false;
  const service = { rpc: async (name: string) => {
    if (name === 'studioflow_salon_online_order') return { data: { ...order, orderId: null }, error: null };
    bound = true;
    return { data: orderId, error: null };
  } };
  const fetchOrder = (recipient: string) => async (path: string, options?: RequestInit) => {
    assert.match(path, /^orders\?receipt=/);
    assert.equal(options, undefined);
    return { items: [{
      id: orderId, receipt, currency: 'INR', amount: 82500,
      notes: { purpose: 'studioflow_salon_purchase', purchase_receipt: receipt, settlement_account: recipient },
    }] };
  };
  const request = { action: 'salonPurchaseCreate', purchaseId: id };
  await assert.rejects(handleSalonCommerceCheckout(service, fetchOrder('acc_Other'), 'test', 'rzp_test_fixture', secret, buyer, request, reply),
    /RECEIPT_CONFLICT/);
  assert.equal(bound, false);
  const recovered = await handleSalonCommerceCheckout(service, fetchOrder('acc_SalonTest'), 'test', 'rzp_test_fixture', secret, buyer, request, reply);
  assert.equal(recovered.status, 200);
  assert.equal(bound, true);
});

test('provider refunds block activation and queue the affected credit for review', async () => {
  const service = { rpc: async (name: string, args: Record<string, unknown>) => {
    assert.equal(name, 'studioflow_mark_salon_purchase_refund');
    assert.deepEqual(args, { p_order: orderId, p_payment: paymentId });
    return { data: true, error: null };
  } };
  await assert.rejects(captureSalonPurchase(service, async () => ({ ...payment, amount_refunded: 500 }), 'test', orderId, paymentId),
    /refund.*review/i);
});
