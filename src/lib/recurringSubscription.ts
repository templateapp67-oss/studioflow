export {
  DEFAULT_RECURRING_RETRY_POLICY,
  RECURRING_PLAN_CATALOG,
  getRecurringPlan,
  isRecurringInterval,
  isRecurringPlanKey,
  recurringCheckoutBlockReason,
  transitionRecurringState,
  validateProviderPlanMapping,
  validateRetryPolicy,
} from "../../supabase/functions/_shared/recurringPlanCatalog";
export type {
  RecurringBillingInterval,
  RecurringCheckoutBlock,
  RecurringCheckoutGate,
  RecurringLifecycleEvent,
  RecurringPlan,
  RecurringPlanKey,
  RecurringProviderInterval,
  RecurringSubscriptionState,
  RetryPolicy,
} from "../../supabase/functions/_shared/recurringPlanCatalog";

/** Renewal-count, Razorpay plan mapping, and mandate terms need approval. */
export const RECURRING_CHECKOUT_POLICY_APPROVED = false as const;
export const RECURRING_MANDATE_TERMS_APPROVED = false as const;
