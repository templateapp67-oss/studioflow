import type { PricingPlan } from '../../../lib/nexoraPricing';

const money = (value: number) => new Intl.NumberFormat('en-IN').format(value);

/** A plan comparison heading with the same approved annual prices as the plan cards. */
export function PlanColumnHeader({ plan, idPrefix }: { plan: PricingPlan; idPrefix: string }) {
  return (
    <th
      scope="col"
      className={`nx-planhead${plan.popular ? ' is-recommended' : ''}`}
      id={`${idPrefix}-${plan.id}`}
      aria-label={`${plan.name} plan: ₹${money(plan.annualTotal)} per year, GST inclusive`}
    >
      <span className="nx-planhead__name">{plan.name}</span>
      <span className="nx-planhead__price">₹{money(plan.annualTotal)} / year</span>
      <span className="nx-planhead__equivalent">₹{money(plan.annualMonthlyEquivalent)} / month comparison equivalent · not an instalment · GST incl.</span>
      {plan.popular ? <span className="nx-planhead__flag">Popular</span> : null}
    </th>
  );
}
