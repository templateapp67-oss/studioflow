import React from 'react';
import { act, create } from 'react-test-renderer';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OwnerPlanBilling } from '../src/components/OwnerPlanBilling';

const checkoutSource = readFileSync('src/components/OwnerPlanBilling.tsx', 'utf8');
assert.match(checkoutSource, /try\s*\{\s*savedRequestKey = sessionStorage\.getItem\(storageKey\);\s*\}\s*catch/,
  'pricing checkout continues when sessionStorage reads are blocked');
assert.match(checkoutSource, /checkoutRequestKey\.current \?\? savedRequestKey \?\? crypto\.randomUUID\(\)/,
  'an in-memory request key covers storage-unavailable retries');
assert.match(checkoutSource, /try\s*\{\s*sessionStorage\.setItem\(storageKey, requestKey\);\s*\}\s*catch/,
  'sessionStorage persistence is optional for checkout creation');

const fixtureNow = Date.now();
const isoStart = new Date(fixtureNow - 185 * 86_400_000).toISOString();
const isoEnd = new Date(fixtureNow + 180 * 86_400_000).toISOString();
const term = {
  id: 'term-lite-annual', plan_key: 'lite', version: 2, billing_period: 'annual',
  price_paise: 799000, currency: 'INR', starts_at: isoStart, ends_at: isoEnd,
  remaining_days: 180, payment_mode: 'prepaid', manual_renewal_due_at: isoEnd,
};
const payment = {
  id: 'event-paid-1', provider: 'razorpay', provider_reference: 'pay_fixture123',
  entry_kind: 'capture', amount_paise: 799000, currency: 'INR', verified_at: isoStart,
  plan_key: 'lite', billing_period: 'annual',
};
const populatedSnapshot = {
  status: 'active', current_term: term, entitlements: { features: { reporting: true }, limits: {} },
  trial_eligible: false, history: [term], payments: [payment], billing_profile: null, usage: { active_staff: 0, staff_limit: 3 },
  cancellation: null,
  upcoming_notifications: [{ id: 'notice-1', notice_type: 'subscription_expiring_3_days', scheduled_for: isoEnd, status: 'pending' }],
  invoices: [{ id: 'invoice-1', invoice_number: 'NX-2026-001', invoice_type: 'b2c', environment: 'test', gross_paise: 799000, currency: 'INR', issued_at: isoStart, pdf_available: true }],
  credit_notes: [{ id: 'credit-1', credit_note_number: 'CN-2026-001', invoice_id: 'invoice-1', gross_paise: 10000, issued_at: isoStart }],
  refunds: [{ id: 'refund-1', provider_refund_id: 'rf_fixture123', status: 'processed', amount_paise: 10000, created_at: isoStart }],
};
const otherOwnerSnapshot = {
  ...populatedSnapshot,
  current_term: { ...term, id: 'term-premium-other-owner', plan_key: 'premium', price_paise: 1999000 },
  history: [{ ...term, id: 'term-premium-other-owner', plan_key: 'premium', price_paise: 1999000 }],
  payments: [],
};

const listeners = new Map<string, Set<(event?: any) => void>>();
const setListener = (type: string, handler: (event?: any) => void) => {
  const handlers = listeners.get(type) ?? new Set(); handlers.add(handler); listeners.set(type, handlers);
};
const removeListener = (type: string, handler: (event?: any) => void) => listeners.get(type)?.delete(handler);
(globalThis as any).__section08Fixture = {
  userId: 'owner-fixture-a', signedIn: true, snapshot: populatedSnapshot,
  snapshotByUser: { 'owner-fixture-a': populatedSnapshot, 'owner-fixture-b': otherOwnerSnapshot },
  receiptContext: { payment_id: 'pay_fixture123', order_id: 'order_fixture123', payment_source: 'prepaid_order', plan_version: 2, price_paise: 799000, remaining_days: null, manual_renewal_due_at: isoEnd, recurring_mandate_verified: false, next_scheduled_debit_at: null, entitlements: { features: { reporting: true }, limits: { active_staff: { maximum: 3 } }, commission_bps: 0 }, amount_paise: 799000, currency: 'INR', paid_at: isoStart, plan_key: 'lite', billing_period: 'annual', starts_at: isoStart, ends_at: isoEnd, tax_invoice: { status: 'not_issued' } },
  billingError: false, gatewayUnavailable: false, delayedBillingOwner: null as string | null, releaseDelayedBilling: null as null | (() => void),
  rpcCalls: [] as Array<{ name: string; userId: string }>, fromTables: [] as string[], authCallbacks: new Set<(...args: any[]) => void>(),
  preference: { subscription_renewal_enabled: true, subscription_renewal_in_app_enabled: true },
};
const fixture = (globalThis as any).__section08Fixture;
const uiStore = new Map<string, string>();
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).localStorage = {
  getItem: (key: string) => uiStore.get(key) ?? null,
  setItem: (key: string, value: string) => uiStore.set(key, String(value)),
  removeItem: (key: string) => uiStore.delete(key),
};
(globalThis as any).location = { href: 'https://studio.test/?module=38', search: '?module=38', pathname: '/', hash: '' };
(globalThis as any).document = {
  visibilityState: 'visible', body: { style: { overflow: '' } },
  head: { querySelector: () => ({}) }, querySelector: () => null, addEventListener: setListener, removeEventListener: removeListener,
};
(globalThis as any).window = {
  location, Razorpay: class RazorpayFixture {}, setTimeout, clearTimeout,
  addEventListener: setListener, removeEventListener: removeListener,
};

