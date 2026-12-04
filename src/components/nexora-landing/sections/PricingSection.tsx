import { ArrowRight, Check, CircleHelp, ShieldCheck } from 'lucide-react';
import { SectionHeading } from '../ui';
import { useDemoDialog } from '../../nexora-pricing/DemoProvider';
import {
  getAnnualSavings,
  PLAN_PRICE_PAISE,
  pricingAuthPath,
  type BillingInterval,
  type EntitlementState,
  type FeatureItem,
  type PricingPlan,
  type PricingPlanId,
} from '../../../lib/nexoraPricing';
import { useLandingModel } from '../LandingContentProvider';
import { trackNexoraFunnel } from '../../../lib/nexoraFunnelTracking';

const formatINR = (value: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(value);

/** Every confirmed inclusion for a plan, in catalogue order. */
function confirmedFeatures(
  planId: PricingPlan['id'],
  catalogue: FeatureItem[],
  entitlements: Record<string, Record<PricingPlanId, EntitlementState>>,
) {
  return catalogue.filter((feature) => entitlements[feature.id]?.[planId] === 'included');
}

/** Annual-only billing disclosure until subscription checkout is enabled. */
export function BillingToggle() {
  return (
    <div className="sl-billing sl-billing--annual-only">
      <div className="sl-billing__text">
        <h3>Annual billing · billed once per year</h3>
        <p>Displayed monthly amounts are equivalents only, not instalments. All four published annual prices include GST. Subscription plans have no company booking commission.</p>
      </div>
      <p className="sl-billing__annual-status">Monthly subscription billing and online subscription checkout are not available on this page.</p>
    </div>
  );
}

export function PlanCard({
  plan,
  interval,
  onSelect,
}: {
  plan: PricingPlan;
  interval: BillingInterval;
  onSelect?: (plan: PricingPlan) => void;
}) {
  const { openDemo } = useDemoDialog();
  const { catalogue, entitlements } = useLandingModel();
  const inclusions = confirmedFeatures(plan.id, catalogue, entitlements);
  const isContactPlan = plan.id === 'premium';
  const annualSavings = getAnnualSavings(plan.id);
  const annualPrice = PLAN_PRICE_PAISE[plan.id].annual / 100;
  const annualMonthlyEquivalent = Math.round(annualPrice / 12);
  const signupPath = pricingAuthPath({ planId: plan.id, billingInterval: interval });

  return (
    <article className={`sl-plan${plan.popular ? ' is-recommended' : ''}`}>
      {plan.popular ? <p className="sl-plan__flag">Recommended</p> : null}
      <h3 className="sl-plan__name">{plan.name}</h3>
      <p className="sl-plan__tagline">{plan.description}</p>
      <p className="sl-plan__positioning">{plan.positioning}</p>

      <div className="sl-plan__price">
        <p className="sl-plan__amount">
          <span>₹</span>
          {formatINR(annualMonthlyEquivalent)}
          <small>/mo equivalent</small>
        </p>
        <p className="sl-plan__cycle">Annual price · billed once per year</p>
        <p className="sl-plan__total">
          ₹{formatINR(annualPrice)} <span>per year · GST inclusive · Save ₹{formatINR(annualSavings.savingsPaise / 100)} ({annualSavings.discountPercent}%) vs monthly × 12</span>
        </p>
      </div>

      <div className="sl-plan__includes">
        <p className="sl-plan__includes-title">Confirmed plan highlights</p>
        {inclusions.length ? (
          <ul>
            {inclusions.map((feature) => (
              <li key={feature.id}>
                <Check size={15} aria-hidden="true" />
                {feature.label}
              </li>
            ))}
          </ul>
        ) : (
          <p className="sl-plan__pending">
            <CircleHelp size={15} aria-hidden="true" />
            Tier inclusions for this plan are still being confirmed.
          </p>
        )}
      </div>

      {onSelect ? (
        <button type="button" className="sl-btn sl-btn--primary sl-plan__cta" onClick={() => {
          trackNexoraFunnel('cta_click', { cta_id: `continue_with_${plan.id}`, placement: 'salonos_pricing_card', destination: 'plan_selection' });
          onSelect(plan);
        }}>
          {plan.cta} <ArrowRight size={16} aria-hidden="true" />
        </button>
      ) : isContactPlan ? (
        <button type="button" className="sl-btn sl-btn--primary sl-plan__cta" onClick={() => {
          trackNexoraFunnel('cta_click', { cta_id: 'discuss_premium_setup', placement: 'salonos_pricing_card', destination: 'walkthrough_enquiry' });
          openDemo();
        }}>
          Discuss Premium Setup <ArrowRight size={16} aria-hidden="true" />
        </button>
      ) : (
        <a className="sl-btn sl-btn--primary sl-plan__cta" href={signupPath}
          onClick={() => {
            trackNexoraFunnel('cta_click', { cta_id: `continue_with_${plan.id}`, placement: 'salonos_pricing_card', destination: signupPath });
            trackNexoraFunnel('plan_selection', { plan_id: plan.id, plan_name: plan.name, billing_period: 'annual', next_step: 'account_setup' });
          }}>
          {plan.cta} <ArrowRight size={16} aria-hidden="true" />
        </a>
      )}
      <p className="sl-plan__cta-note">Annual plan selection only. No subscription charge or activation happens on this page.</p>
      <a className="sl-plan__details" href="#comparison">
        Compare every feature
      </a>
    </article>
  );
}

export function PricingSection({
  id = 'pricing',
  onSelect,
  aliasId,
}: {
  id?: string;
  /** Route-owned plan selection (sign-up hand-off / plan summary). */
  onSelect?: (plan: PricingPlan) => void;
  /** Extra anchor kept for links that already point at `#plans`. */
  aliasId?: string;
}) {
  const { copy, plans } = useLandingModel();

  return (
    <section className="sl-section" id={id} aria-labelledby="sl-pricing-title">
      {aliasId ? <span id={aliasId} className="sl-anchor-target" aria-hidden="true" /> : null}
      <div className="sl-container">
        <SectionHeading
          eyebrow="PRICING"
          id="sl-pricing-title"
          title={copy.pricingTitle}
          description={copy.pricingDescription}
        />
        <BillingToggle />
        <div className="sl-plan-grid">
          {plans.map((plan) => (
            <PlanCard key={plan.id} plan={plan} interval="annual" onSelect={onSelect} />
          ))}
        </div>
        <p className="sl-plan-note" id="sl-billing-note">
          <ShieldCheck size={15} aria-hidden="true" />
          Annual prices are GST-inclusive and billed once per year. Monthly billing and NEXORA subscription checkout
          are not available on this page. No plan is activated by selecting a card. Cancellation, renewal and refund
          terms for a paid subscription are not published here; obtain written terms before any separate payment.
        </p>
      </div>
    </section>
  );
}
