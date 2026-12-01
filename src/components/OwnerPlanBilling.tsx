import { useState } from 'react';
import { ENTRY_PLANS, PLAN_PRICE_PAISE, PRICING_PLANS, TRIAL_POLICY, type BillingInterval } from '../lib/nexoraPricing';
import { formatNexoraMoney } from './nexora-pricing/ui';

/** Commercial catalogue only. Never infer a paid subscription or entitlement from a selection. */
export function OwnerPlanBilling() {
  const [interval, setBillingInterval] = useState<BillingInterval>('annual');
  return <div className="stack">
    <section className="workspace-card">
      <p className="eyebrow">Subscription &amp; billing</p>
      <h2>Your subscription</h2>
      <p role="status">Subscription status is not available yet. Billing activation, renewal, invoices and trial tracking require a verified subscription service.</p>
      <p className="muted">Your existing salon data, bookings and permissions remain unchanged. No payment is collected here.</p>
      <a href="/pricing#comparison" className="secondary-action">Compare all features</a>
    </section>
    <section className="workspace-card" aria-label="Compare subscription plans">
      <h2>Compare plans</h2>
      <div role="group" aria-label="Billing interval" className="flex flex-wrap gap-2 my-4">
        <button type="button" className={interval==='monthly'?'primary-action':'secondary-action'} aria-pressed={interval==='monthly'} onClick={()=>setBillingInterval('monthly')}>Monthly</button>
        <button type="button" className={interval==='annual'?'primary-action':'secondary-action'} aria-pressed={interval==='annual'} onClick={()=>setBillingInterval('annual')}>Yearly</button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {PRICING_PLANS.map(plan=><article key={plan.id} className={`rounded-xl border p-4 ${plan.popular?'border-pink-500':'border-slate-200'}`}>
          {plan.popular&&<p className="text-sm font-semibold text-pink-700">Most Recommended</p>}
          <h3>{plan.name}</h3>
          <p className="text-xl font-bold">₹{formatNexoraMoney(PLAN_PRICE_PAISE[plan.id][interval]/100)} / {interval==='annual'?'year':'month'}</p>
          <p className="text-sm">GST inclusive · Save {PLAN_PRICE_PAISE[plan.id].discount}% yearly</p>
          <p>{plan.description}</p>
        </article>)}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
        {ENTRY_PLANS.map(plan=><article key={plan.id} className="rounded-xl border p-4"><h3>{plan.name}</h3><p>₹{formatNexoraMoney(plan.fixedPricePaise/100)} fixed fee{'commissionBps' in plan? ` + ${plan.commissionBps/100}% eligible completed booking commission`:''}</p><p>Enrollment pending configuration.</p></article>)}
      </div>
      <p className="mt-4">{TRIAL_POLICY.days}-day Standard trial · No credit card or automatic charge. Trial activation pending configuration.</p>
    </section>
  </div>;
}
