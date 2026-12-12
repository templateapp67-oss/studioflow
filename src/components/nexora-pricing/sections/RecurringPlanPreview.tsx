import { useState } from "react";
import type { BillingInterval, PricingPlan } from "../../../lib/nexoraPricing";
import { formatNexoraMoney } from "../ui";
import {
  RECURRING_CHECKOUT_POLICY_APPROVED,
  RECURRING_MANDATE_TERMS_APPROVED,
  getRecurringPlan,
} from "../../../lib/recurringSubscription";

/**
 * Recurring consent UI is deliberately locked until renewal and mandate terms
 * are approved. Even when unlocked, the parent must provide a server-backed
 * authorization callback; client consent never creates entitlement.
 */
export function RecurringPlanPreview({
  plan,
  interval,
  onAuthorize,
}: {
  plan: PricingPlan;
  interval: BillingInterval;
  onAuthorize?: () => Promise<void> | void;
}) {
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const recurringPlan = getRecurringPlan(plan.id, interval);
  if (!recurringPlan) return null;

  const termsApproved = RECURRING_CHECKOUT_POLICY_APPROVED && RECURRING_MANDATE_TERMS_APPROVED;
  const authorizationReady = termsApproved && consent && typeof onAuthorize === "function" && !busy;
  const authorize = async () => {
    if (!authorizationReady || !onAuthorize) return;
    setBusy(true);
    setError("");
    try {
      await onAuthorize();
    } catch {
      setError("Razorpay authorization could not be started. Review the terms and retry.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="np-recurring-preview" aria-labelledby="np-recurring-title">
      <h3 id="np-recurring-title">Recurring plan details</h3>
      <p className="np-recurring-amount">
        ₹{formatNexoraMoney(recurringPlan.amountPaise / 100)} / {interval === "annual" ? "year" : "month"}
        <span> · INR · GST-inclusive published price</span>
      </p>
      <ul>
        {recurringPlan.featureHighlights.map((feature) => <li key={feature}>{feature}</li>)}
      </ul>
      <p>
        If recurring billing is enabled after approval, Razorpay-hosted authorization will show the
        supported mandate methods, applicable limits, and authorization terms before any mandate is
        created. Do not share card or UPI credentials with Nexora.
      </p>
      <fieldset className="np-recurring-consent" disabled={!termsApproved || busy}>
        <legend>Mandate consent</legend>
        <label>
          <input
            type="checkbox"
            checked={consent}
            onChange={(event) => setConsent(event.currentTarget.checked)}
          />
          I authorize recurring automatic debits only after I review the final Razorpay-hosted terms.
        </label>
        <button type="button" disabled={!authorizationReady} onClick={() => void authorize()}>
          {busy ? "Opening secure authorization…" : "Continue to Razorpay-hosted authorization"}
        </button>
      </fieldset>
      {error && <p role="alert" className="np-recurring-error">{error}</p>}
      <p className="np-recurring-pending" role="status">
        Renewal count, cancellation timing, and final mandate terms are still awaiting approval.
        This is a price preview only: consent cannot be submitted, no mandate is created, and no payment is taken.
      </p>
    </section>
  );
}
