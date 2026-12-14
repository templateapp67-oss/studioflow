import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildRazorpaySubscriptionRequest,
  buildRecurringConsentSnapshot,
  cancellationAtPeriodEnd,
  canAbandonUnstartedSubscription,
  recurringAuthorizationUrl,
  configuredIndefiniteTotalCount,
  parseRecurringPlanIds,
  recurringStatusFromProvider,
  validateRazorpayPlan,
  validateRazorpaySubscription,
} from '../supabase/functions/_shared/razorpayRecurringSubscriptions.mjs';
import { RECURRING_PLAN_CATALOG } from '../supabase/functions/_shared/recurringPlanCatalog.ts';

const ids = Object.fromEntries(RECURRING_PLAN_CATALOG.map((plan, i) => [`${plan.planKey}.${plan.interval}`, `plan_test${String(i + 1).padStart(3, '0')}`]));
assert.equal(configuredIndefiniteTotalCount(undefined), null, 'unknown provider semantics disable recurring checkout');
assert.equal(configuredIndefiniteTotalCount('12'), null, 'finite provider count cannot satisfy indefinite renewal');
assert.equal(configuredIndefiniteTotalCount('0'), 0, 'only explicitly verified provider unlimited semantics enable indefinite billing');
assert.deepEqual(parseRecurringPlanIds(JSON.stringify(ids), RECURRING_PLAN_CATALOG), ids);
assert.equal(parseRecurringPlanIds('{', RECURRING_PLAN_CATALOG), null, 'malformed mapping fails closed');
assert.equal(parseRecurringPlanIds({ ...ids, 'premium.annual': 'not_a_plan' }, RECURRING_PLAN_CATALOG), null, 'malformed plan id fails closed');
assert.equal(parseRecurringPlanIds({}, RECURRING_PLAN_CATALOG), null, 'partial map cannot enable recurring checkout');

const plan = RECURRING_PLAN_CATALOG.find((item) => item.planKey === 'standard' && item.interval === 'monthly');
const mappedPlan = { ...plan, providerPlanId: ids['standard.monthly'] };
assert.equal(validateRazorpayPlan({ id: mappedPlan.providerPlanId, amount: plan.amountPaise, currency: 'INR', period: 'monthly', interval: 1 }, mappedPlan), true);
assert.equal(validateRazorpayPlan({ id: mappedPlan.providerPlanId, amount: plan.amountPaise + 1, currency: 'INR', period: 'monthly', interval: 1 }, mappedPlan), false);
assert.equal(validateRazorpayPlan({ id: mappedPlan.providerPlanId, amount: plan.amountPaise, currency: 'USD', period: 'monthly', interval: 1 }, mappedPlan), false);
assert.equal(validateRazorpayPlan({ id: mappedPlan.providerPlanId, amount: plan.amountPaise, currency: 'INR', period: 'yearly', interval: 1 }, mappedPlan), false);

const owner = '11111111-1111-4111-8111-111111111111';
const consent = '22222222-2222-4222-8222-222222222222';
const requestKey = '33333333-3333-4333-8333-333333333333';
const snapshot = buildRecurringConsentSnapshot(plan);
assert.equal(snapshot.renewal, 'until_cancelled');
assert.equal(snapshot.cancellation, 'current_period_end');
assert.equal(snapshot.proration, 'none');
assert.equal(snapshot.refund, 'none');
assert.equal(snapshot.payment_failure_policy, 'razorpay_hosted_only_no_app_retry_or_grace');
const providerRequest = buildRazorpaySubscriptionRequest({ plan: mappedPlan, ownerId: owner, consentId: consent, requestKey, totalCount: configuredIndefiniteTotalCount('0') });
assert.equal(providerRequest.plan_id, mappedPlan.providerPlanId);
assert.equal(providerRequest.total_count, 0);
assert.equal(providerRequest.customer_notify, 1);
assert.equal(providerRequest.notes.consent_id, consent);
assert.equal(providerRequest.notes.workspace_owner, owner);
assert.equal(providerRequest.notes.request_key, requestKey);