const text = (node: any): string => {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(text).join(' ');
  return node.children ? text(node.children) : '';
};
const flush = async () => new Promise(resolve => setTimeout(resolve, 0));
const emitWindow = async (eventName: string, event: any = {}) => act(async () => {
  for (const listener of listeners.get(eventName) ?? []) listener(event);
  await flush(); await flush();
});
const render = async (signedIn = true, showPostPaymentConfirmation = false) => {
  fixture.signedIn = signedIn;
  let view: any;
  await act(async () => {
    view = create(<OwnerPlanBilling planId="lite" interval="annual" showCheckoutControls={false} showPostPaymentConfirmation={showPostPaymentConfirmation} onBack={() => {}} />,  { createNodeMock: () => ({ focus() {}, querySelectorAll: () => [] }) });
    await flush(); await flush();
  });
  return view;
};

// Canonical active plan, amount, term, history, receipt, and preferences render;
// this persistent-dashboard mode cannot accidentally start a new payment.
let view = await render();
let body = text(view.toJSON());
assert.ok(body.includes('Subscription summary & renewal'));
assert.ok(body.includes('Current status active'));
assert.ok(body.includes('Current plan Lite'));
assert.ok(body.includes('Remaining days 180'));
assert.match(body,/Current term amount:\s*₹\s*7,990/);
assert.ok(body.includes('Manual renewal due by'));
assert.ok(body.includes('Billing history'));
assert.ok(body.includes('Verified payments'));
assert.ok(body.includes('Renewal reminders'));
assert.ok(body.includes('In-app inbox'));
assert.ok(body.includes('NX-2026-001'));
assert.ok(body.includes('CN-2026-001'));
assert.ok(body.includes('rf_fixture123'));
assert.ok(body.includes('processed'));
assert.ok(body.includes('subscription expiring 3 days'));
assert.equal(view.root.findAllByType('button').filter((node: any) => text(node).includes('Download PDF')).length, 2, 'Invoice and credit-note PDFs remain available from canonical history.');
assert.ok(!body.includes('Standard plan checkout'));
assert.ok(!body.includes('Pay ₹'), 'The persistent dashboard cannot initiate a new charge.');
assert.ok(fixture.rpcCalls.some((call: any) => call.name === 'studioflow_owner_billing' && call.userId === 'owner-fixture-a'));
assert.ok(fixture.rpcCalls.some((call: any) => call.name === 'studioflow_owner_route_history'));
assert.ok(fixture.fromTables.length > 0 && fixture.fromTables.every((table: string) => table === 'notification_preferences'), 'No client-side reads of commercial ledger tables.');
assert.equal(fixture.rpcCalls.filter((call: any) => call.name === 'studioflow_owner_billing').length, 1, 'Stable default callbacks avoid a render-driven billing refetch loop.');

const receiptLink = view.root.findAllByType('a').find((node: any) => text(node).includes('Open permanent receipt'));
assert.ok(receiptLink, 'Verified payment history has a persistent receipt action.');
assert.match(receiptLink.props.href, /^\/\?module=38&subscription_confirmed=1&confirmed_plan=lite&billing_interval=annual&subscription_payment_id=pay_fixture123$/);

