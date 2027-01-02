import { RubberSegment } from '../../RubberSegment';
import { CheckCircle2, Crown, LoaderCircle, Scissors, Sparkles, Store } from 'lucide-react';
import { PLAN_PRICE_PAISE, type BillingInterval, type PricingPlan } from '../../../lib/nexoraPricing';
import { useLandingModel } from '../LandingContentProvider';
import { StarBorderWrap } from '../../StarBorderWrap';
import { NexoraMagneticWrap } from '../NexoraMagneticWrap';

const icons = { lite: Scissors, grow: Sparkles, standard: Store, premium: Crown };
const money = (value: number) => new Intl.NumberFormat('en-IN').format(value);

type ActivePricingSubscription = {
  plan_key: string;
  billing_period: 'trial' | 'days_30' | 'annual' | string;
};

/** Compare both billing intervals before choosing a plan. */
export function PricingPlansSection({
  interval,
  onIntervalChange,
  onSelect,
  busyPlanId = null,
  activeSubscription = null,
  subscriptionStatusLoading = false,
  subscriptionStatusError = '',
}: {
  interval: BillingInterval;
  onIntervalChange: (interval: BillingInterval) => void;
  onSelect: (plan: PricingPlan) => void;
  busyPlanId?: PricingPlan['id'] | null;
  activeSubscription?: ActivePricingSubscription | null;
  subscriptionStatusLoading?: boolean;
  subscriptionStatusError?: string;
}) {
  const yearly = interval === 'annual';
  const subscriptionLocked = Boolean(activeSubscription);
  const verificationBlocked = subscriptionStatusLoading || Boolean(subscriptionStatusError);
  const { plans } = useLandingModel();
  return (
    <section className="sl-section sl-compact-pricing" id="pricing" aria-label="Pricing plans">
      <span id="plans" className="sl-anchor-target" aria-hidden="true" />
      <div className="sl-container">
        <p className="sl-compact-pricing__intro">Monthly and yearly prices include GST. Yearly plans are billed in one payment. Subscription plans have 0% Nexora booking commission.</p>
        <RubberSegment<BillingInterval> className="nx-pricing-segment" role="group" aria-label="Billing interval"
          items={[{value:'monthly',label:'Monthly'},{value:'annual',label:'Yearly'}]}
          value={interval} onChange={onIntervalChange} disabled={subscriptionLocked || verificationBlocked} minSlotWidth={100} selectionLockMs={260}/>
        <div className="sl-compact-pricing__grid">
          {plans.map((plan) => {
            const Icon = icons[plan.id];
            const prices = PLAN_PRICE_PAISE[plan.id];
            const price = money(prices[interval] / 100);
            const monthlyTotal = prices.monthly * 12;
            const discountPercent = monthlyTotal > 0
              ? Math.round(((monthlyTotal - prices.annual) * 100) / monthlyTotal)
              : 0;
            const isActivePlan = activeSubscription?.plan_key === plan.id;
            const unavailableReason = subscriptionStatusError
              ? 'Unable to verify active plan'
              : subscriptionStatusLoading
                ? 'Checking subscription…'
                : null;
            const ctaLabel = busyPlanId === plan.id
              ? 'Checking account…'
              : unavailableReason
                ? unavailableReason
                : isActivePlan
                  ? 'Current Active Plan'
                  : subscriptionLocked
                    ? 'Available after current plan expires'
                    : `Pay ₹${price} with Razorpay`;
            const lockedClass = isActivePlan
              ? ' is-current-plan'
              : subscriptionLocked
                ? ' is-plan-locked'
                : '';
            return (
              <article className={`sl-compact-card${plan.popular ? ' is-recommended' : ''}${isActivePlan ? ' is-active-plan' : ''}`} key={plan.id}>
                {isActivePlan ? (
                  <span className="sl-compact-card__active-badge"><CheckCircle2 size={14} aria-hidden="true" /> Active Plan</span>
                ) : plan.popular ? <span className="sl-compact-card__ribbon">Recommended</span> : null}
                <Icon className="sl-compact-card__icon" size={24} aria-hidden="true" />
                <h2>{plan.name}</h2>
                <p className="sl-compact-card__description">{plan.description}</p>
                <div className="sl-compact-card__pricing" key={interval}>
                  {yearly && <div className="sl-compact-card__offer">
                    <span className="sl-compact-card__discount">SAVE {discountPercent}%</span>
                    <p className="sl-compact-card__original">Monthly × 12 <s>₹{money(monthlyTotal / 100)}</s></p>
                  </div>}
                  <p className="sl-compact-card__price">₹{price} <small>/{yearly ? 'year' : 'month'}</small></p>
                  {yearly && <p className="sl-compact-card__saving">Save ₹{money((monthlyTotal - prices.annual) / 100)} · {discountPercent}% OFF</p>}
                </div>
                <div className="sl-compact-card__footer">
                  <p className="sl-compact-card__cycle">{yearly ? 'Billed annually · one payment per year' : 'Billed monthly'} · GST inclusive</p>
                  {yearly && <p className="sl-compact-card__total">₹{money(plan.annualMonthlyEquivalent)}/mo equivalent</p>}
                  <NexoraMagneticWrap target={`pricing-plan-${plan.id}`} block>
                    <StarBorderWrap
                      radius={12}
                      className="nx-star-border-wrap--block"
                      disabled={busyPlanId !== null || verificationBlocked || subscriptionLocked}
                    >
                      <button
                      type="button"
                      className={`sl-btn sl-btn--primary sl-compact-card__cta${lockedClass}`}
                      aria-busy={busyPlanId === plan.id || subscriptionStatusLoading}
                      aria-label={ctaLabel}
                      disabled={busyPlanId !== null || verificationBlocked || subscriptionLocked}
                      onClick={() => onSelect(plan)}
                    >
                      {busyPlanId === plan.id
                        ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                        : isActivePlan
                          ? <CheckCircle2 size={16} aria-hidden="true" />
                          : null}
                      {ctaLabel}
                      </button>
                    </StarBorderWrap>
                  </NexoraMagneticWrap>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