const providerSub = {
  id: 'sub_test001', plan_id: mappedPlan.providerPlanId, total_count: 0,
  short_url: 'https://rzp.io/i/test-authorization', status: 'authenticated',
  current_start: 1797033600, current_end: 1799625600,
};
assert.equal(validateRazorpaySubscription(providerSub, mappedPlan), true);
assert.equal(validateRazorpaySubscription({ ...providerSub, total_count: 12 }, mappedPlan), false);
assert.equal(cancellationAtPeriodEnd(providerSub), new Date(providerSub.current_end * 1000).toISOString());
assert.throws(() => cancellationAtPeriodEnd({}), /RECURRING_BILLING_PERIOD_UNAVAILABLE/);
const fetchedWithoutUrl = { ...providerSub, short_url: null };
assert.equal(validateRazorpaySubscription(fetchedWithoutUrl, { ...mappedPlan, providerSubscriptionId: providerSub.id }), true);
assert.equal(recurringAuthorizationUrl(fetchedWithoutUrl), null);
assert.equal(recurringAuthorizationUrl(providerSub), providerSub.short_url);
assert.equal(recurringAuthorizationUrl({ short_url: 'http://rzp.io/i/example' }), null);
assert.equal(recurringAuthorizationUrl({ short_url: 'https://user@rzp.io/i/example' }), null);
assert.equal(validateRazorpaySubscription(fetchedWithoutUrl, { ...mappedPlan, providerSubscriptionId: 'sub_other' }), false);
const unstarted = { ...fetchedWithoutUrl, status: 'created', current_start: null, current_end: null, paid_count: 0 };
assert.equal(canAbandonUnstartedSubscription(unstarted), true);
assert.equal(canAbandonUnstartedSubscription(fetchedWithoutUrl), false);
assert.equal(canAbandonUnstartedSubscription({ ...unstarted, status: 'authenticated' }), false);
assert.equal(canAbandonUnstartedSubscription({ ...unstarted, paid_count: 1 }), false);
assert.equal(canAbandonUnstartedSubscription({ ...unstarted, current_end: providerSub.current_end }), false);
const publicStatus = recurringStatusFromProvider(fetchedWithoutUrl, { provider_plan_id: mappedPlan.providerPlanId, status: 'authenticated' });
assert.equal(publicStatus.status, 'authenticated');
assert.equal(publicStatus.cancel_at_cycle_end, false);

const migration = readFileSync('supabase/migrations/20261211120000_razorpay_subscription_customer_consent.sql', 'utf8');
assert.match(migration, /consented_by uuid not null/);
assert.match(migration, /consented_at timestamptz not null/);
assert.match(migration, /p_consented is distinct from true/);
assert.match(migration, /provider_plan_id<>p_provider_plan_id/);
assert.match(migration, /p_period_end is distinct from p_cancellation_effective_at/);
assert.match(migration, /grant execute on function public\.record_razorpay_subscription_consent[\s\S]*?to service_role/);
assert.match(migration, /enable row level security/);

const edge = readFileSync('supabase/functions/studioflow-subscriptions/index.ts', 'utf8');
assert.match(edge, /body\.action === "create_recurring_subscription"[\s\S]*?body\.consent !== true/);
assert.match(edge, /isTestMode[\s\S]*?SUBSCRIPTION_RECURRING_TEST_CHECKOUT_ENABLED/);
assert.match(edge, /complete_razorpay_subscription_creation/);
assert.match(edge, /cancel_at_cycle_end: 1/);
assert.match(edge, /abandonUnstarted && !canAbandonUnstartedSubscription\(providerSubscription\)/);
assert.match(edge, /abandonUnstarted \? \{ cancel_at_cycle_end: 0 \}/);
assert.match(edge, /consent.status === "failed" &&[\s\S]*?body.request_key === consentRequestKey/);
assert.match(edge, /record_razorpay_subscription_consent/);

const billing = readFileSync('src/components/OwnerPlanBilling.tsx', 'utf8');
assert.match(billing, /I authorize the recurring Test Mode subscription/);
assert.match(billing, /until cancelled/);
assert.match(billing, /current paid billing period/);
assert.match(billing, /recurring_cancel_at_period_end/);
assert.match(billing, /creation_failed_for_request === true\) \{\s*recurringRequestKey.current = null/);
assert.match(billing, /Cancel unstarted authorization/);

console.log('PASS: provider mapping, indefinite cadence, exact-price/currency/interval checks, persisted consent payload, cancel-at-period-end, and Test-Mode-only creation contracts.');