// Reminder changes are saved only after the owner-scoped preference write confirms.
const reminderInputs = view.root.findAllByType('input').filter((node: any) => node.props.type === 'checkbox');
assert.ok(reminderInputs.length >= 2, 'Master and in-app renewal preferences are shown.');
await act(async () => reminderInputs[0].props.onChange({ currentTarget: { checked: false } }));
const saveReminder = view.root.findAllByType('button').find((node: any) => text(node).includes('Save reminder settings'));
assert.ok(saveReminder && !saveReminder.props.disabled);
await act(async () => { saveReminder.props.onClick(); await flush(); });
assert.equal(fixture.savedPreference.owner_id, 'owner-fixture-a');
assert.equal(fixture.savedPreference.subscription_renewal_enabled, false);
assert.ok(text(view.toJSON()).includes('Renewal reminder settings saved to your owner account.'));

// Other tabs emit a storage invalidation; this component fetches a fresh canonical snapshot.
const initialBillingReads = fixture.rpcCalls.filter((call: any) => call.name === 'studioflow_owner_billing').length;
await act(async () => {
  for (const listener of listeners.get('storage') ?? []) listener({ key: 'studioflow:owner-billing-refresh' });
  await flush(); await flush();
});
assert.ok(fixture.rpcCalls.filter((call: any) => call.name === 'studioflow_owner_billing').length > initialBillingReads);

// Temporary gateway and snapshot outages preserve this same owner's last verified history.
fixture.gatewayUnavailable = true;
await emitWindow('focus');
body = text(view.toJSON());
assert.ok(body.includes('Current plan Lite'));
assert.ok(body.includes('pay_fixture123'));
assert.ok(body.includes('subscription service unavailable'));
fixture.gatewayUnavailable = false;
fixture.billingError = true;
await emitWindow('focus');
body = text(view.toJSON());
assert.ok(body.includes('Current plan Lite'));
assert.ok(body.includes('pay_fixture123'));
assert.ok(body.includes('temporary snapshot outage'));
fixture.billingError = false;
await emitWindow('focus');

// Switching auth identity immediately drops the previous tenant's snapshot and loads only the new owner's RPC result.
fixture.delayedBillingOwner = 'owner-fixture-a';
await emitWindow('focus');
await act(async () => { await flush(); await flush(); });
assert.equal(typeof fixture.releaseDelayedBilling, 'function', 'The old-owner request is held to exercise an auth-switch race.');
fixture.userId = 'owner-fixture-b';
await act(async () => {
  for (const callback of [...fixture.authCallbacks]) callback('SIGNED_IN', { user: { id: 'owner-fixture-b' } });
  await flush(); await flush(); await flush();
});
body = text(view.toJSON());
assert.ok(body.includes('Current plan Premium'));
assert.ok(!body.includes('pay_fixture123'));
assert.ok(fixture.rpcCalls.some((call: any) => call.name === 'studioflow_owner_billing' && call.userId === 'owner-fixture-b'));
await act(async () => { fixture.releaseDelayedBilling?.(); await flush(); await flush(); });
fixture.delayedBillingOwner = null;
body = text(view.toJSON());
assert.ok(body.includes('Current plan Premium'), 'A late prior-tenant response cannot overwrite the selected tenant snapshot.');
assert.ok(!body.includes('pay_fixture123'));
await act(async () => view.unmount());

// Expired/empty history is explicit; signing out cannot leave the prior owner snapshot visible.
fixture.userId = 'owner-fixture-a';
fixture.snapshotByUser['owner-fixture-a'] = { ...populatedSnapshot, status: 'expired', current_term: null, history: [], payments: [], invoices: [], credit_notes: [], refunds: [] };
view = await render();
body = text(view.toJSON());
assert.ok(body.includes('Current status expired'));
assert.ok(body.includes('No subscription terms are recorded yet.'));
assert.ok(body.includes('No subscription payments are recorded yet.'));
await act(async () => view.unmount());

// A canonical receipt remains readable even after the associated subscription has expired.
location.search = '?module=38&subscription_confirmed=1&confirmed_plan=lite&billing_interval=annual&subscription_payment_id=pay_fixture123';
view = await render(true, true);
body = text(view.toJSON());
assert.ok(body.includes('Verified payment receipt'));
assert.ok(body.includes('Current status expired'));
assert.ok(body.includes('Payment confirmed'));
assert.ok(body.includes('pay_fixture123'));
await act(async () => view.unmount());
location.search = '?module=38';

view = await render(false);
body = text(view.toJSON());
assert.ok(body.includes('Sign in with the salon owner account to view billing.'));
assert.ok(!body.includes('pay_fixture123'));
await act(async () => view.unmount());

console.log('PASS: canonical billing summary, invoices/credit notes/refunds, persistent and expired-plan receipts, reminder settings, same-owner outage retention, stale-tenant race isolation, cross-tab invalidation, empty history, and signed-out clearing.');
