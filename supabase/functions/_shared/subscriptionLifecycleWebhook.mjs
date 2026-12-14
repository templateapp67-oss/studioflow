const SUBSCRIPTION_ID = /^sub_[A-Za-z0-9]+$/;
const PLAN_ID = /^plan_[A-Za-z0-9]+$/;
const PAYMENT_ID = /^pay_[A-Za-z0-9]+$/;
const LIFECYCLE_EVENTS = new Set([
  'subscription.activated', 'subscription.charged', 'subscription.halted',
  'subscription.cancelled', 'subscription.pending', 'subscription.completed',
  'subscription.authenticated', 'subscription.paused', 'subscription.resumed',
  'subscription.updated',
]);
const ALLOWED_STATUSES = new Set([
  'created', 'authenticated', 'active', 'pending', 'halted', 'paused',
  'cancelled', 'completed',
]);

/** Verify canonical subscription state, update its monotonic mapping, and route charges. */
export async function processSubscriptionLifecycleWebhook({
  body,
  environment,
  provider,
  rpc,
  processCharge,
}) {
  const eventType = String(body?.event || '');
  const subscriptionPayload = body?.payload?.subscription?.entity;
  const subscriptionId = subscriptionPayload?.id;
  if (!SUBSCRIPTION_ID.test(typeof subscriptionId === 'string' ? subscriptionId : '')) {
    throw new Error('INVALID_SUBSCRIPTION_WEBHOOK');
  }

  const subscription = await provider(
    `subscriptions/${encodeURIComponent(subscriptionId)}`,
  );
  if (
    subscription?.id !== subscriptionId || typeof subscription.plan_id !== 'string' ||
    !PLAN_ID.test(subscription.plan_id)
  ) {
    throw new Error('RAZORPAY_SUBSCRIPTION_NOT_VERIFIED');
  }
  const { data: mapping, error: mappingError } = await rpc(
    'get_razorpay_subscription_mapping',
    {
      p_environment: environment,
      p_provider_subscription_id: subscription.id,
    },
  );
  if (mappingError) throw new Error('SUBSCRIPTION_MAPPING_LOOKUP_FAILED');
  if (
    !mapping || mapping.provider_subscription_id !== subscription.id ||
    mapping.provider_plan_id !== subscription.plan_id ||
    mapping.environment !== environment
  ) {
    throw new Error('SUBSCRIPTION_MAPPING_NOT_FOUND_OR_MISMATCHED');
  }

  const updatedAtSeconds = Number(subscription.updated_at);
  if (
    !LIFECYCLE_EVENTS.has(eventType) || !Number.isSafeInteger(updatedAtSeconds) ||
    updatedAtSeconds <= 0
  ) {
    throw new Error('SUBSCRIPTION_PROVIDER_TIMESTAMP_OR_EVENT_INVALID');
  }
  const providerStatus = String(subscription.status || '');
  const status = providerStatus === 'resumed' ? 'active' : providerStatus;
  if (!ALLOWED_STATUSES.has(status)) {
    throw new Error('SUBSCRIPTION_PROVIDER_STATUS_INVALID');
  }
  const periodStartSeconds = Number(subscription.current_start);
  const periodEndSeconds = Number(subscription.current_end);
  const periodStart = Number.isSafeInteger(periodStartSeconds) && periodStartSeconds > 0
    ? new Date(periodStartSeconds * 1000).toISOString()
    : null;
  const periodEnd = Number.isSafeInteger(periodEndSeconds) && periodEndSeconds > periodStartSeconds
    ? new Date(periodEndSeconds * 1000).toISOString()
    : null;
  const { error: syncError } = await rpc('sync_razorpay_subscription_mapping', {
    p_environment: environment,
    p_provider_subscription_id: subscription.id,
    p_provider_plan_id: subscription.plan_id,
    p_status: status,
    p_provider_updated_at: new Date(updatedAtSeconds * 1000).toISOString(),
  });
  if (syncError) throw new Error('SUBSCRIPTION_MAPPING_SYNC_FAILED');
  if (environment === 'test') {
    const { error: consentSyncError } = await rpc('sync_razorpay_subscription_consent', {
      p_environment: environment,
      p_provider_subscription_id: subscription.id,
      p_provider_plan_id: subscription.plan_id,
      p_provider_status: providerStatus,
      p_period_start: periodStart,
      p_period_end: periodEnd,
      p_cancel_at_period_end: subscription.has_scheduled_changes === true,
    });
    if (consentSyncError) throw new Error('SUBSCRIPTION_CONSENT_SYNC_FAILED');
  }

  if (eventType === 'subscription.charged') {
    const paymentId = body?.payload?.payment?.entity?.id;
    if (typeof paymentId !== 'string' || !PAYMENT_ID.test(paymentId)) {
      throw new Error('INVALID_SUBSCRIPTION_CHARGE_PAYMENT');
    }
    return await processCharge(subscription.id, paymentId);
  }
  if (eventType === 'subscription.activated' || eventType === 'subscription.authenticated') {
    return { subscription_status: status, subscription_activated: false };
  }
  return { subscription_status: status, mapping_synced: true };
}
