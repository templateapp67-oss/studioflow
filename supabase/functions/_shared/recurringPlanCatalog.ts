export type RecurringPlanKey = "lite" | "grow" | "standard" | "premium";
export type RecurringBillingInterval = "monthly" | "annual";
export type RecurringProviderInterval = "monthly" | "yearly";

export interface RecurringPlan {
  planKey: RecurringPlanKey;
  interval: RecurringBillingInterval;
  providerInterval: RecurringProviderInterval;
  intervalCount: 1;
  amountPaise: number;
  currency: "INR";
  displayName: string;
  featureHighlights: readonly string[];
  providerPlanId: null;
}

// Mirror the existing published INR price catalog. The verifier compares every
// amount against src/lib/nexoraPricing.ts so these server-authoritative values
// cannot drift silently. Provider plan IDs remain deliberately unconfigured.
const PLAN_DEFINITIONS = [
  {
    planKey: "lite",
    displayName: "Lite",
    featureHighlights: ["Published salon website", "Online booking", "Customer records", "Owner-side POS", "Basic reports"],
    monthlyPaise: 83229,
    annualPaise: 799000,
  },
  {
    planKey: "grow",
    displayName: "Grow",
    featureHighlights: ["Everything in Lite", "Staff profiles and scheduling", "CRM and reminders", "Inventory tools", "Customer and revenue reports"],
    monthlyPaise: 166556,
    annualPaise: 1499000,
  },
  {
    planKey: "standard",
    displayName: "Standard",
    featureHighlights: ["Everything in Grow", "WhatsApp Business API", "Attendance", "Campaigns and retention", "Advanced permissions and analytics"],
    monthlyPaise: 297500,
    annualPaise: 2499000,
  },
  {
    planKey: "premium",
    displayName: "Premium",
    featureHighlights: ["Everything in Standard", "Multi-branch operations", "All approved catalogued features", "Support levels remain unconfigured"],
    monthlyPaise: 694306,
    annualPaise: 4999000,
  },
] as const;

export const RECURRING_PLAN_CATALOG: readonly RecurringPlan[] = Object.freeze(
  PLAN_DEFINITIONS.flatMap((plan) => [
    {
      planKey: plan.planKey,
      interval: "monthly" as const,
      providerInterval: "monthly" as const,
      intervalCount: 1 as const,
      amountPaise: plan.monthlyPaise,
      currency: "INR" as const,
      displayName: plan.displayName,
      featureHighlights: plan.featureHighlights,
      providerPlanId: null,
    },
    {
      planKey: plan.planKey,
      interval: "annual" as const,
      providerInterval: "yearly" as const,
      intervalCount: 1 as const,
      amountPaise: plan.annualPaise,
      currency: "INR" as const,
      displayName: plan.displayName,
      featureHighlights: plan.featureHighlights,
      providerPlanId: null,
    },
  ]),
);

export function getRecurringPlan(
  planKey: unknown,
  interval: unknown,
): RecurringPlan | null {
  if (!isRecurringPlanKey(planKey) || !isRecurringInterval(interval)) return null;
  return RECURRING_PLAN_CATALOG.find(
    (plan) => plan.planKey === planKey && plan.interval === interval,
  ) ?? null;
}

export function isRecurringPlanKey(value: unknown): value is RecurringPlanKey {
  return typeof value === "string" &&
    PLAN_DEFINITIONS.some((plan) => plan.planKey === value);
}

export function isRecurringInterval(value: unknown): value is RecurringBillingInterval {
  return value === "monthly" || value === "annual";
}

export interface RetryPolicy {
  /** Retry timing is delegated to Razorpay; these offsets describe app grace checkpoints only. */
  providerRetryOffsetsDays: readonly number[];
  graceDays: number;
  retainPaidEntitlementDuringGrace: true;
  afterGrace: "pause";
}

// Conservative and configurable: the app never issues a payment retry itself.
// Razorpay controls mandate retries; we retain paid access for one week while a
// failed renewal is recovered, then pause access unless a verified event clears it.
export const DEFAULT_RECURRING_RETRY_POLICY: RetryPolicy = Object.freeze({
  providerRetryOffsetsDays: Object.freeze([1, 3, 5]),
  graceDays: 7,
  retainPaidEntitlementDuringGrace: true,
  afterGrace: "pause",
});

