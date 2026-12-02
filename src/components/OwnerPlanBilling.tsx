import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { ENTRY_PLANS, PLAN_PRICE_PAISE, PRICING_PLANS, TRIAL_POLICY, type BillingInterval } from '../lib/nexoraPricing';
import { formatNexoraMoney } from './nexora-pricing/ui';

type ServiceState =
  | { state: 'checking' }
  | { state: 'ready'; configured: boolean; stagingSafe: boolean; checkoutEnabled: boolean }
  | { state: 'error'; message: string };

const ADDITIONAL_STAFF: Record<string, number> = {
  lite: 0,
  grow: 3,
  standard: 8,
  premium: 25,
};

/** Use the current in-memory Supabase session; never request a copied JWT. */
export function OwnerPlanBilling() {
  const [interval, setBillingInterval] = useState<BillingInterval>('annual');
  const [service, setService] = useState<ServiceState>({ state: 'checking' });

  useEffect(() => {
    let active = true;

    const checkService = async () => {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const session = sessionData?.session;
      if (sessionError || !session?.access_token) {
        if (active) setService({ state: 'error', message: 'Sign in again to check your billing service.' });
        return;
      }

      const { data, error } = await supabase.functions.invoke('studioflow-subscriptions', {
        body: { action: 'status' },
        headers: { Authorization: `Bearer ${session.access_token}` },
      });

      if (error || !data?.success) {
        if (active) setService({ state: 'error', message: 'The subscription service could not verify this session. No payment was started.' });
        return;
      }

      if (active) {
        setService({
          state: 'ready',
          configured: data.configured === true,
          stagingSafe: data.staging_safe === true,
          checkoutEnabled: data.checkout_enabled === true,
        });
      }
    };

    void checkService().catch(() => {
      if (active) setService({ state: 'error', message: 'The subscription service is temporarily unavailable. No payment was started.' });
    });

    return () => { active = false; };
  }, []);

  return <div className="stack">
    <section className="workspace-card">
      <p className="eyebrow">Subscription &amp; billing</p>
      <h2>Your subscription</h2>
      {service.state === 'checking' && <p role="status">Verifying your signed-in owner session…</p>}
      {service.state === 'error' && <p role="status">{service.message}</p>}
      {service.state === 'ready' && (
        <div role="status" aria-live="polite">
          <p>{service.configured ? 'Razorpay Test Mode credentials are configured.' : 'Razorpay Test Mode credentials are not fully configured.'}</p>
          <p>{service.stagingSafe ? 'A separate staging database is configured.' : 'A separate staging database and its server-only key are not configured. Subscription checkout remains disabled.'}</p>
          <p>{service.checkoutEnabled ? 'Test checkout is enabled for the isolated staging environment.' : 'Checkout is disabled. No payment has been started.'}</p>
        </div>
      )}
      <p className="muted">The live subscription ledger, renewal state and invoice history are not yet connected to this view. Your existing salon data and booking payments remain separate.</p>
      <a href="/pricing#comparison" className="secondary-action">Compare all features</a>
    </section>

    <section className="workspace-card" aria-label="Compare subscription plans">
      <h2>Compare plans</h2>
      <div role="group" aria-label="Billing interval" className="flex flex-wrap gap-2 my-4">
        <button type="button" className={interval === 'monthly' ? 'primary-action' : 'secondary-action'} aria-pressed={interval === 'monthly'} onClick={() => setBillingInterval('monthly')}>Monthly</button>
        <button type="button" className={interval === 'annual' ? 'primary-action' : 'secondary-action'} aria-pressed={interval === 'annual'} onClick={() => setBillingInterval('annual')}>Yearly</button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {PRICING_PLANS.map(plan => (
          <article key={plan.id} className={`rounded-xl border p-4 ${plan.popular ? 'border-pink-500' : 'border-slate-200'}`}>
            {plan.popular && <p className="text-sm font-semibold text-pink-700">Recommended</p>}
            <h3>{plan.name}</h3>
            <p className="text-xl font-bold">₹{formatNexoraMoney(PLAN_PRICE_PAISE[plan.id][interval] / 100)} / {interval === 'annual' ? 'year' : 'month'}</p>
            <p className="text-sm">GST inclusive · {PLAN_PRICE_PAISE[plan.id].discount}% yearly discount · 0% Nexora booking commission</p>
            <p className="text-sm">{ADDITIONAL_STAFF[plan.id] === 0 ? 'Owner only; no additional staff' : `Up to ${ADDITIONAL_STAFF[plan.id]} additional staff`}</p>
            <p>{plan.description}</p>
          </article>
        ))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
        {ENTRY_PLANS.map(plan => (
          <article key={plan.id} className="rounded-xl border p-4">
            <h3>{plan.name}</h3>
            <p>₹{formatNexoraMoney(plan.fixedPricePaise / 100)} fixed fee · Free freemium access</p>
          </article>
        ))}
      </div>
      <p className="mt-4">{TRIAL_POLICY.days}-day Grow or Standard trial · no credit card · no automatic deduction. Server-side eligibility requires a verified contact and completed business profile.</p>
      <p className="text-sm muted">Marketplace Partner is a separate model: ₹0 fixed subscription plus 10% on eligible completed bookings. It is not combined with a paid subscription plan.</p>
      <p className="text-sm muted">Payment gateway charges are separate from the subscription price.</p>
    </section>
  </div>;
}
