import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowRight, Check, Crown, Scissors, ShieldCheck, Sparkles } from 'lucide-react';
import { FEATURE_CATEGORIES, FEATURE_PLAN_ENTITLEMENTS, PRICING_PLANS, PLAN_PRICE_PAISE, ENTRY_PLANS, TRIAL_POLICY, type BillingInterval, type PricingPlan } from '../../../lib/nexoraPricing';
import { formatNexoraMoney as money } from '../ui';

const CATALOGUE_ITEMS = FEATURE_CATEGORIES.flatMap(category=>category.items);
const highlightFeatures = Object.fromEntries(PRICING_PLANS.map(plan=>[plan.id, CATALOGUE_ITEMS.filter(feature=>FEATURE_PLAN_ENTITLEMENTS[feature.id][plan.id]==='included')])) as Record<PricingPlan['id'], typeof CATALOGUE_ITEMS>;
/** Features the approved entitlement matrix grants to this plan. */
export function planHighlights(planId: PricingPlan['id']) {
  return CATALOGUE_ITEMS.filter(feature=>FEATURE_PLAN_ENTITLEMENTS[feature.id][planId]==='included');
}

export function PricingCard({ plan, interval, onSelect, isSelecting }: { plan: PricingPlan; interval: BillingInterval; onSelect: (plan: PricingPlan) => void; isSelecting: boolean }) {
  const planHighlights = highlightFeatures[plan.id];
  return <article className={`np-plan-card ${plan.popular?'is-popular':''}`}>
    {plan.popular&&<div className="np-popular"><Sparkles size={13}/> MOST RECOMMENDED</div>}
    <div className="np-plan-top"><span className="np-plan-icon">{plan.id==='premium'?<Crown size={20}/>:plan.id==='grow'?<Sparkles size={20}/>:<Scissors size={20}/>}</span><h3>{plan.name}</h3></div>
    <p className="np-plan-desc">{plan.description}</p><p className="np-plan-position">{plan.positioning}</p>
    <div className="np-price-block">
      <div className="np-price">₹{money(PLAN_PRICE_PAISE[plan.id][interval]/100)}<small>/{interval==='annual'?'year':'month'}</small></div>
      <p>{interval==='annual'?'Billed once per year':'Monthly price'} · GST inclusive · No company booking commission</p>
      <div className="np-annual-total">Save {PLAN_PRICE_PAISE[plan.id].discount}% with yearly billing</div>{interval==='annual'&&<div className="np-annual-total">₹{money(plan.annualMonthlyEquivalent)}/mo <span>monthly equivalent · not an instalment</span></div>}
    </div>
    <div className="np-plan-features"><span className="np-plan-includes">Plan highlights</span>{planHighlights.slice(0,4).map(feature=><span key={feature.id}><Check size={16}/>{feature.label}</span>)}{planHighlights.length>4&&<span className="np-plan-more">+{planHighlights.length-4} more · see the full comparison</span>}</div>
    <button className={`np-plan-cta ${plan.popular?'gold':''}`} disabled={isSelecting} onClick={()=>onSelect(plan)}>{isSelecting?'Checking account…':plan.cta}<ArrowRight size={16}/></button>
    <p className="np-plan-details">Continue to account setup with this plan selected. No subscription payment is taken here.</p>
    <a href="#comparison" className="np-plan-details">View plan details <ArrowDown size={14}/></a>
  </article>;
}

export function PricingGrid({ interval, onIntervalChange, onSelect, isSelecting, selectionMessage }: { interval: BillingInterval; onIntervalChange: (interval: BillingInterval)=>void; onSelect: (plan: PricingPlan)=>void; isSelecting: boolean; selectionMessage: string }) {
  const [squashInterval, setSquashInterval] = useState<BillingInterval | null>(null);
  const squashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (squashTimer.current) clearTimeout(squashTimer.current);
  }, []);
  const changeInterval = (next: BillingInterval) => {
    if (next === interval) return;
    onIntervalChange(next);
    setSquashInterval(next);
    if (squashTimer.current) clearTimeout(squashTimer.current);
    squashTimer.current = setTimeout(() => setSquashInterval(null), 360);
  };
  return <section className="np-section np-plans-section" id="plans"><div className="np-container">
    <div className="np-billing-row"><div><span className="np-section-kicker">MONTHLY & YEARLY PRICING</span><h2>Plans that fit your next chapter.</h2><p>Prices include GST and are billed once for the full year for annual plans. Monthly prices are shown separately.</p></div></div>
    <div className="np-billing-control np-billing-control--squash" data-toggle-squash role="group" aria-label="Billing interval">
      <button type="button" aria-pressed={interval==='monthly'} data-squash={squashInterval==='monthly'?'true':undefined} onClick={()=>changeInterval('monthly')}>Monthly</button>
      <button type="button" aria-pressed={interval==='annual'} data-squash={squashInterval==='annual'?'true':undefined} onClick={()=>changeInterval('annual')}>Yearly · Save up to 40%</button>
    </div>
    {selectionMessage&&<p className="np-matrix-note" role="status">{selectionMessage}</p>}
    <div className="np-plan-grid">{PRICING_PLANS.map(plan=><PricingCard key={plan.id} plan={plan} interval={interval} onSelect={onSelect} isSelecting={isSelecting}/>)}</div>
    <div className="np-plan-grid">{ENTRY_PLANS.map(plan=><article className="np-plan-card" key={plan.id}><h3>{plan.name}</h3><p>₹{money(plan.fixedPricePaise/100)} fixed fee · No company booking commission</p><p>Enrollment pending configuration.</p></article>)}<article className="np-plan-card"><h3>{TRIAL_POLICY.days}-day Standard trial</h3><p>No card required or automatic charge. Trial activation pending configuration.</p></article></div><p className="np-tax-note"><ShieldCheck size={15}/> Monthly and yearly rates are published for comparison. Online subscription checkout is not yet configured. Selecting a plan does not charge or activate it. Cancellation, renewal and refund terms for a paid subscription are not published here; obtain written terms before any separate payment.</p>
  </div></section>;
}
