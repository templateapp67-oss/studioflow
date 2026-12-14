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

/** Product terms approved; checkout stays gated on verified provider setup. */
export const RECURRING_CHECKOUT_POLICY_APPROVED = true as const;
export const RECURRING_MANDATE_TERMS_APPROVED = true as const;
