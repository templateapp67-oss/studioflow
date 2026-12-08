import { useState } from 'react';
import { ENTRY_PLANS, MARKETPLACE_COMMISSION_MODEL, TRIAL_POLICY, entryPlanAuthPath, type EntryPlanId } from '../../../lib/nexoraPricing';
import { supabase } from '../../../lib/supabase';

const free = ENTRY_PLANS[0];
const partner = MARKETPLACE_COMMISSION_MODEL;
const commission = partner.commissionBps / 100;

const paymentRules = [
  ['Advance booking payment', '25%'],
  ['Remaining payment', '75%'],
  ['Nexora commission', `${commission}% of the eligible completed booking`],
  ['Salon owner’s advance share', '15% of the booking total'],
  ['Service completion', 'Customer OTP'],
  ['Owner payment QR', 'Available according to plan permissions'],
  ['Refunds', 'Automatically calculated according to the refund policy'],
  ['Settlement', 'Approved Razorpay Route schedule'],
  ['Commission ledger', 'Automatic'],
  ['Withdrawal', 'Eligible settled balance'],
  ['Booking receipt', 'Email and WhatsApp'],
] as const;

export function EntryPricingSection() {
  const [pending, setPending] = useState<EntryPlanId | null>(null);
  const [feedback, setFeedback] = useState<{ plan: EntryPlanId; message: string } | null>(null);

  async function continueWith(plan: EntryPlanId) {
    if (pending) return;
    setPending(plan);
    setFeedback(null);
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (!data.session) {
        window.location.assign(entryPlanAuthPath(plan));
        return;
      }

      if (plan === 'free') {
        const billing = await supabase.rpc('studioflow_owner_billing');
        if (billing.error || !billing.data) throw billing.error ?? new Error('Billing unavailable');
        window.location.assign('/');
        return;
      }

      const result = plan === 'trial'
        ? await supabase.rpc('studioflow_activate_trial', { p_plan: TRIAL_POLICY.planId })
        : await supabase.rpc('studioflow_request_marketplace_partner');

      if (result.error) throw result.error;
      if (plan === 'trial' && result.data?.success === true) {
        setFeedback({ plan, message: 'Your 14-day Standard trial is active. No automatic charge applies.' });
      } else if (plan === 'marketplace_partner' && result.data?.status === 'pending_review') {
        setFeedback({ plan, message: 'Your Marketplace Partner application is pending review. Booking commission starts only after activation.' });
      } else {
        throw new Error('Unexpected plan response');
      }
    } catch (error) {
      const reason = error && typeof error === 'object' && 'message' in error ? error.message : '';
      const message = reason === 'TRIAL_NOT_ELIGIBLE'
        ? 'This workspace is not eligible for a new trial. Check your current plan in My Plan & Billing.'
        : reason === 'WORKSPACE_ACCESS_DENIED' || reason === 'WORKSPACE_NOT_FOUND'
          ? 'Sign in with your salon owner account and finish setting up your workspace.'
          : 'Could not continue with this plan. Please try again.';
      setFeedback({ plan, message });
    } finally {
      setPending(null);
    }
  }

  function action(plan: EntryPlanId, label: string) {
    return (
      <>
        <button type="button" className="sl-btn sl-btn--primary" disabled={pending !== null} onClick={() => void continueWith(plan)}>
          {pending === plan ? 'Please wait…' : label}
        </button>
        {feedback?.plan === plan && <p role="status">{feedback.message}</p>}
      </>
    );
  }

  return (
    <section className="sl-section sl-entry-pricing" aria-labelledby="sl-entry-pricing-title">
      <div className="sl-container">
        <h2 id="sl-entry-pricing-title">Free, trial and marketplace options</h2>
        <div className="sl-entry-pricing__grid">
          <article className="sl-entry-pricing__card" id="entry-free" tabIndex={-1}>
            <h3>{free.name}</h3>
            <p className="sl-entry-pricing__price">₹{free.fixedPricePaise / 100}</p>
            <p>Basic digital presence for your salon.</p>
            <ul>
              <li>Basic business profile</li>
              <li>Marketplace listing</li>
              <li>Limited service catalogue</li>
              <li>Basic booking enquiries</li>
              <li>Customer reviews</li>
            </ul>
            {action('free', 'Continue with Free Forever')}
          </article>
          <article className="sl-entry-pricing__card" id="entry-marketplace_partner" tabIndex={-1}>
            <h3>Nexora {partner.name}</h3>
            <p className="sl-entry-pricing__price">₹{partner.fixedPricePaise / 100} subscription + {commission}% commission</p>
            <p>Commission applies to eligible completed marketplace bookings. Direct bookings on paid subscription plans carry 0% Nexora commission.</p>
            <ul>
              <li>No fixed subscription</li>
              <li>Business profile and marketplace listing</li>
              <li>Marketplace bookings</li>
              <li>Online payments</li>
              <li>Essential salon management</li>
            </ul>
            <details>
              <summary>Payment example and plan rules</summary>
              <h4>₹1,000 booking example</h4>
              <p>The ₹250 advance splits into ₹100 Nexora commission and ₹150 for the salon. The remaining service payment is ₹750.</p>
              <p><strong>Salon earnings: ₹900</strong> before applicable processing charges and taxes.</p>
              <dl className="sl-entry-pricing__rules">
                {paymentRules.map(([rule, value]) => (
                  <div key={rule}><dt>{rule}</dt><dd>{value}</dd></div>
                ))}
              </dl>
              <p>Any applicable marketplace acquisition fees are disclosed separately.</p>
            </details>
            <p>Applications are reviewed before any booking commission is activated.</p>
            {action('marketplace_partner', 'Apply for Marketplace Partner')}
          </article>
          <article className="sl-entry-pricing__card" id="entry-trial" tabIndex={-1}>
            <h3>{TRIAL_POLICY.days}-day Standard trial</h3>
            <p className="sl-entry-pricing__price">₹0</p>
            <ul>
              <li>No credit card required</li>
              <li>No automatic charge</li>
              <li>{TRIAL_POLICY.days} days of Standard access, subject to usage limits</li>
              <li>Continue on Free Forever or choose a paid plan when the trial ends</li>
            </ul>
            {action('trial', 'Start 14-day Standard trial')}
          </article>
        </div>
      </div>
    </section>
  );
}
