import { FeatureComparisonTable } from '../../nexora-pricing/table/FeatureComparisonTable';
import type { BillingInterval } from '../../../lib/nexoraPricing';
import { usePublicCommercialCatalog } from '../../../lib/usePublicCommercialCatalog';
import '../../nexora-pricing/table/comparisonTable.css';

export function ComparisonSection({ id = 'comparison', interval }: { id?: string; interval: BillingInterval }) {
  const { catalog, status, retry } = usePublicCommercialCatalog();

  return (
    <section className="sl-section sl-section--soft" id={id} aria-labelledby={`${id}-title`}>
      <div className="sl-container">
        <h2 id={`${id}-title`}>Compare all six Nexora options</h2>
        <p>See which tools each option includes. Staff-management features depend on the selected plan; numeric seat limits and the owner-seat rule must be confirmed separately. Paid subscriptions have 0% NEXORA booking commission on direct bookings.</p>
        <p><a href="#entry-marketplace_partner">Marketplace Partner</a> requires approval. <a href="#entry-trial">The 14-day trial</a> gives eligible workspaces Standard access.</p>
        {status === 'unavailable' && <p role="status">Showing the published plan details. <button type="button" className="sl-btn sl-btn--secondary" onClick={retry}>Refresh live features</button></p>}
        <FeatureComparisonTable idPrefix="sl-comparison" commercial={{ catalog, interval }} />
      </div>
    </section>
  );
}
