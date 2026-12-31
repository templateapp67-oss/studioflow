import { ArrowRight } from 'lucide-react';
import { commercialComparisonRows, PRICING_COMPARISON_ROWS } from '../../../lib/nexoraComparisonMatrix';
import { ENTRY_PLANS, MARKETPLACE_COMMISSION_MODEL, PRICING_PLANS, type BillingInterval } from '../../../lib/nexoraPricing';
import type { CommercialOption } from '../../../lib/nexoraWhy';
import { FeatureStatus } from './FeatureStatus';
import { PlanColumnHeader } from './PlanColumnHeader';

const free = ENTRY_PLANS[0];
const partner = MARKETPLACE_COMMISSION_MODEL;

/** Shared renderer for the plan comparison on both pricing surfaces. */
export function FeatureComparisonTable({
  caption = 'Feature comparison for Nexora SalonOS commercial options.',
  idPrefix = 'nx-comparison',
  scrollLabel = 'Feature comparison by plan. Scroll horizontally on small screens.',
  commercial,
}: {
  caption?: string;
  idPrefix?: string;
  scrollLabel?: string;
  commercial?: { catalog: CommercialOption[]; interval: BillingInterval };
}) {
  const plans = commercial ? [free, partner, ...PRICING_PLANS] : [free, ...PRICING_PLANS];
  const rows: ReturnType<typeof commercialComparisonRows> = commercial ? commercialComparisonRows(commercial.catalog, commercial.interval) : PRICING_COMPARISON_ROWS;
  const livePartner = commercial?.catalog.find((row) => row.plan === partner.id && row.period === 'partner');
  const partnerRate = (livePartner?.commissionBps ?? partner.commissionBps) / 100;

  return (
    <>
      <div className={commercial ? "nx-compare__wrap nx-compare__wrap--commercial" : "nx-compare__wrap"} role="region" aria-label={scrollLabel} tabIndex={0}>
        <table className="nx-compare" data-feature-count={rows.length}>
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
              {commercial && <th scope="col" className="nx-planhead" id={`${idPrefix}-${partner.id}`}>
                <span className="nx-planhead__name">{partner.name}</span>
                <span className="nx-planhead__price">₹{(livePartner?.pricePaise ?? partner.fixedPricePaise) / 100} fixed</span>
                <span className="nx-planhead__equivalent">{partner.enrollmentConfigured ? `${partnerRate}% on eligible bookings` : `Coming Soon · planned ${partnerRate}% on eligible bookings`}</span>
              </th>}
              {PRICING_PLANS.map((plan) => <PlanColumnHeader key={plan.id} plan={plan} idPrefix={idPrefix} showPrice={!commercial} />)}
            </tr>
          </thead>
          <tbody>
            {rows.map(([feature, ...values]) => (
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
