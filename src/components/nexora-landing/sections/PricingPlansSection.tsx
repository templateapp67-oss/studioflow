import { Crown, LoaderCircle, Scissors, Sparkles, Store } from 'lucide-react';
import { PLAN_PRICE_PAISE, type BillingInterval, type PricingPlan } from '../../../lib/nexoraPricing';
import { useLandingModel } from '../LandingContentProvider';

const icons = { lite: Scissors, grow: Sparkles, standard: Store, premium: Crown };
const money = (value: number) => new Intl.NumberFormat('en-IN').format(value);

/** Compare both billing intervals before choosing a plan. */
export function PricingPlansSection({ interval, onIntervalChange, onSelect, busyPlanId = null }: {
  interval: BillingInterval;
  onIntervalChange: (interval: BillingInterval) => void;
  onSelect: (plan: PricingPlan) => void;
  busyPlanId?: PricingPlan['id'] | null;
}) {
  const yearly = interval === 'annual';
  const { plans } = useLandingModel();
  return (
    <section className="sl-section sl-compact-pricing" id="pricing" aria-label="Pricing plans">
      <span id="plans" className="sl-anchor-target" aria-hidden="true" />
      <div className="sl-container">
        <p className="sl-compact-pricing__intro">Monthly and yearly prices include GST. Yearly plans are billed in one payment. Subscription plans have 0% Nexora booking commission.</p>
        <div className="sl-compact-pricing__toggle" role="group" aria-label="Billing interval">
          <button type="button" aria-pressed={!yearly} onClick={() => onIntervalChange('monthly')}>Monthly</button>
          <button type="button" aria-pressed={yearly} onClick={() => onIntervalChange('annual')}>Yearly</button>
        </div>
        <div className="sl-compact-pricing__grid">
          {plans.map((plan) => {
            const Icon = icons[plan.id];
            const prices = PLAN_PRICE_PAISE[plan.id];
            const price = money(prices[interval] / 100);
            const monthlyTotal = prices.monthly * 12;
            return (
              <article className={`sl-compact-card${plan.popular ? ' is-recommended' : ''}`} key={plan.id}>
                {plan.popular && <span className="sl-compact-card__ribbon">Recommended</span>}
                <Icon className="sl-compact-card__icon" size={24} aria-hidden="true" />
                <h2>{plan.name}</h2>
                <p className="sl-compact-card__description">{plan.description}</p>
                <div className="sl-compact-card__pricing" key={interval}>
                  {yearly && <div className="sl-compact-card__offer">
                    <span className="sl-compact-card__discount">SAVE {prices.discount}%</span>
                    <p className="sl-compact-card__original">Monthly × 12 <s>₹{money(monthlyTotal / 100)}</s></p>
                  </div>}
                  <p className="sl-compact-card__price">₹{price} <small>/{yearly ? 'year' : 'month'}</small></p>
                  {yearly && <p className="sl-compact-card__saving">Save ₹{money((monthlyTotal - prices.annual) / 100)} · {prices.discount}% OFF</p>}
                </div>
                <div className="sl-compact-card__footer">
                  <p className="sl-compact-card__cycle">{yearly ? 'Billed annually · one payment per year' : 'Billed monthly'} · GST inclusive</p>
                  {yearly && <p className="sl-compact-card__total">₹{money(plan.annualMonthlyEquivalent)}/mo equivalent</p>}
                  <button type="button" className="sl-btn sl-btn--primary sl-compact-card__cta" aria-busy={busyPlanId === plan.id} disabled={busyPlanId !== null} onClick={() => onSelect(plan)}>{busyPlanId === plan.id ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}Pay ₹{price} with Razorpay</button>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
