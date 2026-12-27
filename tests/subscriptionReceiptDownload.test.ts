import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSubscriptionReceiptLines } from '../src/lib/subscriptionReceiptDownload.ts';

const receipt = {
  payment_id: 'pay_fixture123', order_id: 'order_fixture123', amount_paise: 799000,
  currency: 'INR', paid_at: '2026-12-14T10:00:00.000Z', plan_key: 'lite',
  billing_period: 'annual', plan_version: 3, payment_method: 'upi',
  starts_at: '2026-12-14T10:00:00.000Z', ends_at: '2027-12-14T10:00:00.000Z',
  entitlements: { features: { reporting: true, 'expense-management': 'included', disabled: false } },
  tax_invoice: { status: 'issued', invoice_number: 'NX-2026-001' },
};

test('subscription receipt PDF lines retain payment, term, customer, feature, and separate tax-invoice details', () => {
  const lines = buildSubscriptionReceiptLines(receipt, 'live', {
    name: 'Anita Sharma', email: 'anita@example.test', mobile: '+919876543210', workspace: 'Jaipur Studio',
  });
  const text = lines.join('\n');
  for (const expected of [
    'Payment reference: pay_fixture123', 'Razorpay order ID: order_fixture123',
    'Amount paid: INR 7,990.00', 'Payment method: UPI', 'Plan: Lite - Annual',
    'Purchased plan version: 3', 'Account email: anita@example.test',
    'Mobile: +919876543210', 'Workspace: Jaipur Studio', 'Reporting', 'Expense Management',
    'This payment receipt is not a tax invoice.', 'Separate tax invoice: NX-2026-001',
  ]) assert.ok(text.includes(expected), `receipt should include ${expected}`);
  assert.match(text, /Payment date: .* IST/);
  assert.ok(!text.includes('disabled'), 'disabled features are not represented as included');
});

test('test receipt is clearly non-live and suppresses live tax-invoice claims', () => {
  const lines = buildSubscriptionReceiptLines(receipt, 'test');
  const text = lines.join('\n');
  assert.ok(text.includes('Test Mode. No live subscription was activated.'));
  assert.ok(!text.includes('Separate tax invoice'));
});

test('receipt PDF generation describes unsupported Unicode rather than corrupting the name or throwing', () => {
  const lines = buildSubscriptionReceiptLines(receipt, 'live', {
    name: 'साक्षी', email: 'owner@example.test', mobile: '', workspace: 'Jaipur',
  });
  assert.ok(lines.includes('Account holder: [not rendered: this PDF font does not support Unicode]'));
  assert.ok(lines.includes('Account email: owner@example.test'));
});