export function validateRetryPolicy(value: Partial<RetryPolicy>): RetryPolicy | null {
  const offsets = value.providerRetryOffsetsDays;
  const graceDays = value.graceDays;
  if (!Array.isArray(offsets) || offsets.length < 1 || offsets.length > 5 ||
      !offsets.every((day) => Number.isInteger(day) && day >= 1 && day <= 14) ||
      offsets.some((day, index) => index > 0 && day <= offsets[index - 1]) ||
      !Number.isInteger(graceDays) || graceDays! < offsets[offsets.length - 1] || graceDays! > 30 ||
      value.retainPaidEntitlementDuringGrace !== true || value.afterGrace !== "pause") {
    return null;
  }
  return {
    providerRetryOffsetsDays: [...offsets],
    graceDays: graceDays!,
    retainPaidEntitlementDuringGrace: true,
    afterGrace: "pause",
  };
}

export type RecurringSubscriptionState =
  | "pending_mandate"
  | "authenticated"
  | "active"
  | "renewal_due"
  | "grace"
  | "retry_pending"
  | "paused"
  | "halted"
  | "cancelled"
  | "expired"
  | "completed";

export type RecurringLifecycleEvent =
  | "subscription.created"
  | "subscription.authenticated"
  | "subscription.activated"
  | "subscription.charged"
  | "subscription.pending"
  | "subscription.halted"
  | "subscription.paused"
  | "subscription.resumed"
  | "subscription.cancelled"
  | "subscription.completed"
  | "subscription.expired"
  | "payment.failed"
  | "grace.expired";

const TERMINAL_STATES = new Set<RecurringSubscriptionState>([
  "cancelled",
  "expired",
  "completed",
]);

export function transitionRecurringState(
  current: RecurringSubscriptionState,
  event: RecurringLifecycleEvent,
): RecurringSubscriptionState {
  if (TERMINAL_STATES.has(current)) return current;
  switch (event) {
    case "subscription.created": return current === "pending_mandate" ? current : "pending_mandate";
    case "subscription.authenticated": return "authenticated";
    case "subscription.activated":
    case "subscription.charged":
    case "subscription.resumed": return "active";
    case "subscription.pending": return current === "active" ? "renewal_due" : "pending_mandate";
    case "payment.failed": return "grace";
    case "grace.expired": return "paused";
    case "subscription.paused": return "paused";
    case "subscription.halted": return "halted";
    case "subscription.cancelled": return "cancelled";
    case "subscription.expired": return "expired";
    case "subscription.completed": return "completed";
    default: return current;
  }
}

export interface RecurringCheckoutGate {
  testMode: boolean;
  recurringCheckoutEnabled: boolean;
  renewalPolicyApproved: boolean;
  mandatePolicyApproved: boolean;
  providerPlanMapped: boolean;
  totalCount: number | null;
  explicitConsent: boolean;
}

export type RecurringCheckoutBlock =
  | "TEST_MODE_ONLY"
  | "RECURRING_CHECKOUT_DISABLED"
  | "RENEWAL_POLICY_PENDING"
  | "MANDATE_POLICY_PENDING"
  | "PROVIDER_PLAN_UNMAPPED"
  | "RENEWAL_COUNT_UNCONFIGURED"
  | "CONSENT_REQUIRED";

export function recurringCheckoutBlockReason(
  gate: RecurringCheckoutGate,
): RecurringCheckoutBlock | null {
  if (!gate.testMode) return "TEST_MODE_ONLY";
  if (!gate.recurringCheckoutEnabled) return "RECURRING_CHECKOUT_DISABLED";
  if (!gate.renewalPolicyApproved) return "RENEWAL_POLICY_PENDING";
  if (!gate.mandatePolicyApproved) return "MANDATE_POLICY_PENDING";
  if (!gate.providerPlanMapped) return "PROVIDER_PLAN_UNMAPPED";
  if (!Number.isInteger(gate.totalCount) || gate.totalCount! < 1 || gate.totalCount! > 120) {
    return "RENEWAL_COUNT_UNCONFIGURED";
  }
  if (!gate.explicitConsent) return "CONSENT_REQUIRED";
  return null;
}

export function validateProviderPlanMapping(input: {
  providerPlanId: unknown;
  amountPaise: unknown;
  currency: unknown;
  interval: unknown;
}, plan: RecurringPlan): boolean {
  return typeof input.providerPlanId === "string" &&
    /^plan_[A-Za-z0-9]+$/.test(input.providerPlanId) &&
    input.amountPaise === plan.amountPaise &&
    input.currency === "INR" &&
    input.interval === plan.providerInterval;
}
