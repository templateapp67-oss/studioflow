import { ArrowDown, ArrowRight, Check, Crown, Scissors, ShieldCheck, Sparkles } from 'lucide-react';
import { FEATURE_CATEGORIES, FEATURE_PLAN_ENTITLEMENTS, PRICING_PLANS, type PricingPlan } from '../../../lib/nexoraPricing';
import { formatNexoraMoney as money } from '../ui';

const CATALOGUE_ITEMS = FEATURE_CATEGORIES.flatMap(category=>category.items);
const highlightFeatures = Object.fromEntries(PRICING_PLANS.map(plan=>[plan.id, CATALOGUE_ITEMS.filter(feature=>FEATURE_PLAN_ENTITLEMENTS[feature.id][plan.id]==='included')])) as Record<PricingPlan['id'], typeof CATALOGUE_ITEMS>;
/** Features the approved entitlement matrix grants to this plan. */
export function planHighlights(planId: PricingPlan['id']) {
  return CATALOGUE_ITEMS.filter(feature=>FEATURE_PLAN_ENTITLEMENTS[feature.id][planId]==='included');
}

export function PricingCard({ plan, onSelect, isSelecting }: { plan: PricingPlan; onSelect: (plan: PricingPlan) => void; isSelecting: boolean }) {
  const planHighlights = highlightFeatures[plan.id];
  return <article className={`np-plan-card ${plan.popular?'is-popular':''}`}>
    {plan.popular&&<div className="np-popular"><Sparkles size={13}/> MOST POPULAR</div>}
    <div className="np-plan-top"><span className="np-plan-icon">{plan.id==='premium'?<Crown size={20}/>:plan.id==='grow'?<Sparkles size={20}/>:<Scissors size={20}/>}</span><h3>{plan.name}</h3></div>
    <p className="np-plan-desc">{plan.description}</p><p className="np-plan-position">{plan.positioning}</p>
    <div className="np-price-block">
      <div className="np-price">₹{money(plan.annualTotal)}<small>/year</small></div>
      <p>Billed once per year · GST inclusive</p>
      <div className="np-annual-total">₹{money(plan.annualMonthlyEquivalent)}/mo <span>monthly equivalent · not an instalment</span></div>
    </div>
    <div className="np-plan-features"><span className="np-plan-includes">Plan highlights</span>{planHighlights.slice(0,4).map(feature=><span key={feature.id}><Check size={16}/>{feature.label}</span>)}{planHighlights.length>4&&<span className="np-plan-more">+{planHighlights.length-4} more · see the full comparison</span>}</div>
    <button className={`np-plan-cta ${plan.popular?'gold':''}`} disabled={isSelecting} onClick={()=>onSelect(plan)}>{isSelecting?'Checking account…':plan.cta}<ArrowRight size={16}/></button>
    <p className="np-plan-details">Continue to account setup with this plan selected. No subscription payment is taken here.</p>
    <a href="#comparison" className="np-plan-details">View plan details <ArrowDown size={14}/></a>
  </article>;
}

export function PricingGrid({ onSelect, isSelecting, selectionMessage }: { onSelect: (plan: PricingPlan)=>void; isSelecting: boolean; selectionMessage: string }) {
  return <section className="np-section np-plans-section" id="plans"><div className="np-container">
    <div className="np-billing-row"><div><span className="np-section-kicker">ANNUAL BILLING</span><h2>Plans that fit your next chapter.</h2><p>Prices include GST and are billed once for the full year. Monthly figures are comparison equivalents, not instalments.</p></div></div>
    {selectionMessage&&<p className="np-matrix-note" role="status">{selectionMessage}</p>}
    <div className="np-plan-grid">{PRICING_PLANS.map(plan=><PricingCard key={plan.id} plan={plan} onSelect={onSelect} isSelecting={isSelecting}/>)}</div>
    <p className="np-tax-note"><ShieldCheck size={15}/> NEXORA publishes annual prices only. Monthly subscription billing and online subscription checkout are not available on this page. Selecting a plan does not charge or activate it. Razorpay is currently for salon customer booking deposits only, not NEXORA subscriptions. Cancellation, renewal, expiry, refund, trial and setup-fee terms are unconfirmed; obtain complete written terms before any separate subscription payment.</p>
  </div></section>;
}
