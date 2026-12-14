const PLAN_ID = /^plan_[A-Za-z0-9]+$/;
const SUBSCRIPTION_ID = /^sub_[A-Za-z0-9]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const RECURRING_DISCLOSURE_VERSION = 'nexora-recurring-terms-v1';
export function configuredIndefiniteTotalCount(raw) {
  // Razorpay's exact unlimited-cycle representation is account/API-version specific.
  // Require an explicitly verified deployment value; never assume a default.
  return raw === '0' ? 0 : null;
}

export function parseRecurringPlanIds(raw, catalog) {
  let value;
  try { value = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return null; }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const result = {};
  for (const plan of catalog) {
    const key = `${plan.planKey}.${plan.interval}`;
    const id = value[key];
    if (typeof id !== 'string' || !PLAN_ID.test(id)) return null;
    result[key] = id;
  }
  return result;
}

export function recurringPlanMappingKey(planKey, interval) {
  return `${planKey}.${interval}`;
}

export function validateRazorpayPlan(providerPlan, expected) {
  return Boolean(providerPlan && providerPlan.id === expected.providerPlanId &&
    providerPlan.currency === 'INR' &&
    providerPlan.amount === expected.amountPaise &&
    providerPlan.period === expected.providerInterval &&
    providerPlan.interval === 1);
}

export function buildRecurringConsentSnapshot(plan) {
  return {
    disclosure_version: RECURRING_DISCLOSURE_VERSION,
    plan_key: plan.planKey,
    interval: plan.interval,
    amount_paise: plan.amountPaise,
    currency: 'INR',
    renewal: 'until_cancelled',
    cancellation: 'current_period_end',
    proration: 'none',
    refund: 'none',
    payment_failure_policy: 'razorpay_hosted_only_no_app_retry_or_grace',
    authorization: 'razorpay_hosted_only',
    supported_methods: 'razorpay_account_methods_only',
  };
}

export function buildRazorpaySubscriptionRequest({ plan, ownerId, consentId, requestKey, totalCount }) {
  if (!plan || !UUID.test(ownerId || '') || !UUID.test(consentId || '') || !UUID.test(requestKey || '') ||
      !PLAN_ID.test(plan.providerPlanId || '') || totalCount !== 0) throw new Error('INVALID_RECURRING_SUBSCRIPTION_REQUEST');
  return {
    plan_id: plan.providerPlanId,
    total_count: totalCount,
    customer_notify: 1,
    notes: {
      purpose: 'nexora_recurring_test',
      workspace_owner: ownerId,
      consent_id: consentId,
      request_key: requestKey,
      plan_key: plan.planKey,
      billing_interval: plan.interval,
    },
  };
}

export function validateRazorpaySubscription(subscription, expected) {
  return Boolean(subscription && SUBSCRIPTION_ID.test(subscription.id || '') &&
    (!expected.providerSubscriptionId || subscription.id === expected.providerSubscriptionId) &&
    subscription.plan_id === expected.providerPlanId &&
    subscription.total_count === 0 &&
    ['created', 'authenticated', 'active', 'pending', 'halted', 'paused', 'resumed', 'cancelled', 'completed'].includes(subscription.status));
}

export function recurringAuthorizationUrl(subscription) {
  if (typeof subscription?.short_url !== 'string') return null;
  try {
    const url = new URL(subscription.short_url);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function canAbandonUnstartedSubscription(subscription) {
  return subscription?.status === 'created' &&
    subscription.current_end == null &&
    (subscription.paid_count == null || subscription.paid_count === 0);
}

export function recurringStatusFromProvider(subscription, consent) {
  if (!validateRazorpaySubscription(subscription, {
    providerPlanId: consent.provider_plan_id,
    providerSubscriptionId: consent.provider_subscription_id,
  })) throw new Error('RECURRING_SUBSCRIPTION_PROVIDER_MISMATCH');
  const start = Number(subscription.current_start);
  const end = Number(subscription.current_end);
  return {
    status: subscription.status,
    provider_status: subscription.status,
    billing_period_start: Number.isSafeInteger(start) && start > 0 ? new Date(start * 1000).toISOString() : null,
    billing_period_end: Number.isSafeInteger(end) && end > start ? new Date(end * 1000).toISOString() : null,
    cancel_at_cycle_end: subscription.has_scheduled_changes === true || consent.status === 'cancel_scheduled',
  };
}

export function cancellationAtPeriodEnd(subscription) {
  const end = Number(subscription?.current_end);
  if (!Number.isSafeInteger(end) || end <= 0) throw new Error('RECURRING_BILLING_PERIOD_UNAVAILABLE');
  return new Date(end * 1000).toISOString();
}
