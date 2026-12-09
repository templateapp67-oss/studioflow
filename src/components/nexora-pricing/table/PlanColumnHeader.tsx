import type { PricingPlan } from '../../../lib/nexoraPricing';

const money = (value: number) => new Intl.NumberFormat('en-IN').format(value);

/** A plan comparison heading with the same approved annual prices as the plan cards. */
export function PlanColumnHeader({ plan, idPrefix, showPrice = true }: { plan: PricingPlan; idPrefix: string; showPrice?: boolean }) {
  return (
    <th
      scope="col"
      className={`nx-planhead${plan.popular ? ' is-recommended' : ''}`}
      id={`${idPrefix}-${plan.id}`}
      aria-label={showPrice ? `${plan.name} plan: ₹${money(plan.annualTotal)} per year, GST inclusive` : undefined}
    >
      <span className="nx-planhead__name">{plan.name}</span>
      {showPrice && <><span className="nx-planhead__price">₹{money(plan.annualTotal)} / year</span>
      <span className="nx-planhead__equivalent">₹{money(plan.annualMonthlyEquivalent)} / month equivalent · GST incl.</span></>}
      {plan.popular ? <span className="nx-planhead__flag">Recommended</span> : null}
    </th>
  );
}
