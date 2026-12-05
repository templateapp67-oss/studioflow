import { ArrowRight } from 'lucide-react';
import { PRICING_COMPARISON_ROWS } from '../../../lib/nexoraComparisonMatrix';
import { ENTRY_PLANS, PRICING_PLANS } from '../../../lib/nexoraPricing';
import { FeatureStatus } from './FeatureStatus';
import { PlanColumnHeader } from './PlanColumnHeader';

const free = ENTRY_PLANS[0];
const plans = [free, ...PRICING_PLANS];

/** Shared renderer for the plan comparison on both pricing surfaces. */
export function FeatureComparisonTable({
  caption = 'Feature comparison for the Free Forever, Lite, Grow, Standard and Premium Nexora SalonOS plans.',
  idPrefix = 'nx-comparison',
  scrollLabel = 'Feature comparison by plan. Scroll horizontally on small screens.',
}: {
  caption?: string;
  idPrefix?: string;
  scrollLabel?: string;
}) {
  return (
    <>
      <div className="nx-compare__wrap" role="region" aria-label={scrollLabel} tabIndex={0}>
        <table className="nx-compare" data-feature-count={PRICING_COMPARISON_ROWS.length}>
          <caption className="nx-visually-hidden">{caption}</caption>
          <colgroup>
            <col className="nx-compare__col-feature" />
            {plans.map((plan) => <col key={plan.id} className="nx-compare__col-plan" />)}
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className="nx-compare__feature-head">Features</th>
              <th scope="col" className="nx-planhead" id={`${idPrefix}-free`}>
                <span className="nx-planhead__name">{free.name}</span>
                <span className="nx-planhead__price">₹{free.fixedPricePaise / 100}</span>
              </th>
              {PRICING_PLANS.map((plan) => <PlanColumnHeader key={plan.id} plan={plan} idPrefix={idPrefix} />)}
            </tr>
          </thead>
          <tbody>
            {PRICING_COMPARISON_ROWS.map(([feature, ...values]) => (
              <tr key={feature} className="nx-compare__row">
                <th scope="row" className="nx-compare__feature"><span className="nx-compare__feature-label">{feature}</span></th>
                {plans.map((plan, index) => {
                  const value = values[index];
                  return (
                    <td key={plan.id} data-plan={plan.id} className={`nx-compare__cell${plan.id === 'standard' ? ' is-recommended' : ''}`}>
                      {value === 'Included' || value === null
                        ? <FeatureStatus state={value === 'Included' ? 'included' : 'excluded'} planName={plan.name} featureLabel={feature} />
                        : <span className="nx-compare__numeric">{value}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="nx-compare__hint"><ArrowRight size={15} aria-hidden="true" /> Swipe to compare plans.</p>
      <ul className="nx-legend">
        <li><FeatureStatus state="included" planName="any plan" featureLabel="Legend example" /><span>Included</span></li>
        <li><FeatureStatus state="excluded" planName="any plan" featureLabel="Legend example" /><span>Not included</span></li>
      </ul>
    </>
  );
}
