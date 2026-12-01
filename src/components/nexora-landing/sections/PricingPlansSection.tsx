import { Scissors, Sparkles, Store, Crown } from 'lucide-react';
import type { PricingPlan } from '../../../lib/nexoraPricing';
import { useLandingModel } from '../LandingContentProvider';

const icons = { lite: Scissors, grow: Sparkles, standard: Store, premium: Crown };
const money = (value: number) => new Intl.NumberFormat('en-IN').format(value);

/** Annual-only pricing cards; no monthly billing or subscription checkout is implied. */
export function PricingPlansSection({ onSelect }: {
  onSelect: (plan: PricingPlan) => void;
}) {
  const { plans } = useLandingModel();
  return (
    <section className="sl-section sl-compact-pricing" id="pricing" aria-label="Annual pricing plans">
      <span id="plans" className="sl-anchor-target" aria-hidden="true" />
      <div className="sl-container">
        <p className="sl-compact-pricing__intro">Annual subscriptions are billed once for the full year. The monthly figure is a comparison equivalent, not an instalment; all annual prices include GST.</p>
        <div className="sl-compact-pricing__grid">
          {plans.map((plan) => {
            const Icon = icons[plan.id];
            return (
              <article className={`sl-compact-card${plan.popular ? ' is-recommended' : ''}`} key={plan.id}>
                {plan.popular && <span className="sl-compact-card__ribbon">Recommended</span>}
                <Icon className="sl-compact-card__icon" size={24} aria-hidden="true" />
                <h2>{plan.name}</h2>
                <p className="sl-compact-card__description">{plan.description}</p>
                <div className="sl-compact-card__pricing">
                  <p className="sl-compact-card__price">₹{money(plan.annualMonthlyEquivalent)} <small>/mo equivalent</small></p>
                  <p className="sl-compact-card__cycle">Billed annually · one payment per year</p>
                  <p className="sl-compact-card__total">₹{money(plan.annualTotal)} per year · GST inclusive</p>
                </div>
                <button type="button" className="sl-btn sl-btn--primary sl-compact-card__cta" onClick={() => onSelect(plan)}>{plan.cta}</button>
                <p className="sl-compact-card__note">Continue to account setup with this plan selected. No subscription payment is taken here.</p>
              </article>
            );
          })}
        </div>
        <p className="sl-compact-pricing__terms">No monthly subscription checkout is available. Selecting a plan does not charge or activate it. Razorpay currently handles salon customer booking deposits only, not NEXORA subscription payments. Cancellation, renewal, expiry, refund, trial availability and setup-fee terms remain unconfirmed; obtain complete written terms before any separate payment.</p>
      </div>
    </section>
  );
}
