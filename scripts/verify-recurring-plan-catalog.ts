import assert from "node:assert/strict";
import {
  DEFAULT_RECURRING_RETRY_POLICY,
  RECURRING_PLAN_CATALOG,
  recurringCheckoutBlockReason,
  transitionRecurringState,
  validateProviderPlanMapping,
  validateRetryPolicy,
} from "../supabase/functions/_shared/recurringPlanCatalog";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PLAN_PRICE_PAISE, PRICING_PLANS } from "../src/lib/nexoraPricing";
import { RecurringPlanPreview } from "../src/components/nexora-pricing/sections/RecurringPlanPreview";

assert.equal(RECURRING_PLAN_CATALOG.length, 8, "four published plans × monthly and annual intervals");
for (const plan of RECURRING_PLAN_CATALOG) {
  const expected = PLAN_PRICE_PAISE[plan.planKey][plan.interval];
  assert.equal(plan.amountPaise, expected, `${plan.planKey}/${plan.interval} must match published INR pricing`);
  assert.equal(plan.currency, "INR");
  assert.equal(plan.intervalCount, 1);
  assert.equal(plan.renewalCycle, "until_cancelled");
  assert.equal(plan.cancellationEffective, "current_period_end");
  assert.equal(plan.providerPlanId, null, "no unconfigured provider plan ID is invented");
  assert.ok(plan.featureHighlights.length > 0);
}

const annualStandard = RECURRING_PLAN_CATALOG.find((plan) => plan.planKey === "standard" && plan.interval === "annual")!;
const renderedPreview = renderToStaticMarkup(createElement(RecurringPlanPreview, {
  plan: PRICING_PLANS.find((plan) => plan.id === "standard")!,
  interval: "annual",
}));
assert.ok(renderedPreview.includes("Recurring plan details"));
assert.ok(renderedPreview.includes(`₹${(annualStandard.amountPaise / 100).toLocaleString("en-IN")}`));
assert.ok(renderedPreview.includes("Razorpay-hosted authorization"));
assert.ok(renderedPreview.includes("no fixed cycle count until cancelled"));
assert.ok(renderedPreview.includes("end of the current paid billing period"));
assert.ok(renderedPreview.includes("Payment-failure retry and grace suspension are not automated"));
assert.ok(renderedPreview.includes("no consent is recorded"));
assert.ok(renderedPreview.includes("no mandate is created"));
assert.ok(renderedPreview.includes("type=\"checkbox\""));
assert.match(renderedPreview, /<fieldset[^>]*disabled/);
assert.match(renderedPreview, /<button type="button" disabled="">Continue to Razorpay-hosted authorization<\/button>/);

const standardMonthly = RECURRING_PLAN_CATALOG.find((plan) => plan.planKey === "standard" && plan.interval === "monthly")!;
assert.equal(validateProviderPlanMapping({
  providerPlanId: "plan_test123",
  amountPaise: standardMonthly.amountPaise,
  currency: "INR",
  interval: "monthly",
}, standardMonthly), true);
assert.equal(validateProviderPlanMapping({
  providerPlanId: "plan_test123",
  amountPaise: standardMonthly.amountPaise + 1,
  currency: "INR",
  interval: "monthly",
}, standardMonthly), false, "client/provider amount mismatch fails closed");
assert.equal(validateProviderPlanMapping({
  providerPlanId: "plan_test123",
  amountPaise: standardMonthly.amountPaise,
  currency: "USD",
  interval: "monthly",
}, standardMonthly), false, "non-INR mappings fail closed");

assert.equal(DEFAULT_RECURRING_RETRY_POLICY.authorization, "razorpay_hosted_only");
assert.equal(DEFAULT_RECURRING_RETRY_POLICY.appRetriesEnabled, false);
assert.equal(DEFAULT_RECURRING_RETRY_POLICY.appGraceEnforcementEnabled, false);
assert.ok(validateRetryPolicy(DEFAULT_RECURRING_RETRY_POLICY));
assert.equal(validateRetryPolicy({
  authorization: "razorpay_hosted_only",
  appRetriesEnabled: true,
  appGraceEnforcementEnabled: false,
}), null, "application retries remain explicitly disabled");
assert.equal(validateRetryPolicy({
  authorization: "razorpay_hosted_only",
  appRetriesEnabled: false,
  appGraceEnforcementEnabled: true,
}), null, "application grace enforcement remains explicitly disabled");

const approvedTestGate = {
  testMode: true,
  recurringCheckoutEnabled: true,
  renewalPolicyApproved: true,
  mandatePolicyApproved: true,
  providerPlanMapped: true,
  totalCount: 12,
  explicitConsent: true,
};
assert.equal(recurringCheckoutBlockReason({ ...approvedTestGate, renewalPolicyApproved: false }), "RENEWAL_POLICY_PENDING");
assert.equal(recurringCheckoutBlockReason({ ...approvedTestGate, mandatePolicyApproved: false }), "MANDATE_POLICY_PENDING");
assert.equal(recurringCheckoutBlockReason({ ...approvedTestGate, totalCount: null }), "RENEWAL_COUNT_UNCONFIGURED");
assert.equal(recurringCheckoutBlockReason({ ...approvedTestGate, explicitConsent: false }), "CONSENT_REQUIRED");
assert.equal(recurringCheckoutBlockReason({ ...approvedTestGate, testMode: false }), "TEST_MODE_ONLY");
assert.equal(recurringCheckoutBlockReason(approvedTestGate), null, "fully approved Test Mode configuration can pass the pure gate");

assert.equal(transitionRecurringState("pending_mandate", "subscription.authenticated"), "authenticated");
assert.equal(transitionRecurringState("authenticated", "subscription.activated"), "active");
assert.equal(transitionRecurringState("active", "subscription.pending"), "renewal_due");
assert.equal(transitionRecurringState("renewal_due", "payment.failed"), "renewal_due", "failed payment alone cannot suspend paid entitlement");
assert.equal(transitionRecurringState("renewal_due", "grace.expired"), "renewal_due", "application grace enforcement remains disabled");
assert.equal(transitionRecurringState("paused", "subscription.resumed"), "active");
assert.equal(transitionRecurringState("active", "subscription.cancelled"), "cancelled");
assert.equal(transitionRecurringState("cancelled", "subscription.resumed"), "cancelled", "terminal states cannot be reactivated by stale events");

console.log("PASS: 8 INR plan/interval entries match published prices; server mapping validation, retry/grace defaults, checkout approval/consent gates, and lifecycle transitions are covered.");
