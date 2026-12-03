import { Scissors, Sparkles, Store, Crown } from 'lucide-react';
import { PLAN_PRICE_PAISE, type PricingPlan } from '../../../lib/nexoraPricing';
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
        <p className="sl-compact-pricing__intro">Annual subscriptions are billed once for the full year. The monthly figure is an equivalent only; all annual prices include GST. Subscription plans have no company booking commission.</p>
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
        <div className="sl-annual-savings" role="region" aria-label="Annual plan savings" tabIndex={0}>
          <table>
            <caption>Annual plan savings</caption>
            <thead>
              <tr>
                <th scope="col">Plan</th>
                <th scope="col">Monthly × 12</th>
                <th scope="col">Yearly price</th>
                <th scope="col">Annual saving</th>
                <th scope="col">Discount</th>
              </tr>
            </thead>
            <tbody>
              {plans.map((plan) => {
                const { monthly, annual, discount } = PLAN_PRICE_PAISE[plan.id];
                const monthlyTotal = monthly * 12;
                return (
                  <tr key={plan.id}>
                    <th scope="row">{plan.name}</th>
                    <td>₹{money(monthlyTotal / 100)}</td>
                    <td>₹{money(annual / 100)}</td>
                    <td>₹{money((monthlyTotal - annual) / 100)}</td>
                    <td>{discount}% OFF</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="sl-annual-savings__note">Prices include GST. Monthly × 12 is shown for comparison.</p>
        <p className="sl-compact-pricing__terms">No monthly subscription checkout is available on this page. Cancellation, renewal and refund terms for a paid subscription are not published here; obtain written terms before any separate payment. Selecting a plan does not charge or activate it.</p>
      </div>
    </section>
  );
}
