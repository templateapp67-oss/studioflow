import { useState } from "react";
import type { BillingInterval, PricingPlan } from "../../../lib/nexoraPricing";
import { formatNexoraMoney } from "../ui";
import {
  RECURRING_CHECKOUT_POLICY_APPROVED,
  RECURRING_MANDATE_TERMS_APPROVED,
  getRecurringPlan,
} from "../../../lib/recurringSubscription";

/** Preview only unless the parent provides a verified server-backed Test Mode flow. */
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
  const providerFlowReady = termsApproved && typeof onAuthorize === "function";
  const authorizationReady = providerFlowReady && consent && !busy;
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
        This plan renews automatically with no fixed cycle count until cancelled. A cancellation
        request takes effect at the end of the current paid billing period; access continues through
        that period. No mid-cycle proration or refund is offered. Payment-failure retry and grace
        suspension are not automated by the app; authorization and any supported retry handling stay
        with Razorpay-hosted mandate flows. UPI AutoPay, card, and other methods are shown only when
        supported by Razorpay for this account.
      </p>
      <fieldset className="np-recurring-consent" disabled={!providerFlowReady || busy}>
        <legend>Mandate consent</legend>
        <label>
          <input
            type="checkbox"
            checked={consent}
            onChange={(event) => setConsent(event.currentTarget.checked)}
          />
          I agree to the recurring automatic debit and cancellation terms above and will review the
          final mandate authorization in Razorpay.
        </label>
        <button type="button" disabled={!authorizationReady} onClick={() => void authorize()}>
          {busy ? "Opening secure authorization…" : "Continue to Razorpay-hosted authorization"}
        </button>
      </fieldset>
      {error && <p role="alert" className="np-recurring-error">{error}</p>}
      <p className="np-recurring-pending" role="status">
        Provider plan mapping and Test Mode authorization are not configured here. This is a price
        preview only: the checkbox is disabled, no consent is recorded, no mandate is created, and no payment is taken.
      </p>
    </section>
  );
}
