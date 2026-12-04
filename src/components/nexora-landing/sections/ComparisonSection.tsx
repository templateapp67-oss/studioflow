import { FeatureComparisonTable } from '../../nexora-pricing/table/FeatureComparisonTable';
import '../../nexora-pricing/table/comparisonTable.css';

export function ComparisonSection({ id = 'comparison' }: { id?: string }) {
  return (
    <section className="sl-section sl-section--soft" id={id} aria-labelledby={`${id}-title`}>
      <div className="sl-container">
        <h2 id={`${id}-title`}>Plan features</h2>
        <p>This is the planned feature allocation. Current access and staff limits are shown in your workspace.</p>
        <FeatureComparisonTable idPrefix="sl-comparison" />
        <details className="sl-pricing-ecosystem">
          <summary>Nexora ecosystem features</summary>
          <p>These product targets sit outside the plan comparison.</p>
          <ul>
            <li>Growth Partner Program</li>
            <li>Smart Salon Resume Builder</li>
            <li>Local Salon Competition</li>
            <li>Owner Security Center</li>
          </ul>
        </details>
      </div>
    </section>
  );
}
