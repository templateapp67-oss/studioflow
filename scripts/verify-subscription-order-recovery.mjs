import assert from 'node:assert/strict';
import { findOrderByReceipt } from '../supabase/functions/_shared/razorpayOrderRecovery.ts';

const expected = {
  receipt: 'subscription-order-1',
  amountPaise: 1499000,
  ownerId: 'owner-1',
};
const matching = {
  id: 'order_12345',
  receipt: expected.receipt,
  amount: expected.amountPaise,
  currency: 'INR',
  status: 'created',
  notes: {
    purpose: 'nexora_subscription',
    subscription_order: expected.receipt,
    workspace_owner: expected.ownerId,
  },
};

const found = await findOrderByReceipt(async (skip) => ({
  items: skip === 0 ? [matching] : [],
}), expected);
assert.equal(found?.id, 'order_12345');

const absent = await findOrderByReceipt(async () => ({ items: [] }), expected);
assert.equal(absent, null);

await assert.rejects(() => findOrderByReceipt(async () => ({
  items: [{ ...matching, amount: 1 }],
}), expected), /PROVIDER_ORDER_RECEIPT_CONFLICT/);

await assert.rejects(() => findOrderByReceipt(async () => ({
  items: [matching, { ...matching, id: 'order_67890' }],
}), expected), /MULTIPLE_PROVIDER_ORDERS_FOR_RECEIPT/);

await assert.rejects(() => findOrderByReceipt(async () => ({
  items: Array.from({ length: 2 }, (_, i) => ({ ...matching, id: 'order_' + i })),
}), expected, { pageSize: 2, maxPages: 1 }), /ORDER_RECONCILIATION_REQUIRED/);

await assert.rejects(() => findOrderByReceipt(async () => ({ items: [] }), expected, { pageSize: 0 }), /pageSize/);

console.log('PASS: Razorpay order lookup by unique receipt, owner/amount verification, duplicate detection and fail-closed pagination.');
