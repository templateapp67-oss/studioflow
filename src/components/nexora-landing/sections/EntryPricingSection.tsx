import { useState } from 'react';
import { marketplaceSplitLabel, marketplaceCommissionPercent, marketplaceSalonPercent, ENTRY_PLANS, FREE_FOREVER_FEATURES, FREE_FOREVER_LIMITATIONS, MARKETPLACE_COMMISSION_MODEL, TRIAL_POLICY, entryPlanAuthPath, type EntryPlanId } from '../../../lib/nexoraPricing';
import { trackNexoraFunnel, trackNexoraMarketingEvent } from '../../../lib/nexoraFunnelTracking';
import { NEXORA_STAFF_SEAT_LIMITS } from '../../../lib/nexoraComparisonMatrix';
import { supabase } from '../../../lib/supabase';
import { MarketplacePartnerAgreement } from './MarketplacePartnerAgreement';

const free = ENTRY_PLANS[0];
const partner = MARKETPLACE_COMMISSION_MODEL;
const commission = partner.commissionBps / 100;

export function EntryPricingSection() {
  const [pending, setPending] = useState<EntryPlanId | null>(null);
  const [feedback, setFeedback] = useState<{ plan: EntryPlanId; message: string } | null>(null);

  async function continueWith(plan: EntryPlanId) {
    if (pending || plan === 'marketplace_partner') return;
    setPending(plan);
    setFeedback(null);
    if (plan === 'free') trackNexoraMarketingEvent('free_forever_click', { placement: 'pricing_entry_cards' });
    if (plan === 'trial') trackNexoraMarketingEvent('trial_start_click', { placement: 'pricing_entry_cards' });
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

      const result = await supabase.rpc('studioflow_activate_trial', { p_plan: TRIAL_POLICY.planId });

      if (result.error) throw result.error;
      if (plan === 'trial' && result.data?.success === true) {
        trackNexoraFunnel('form_completion', {
          form_type: 'trial_activation',
          plan_id: TRIAL_POLICY.planId,
          trial_days: TRIAL_POLICY.days,
          outcome: 'activated',
        });
        setFeedback({ plan, message: 'Your 14-day Standard trial is active. No automatic charge applies.' });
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
            <p>A separate ongoing ₹0 software entry option.</p>
            <ul>
              {FREE_FOREVER_FEATURES.map((feature) => <li key={feature.id}>{feature.label}</li>)}
              {FREE_FOREVER_LIMITATIONS.map((limitation) => <li key={limitation}>Not included: {limitation.toLowerCase()}</li>)}
            </ul>
            <p className="sl-entry-pricing__note">The Free Forever list above follows the approved Free plan contract. The separate 16-template free salon website offer has its own publishing conditions.</p>
            {action('free', 'Continue with Free Forever')}
          </article>
          <article className="sl-entry-pricing__card" id="entry-marketplace_partner" tabIndex={-1}>
            <h3>Nexora {partner.name} — Coming Soon</h3>
            <p className="sl-entry-pricing__price">₹{partner.fixedPricePaise / 100} subscription + {commission}% commission</p>
            <p>The planned {marketplaceSplitLabel} split applies only to eligible Marketplace Partner bookings if enrollment opens. It does not apply to direct bookings or B2B product purchases.</p>
            <p>Planned programme model — not currently available:</p>
            <ul>
              <li>No fixed subscription in the proposed model</li>
              <li>Eligible Marketplace Partner appointment bookings only</li>
              <li>Planned commission split: {marketplaceCommissionPercent}% NEXORA / {marketplaceSalonPercent}% salon</li>
              <li>No enrollment, commission collection, transfers or withdrawals until the programme opens</li>
            </ul>
            <MarketplacePartnerAgreement />
            <p>Coming Soon — enrollment, commission collection, transfers and withdrawals are not available.</p>
            <button type="button" className="sl-btn sl-btn--primary" disabled>Coming Soon</button>
          </article>
          <article className="sl-entry-pricing__card" id="entry-trial" tabIndex={-1}>
            <h3>{TRIAL_POLICY.days}-day Standard trial</h3>
            <p className="sl-entry-pricing__price">₹0</p>
            <ul>
              <li>No credit card required</li>
              <li>No automatic charge</li>
              <li>One-time trial for eligible salon workspaces</li>
              <li>{TRIAL_POLICY.days} days of Standard-plan access for eligible workspaces</li>
              <li>Up to {NEXORA_STAFF_SEAT_LIMITS.standard} active team seats, including the salon owner</li>
              <li>Other feature access follows the Standard plan comparison; provider and third-party usage charges may still apply</li>
              <li>Continue on Free Forever or choose a paid plan when the trial ends</li>
            </ul>
            {action('trial', 'Start 14-day Standard trial')}
          </article>
        </div>
      </div>
    </section>
  );
}
