const SUBSCRIPTION_ID = /^sub_[A-Za-z0-9]+$/;
const PLAN_ID = /^plan_[A-Za-z0-9]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAPPING_STATUSES = new Set([
  'created', 'authenticated', 'active', 'pending', 'halted', 'paused',
  'resumed', 'cancelled', 'completed',
]);

/**
 * Provision an existing Razorpay subscription into the private commercial
 * ledger. Caller must authenticate an app administrator first. Provider
 * objects are fetched by the server; caller-supplied amount/plan metadata is
 * never used. No payment or entitlement is created by this operation.
 */
export async function provisionRazorpaySubscriptionMapping({
  mode,
  providerSubscriptionId,
  ownerId,
  planVersionId,
  policyVersionId,
  provider,
  registerMapping,
}) {
  if (
    !['live', 'test'].includes(mode) ||
    !SUBSCRIPTION_ID.test(providerSubscriptionId || '') ||
    !UUID.test(ownerId || '') ||
    !UUID.test(planVersionId || '') ||
    !UUID.test(policyVersionId || '') ||
    typeof provider !== 'function' || typeof registerMapping !== 'function'
  ) {
    throw new Error('INVALID_RAZORPAY_SUBSCRIPTION_MAPPING_REQUEST');
  }

  const subscription = await provider(
    `subscriptions/${encodeURIComponent(providerSubscriptionId)}`,
  );
  if (
    !subscription || subscription.id !== providerSubscriptionId ||
    !PLAN_ID.test(subscription.plan_id || '') ||
    !MAPPING_STATUSES.has(subscription.status)
  ) {
    throw new Error('RAZORPAY_SUBSCRIPTION_PROVIDER_MISMATCH');
  }

  const providerPlan = await provider(
    `plans/${encodeURIComponent(subscription.plan_id)}`,
  );
  if (
    !providerPlan || providerPlan.id !== subscription.plan_id ||
    !Number.isSafeInteger(providerPlan.amount) || providerPlan.amount <= 0 ||
    providerPlan.currency !== 'INR'
  ) {
    throw new Error('RAZORPAY_SUBSCRIPTION_PLAN_PROVIDER_MISMATCH');
  }

  const { data, error } = await registerMapping({
    p_environment: mode,
    p_provider_subscription_id: subscription.id,
    p_provider_plan_id: subscription.plan_id,
    p_owner_id: ownerId,
    p_plan_version_id: planVersionId,
    p_policy_version_id: policyVersionId,
    p_provider_plan_amount_paise: providerPlan.amount,
    p_provider_plan_currency: providerPlan.currency,
  });
  if (error?.code === 'P0001') {
    throw new Error('RAZORPAY_SUBSCRIPTION_MAPPING_REJECTED');
  }
  if (error || !data || data.provider_subscription_id !== subscription.id ||
      data.provider_plan_id !== subscription.plan_id || data.owner_id !== ownerId) {
    throw new Error('RAZORPAY_SUBSCRIPTION_MAPPING_REGISTRATION_FAILED');
  }

  return {
    provider_subscription_id: subscription.id,
    provider_plan_id: subscription.plan_id,
    status: subscription.status,
    environment: mode,
    provisioned: true,
  };
}
