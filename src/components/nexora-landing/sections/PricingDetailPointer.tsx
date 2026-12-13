import { ArrowRight, CircleHelp } from 'lucide-react';
import { SectionHeading } from '../ui';

/**
 * Pointer to the canonical pricing page.
 *
 * `/pricing` is the primary NEXORA SALONOS landing page and the only place
 * that publishes the complete feature-by-plan comparison. The companion route
 * keeps its own anchor (`#comparison`) so inbound links still land on a real
 * section, but it does not duplicate the matrix.
 */
export function PricingDetailPointer({ id = 'comparison' }: { id?: string }) {
  return (
    <section className="sl-section sl-section--soft" id={id} aria-labelledby="sl-pricing-detail-title">
      <div className="sl-container">
        <SectionHeading
          eyebrow="FULL PRICING DETAIL"
          id="sl-pricing-detail-title"
          title="The complete plan comparison lives on the pricing page."
          description="This page explains what Nexora SalonOS does and shows the same monthly and yearly subscription prices as the pricing page. The full feature-by-plan comparison and add-on availability are published on the pricing page."
        />

        <p className="sl-table__intro">
          <CircleHelp size={16} aria-hidden="true" />
          <span>
            <b>One source for pricing.</b> The GST-inclusive monthly and yearly prices, billing toggle and Razorpay checkout are shared with the pricing page. Open the pricing page for the complete feature-by-plan comparison.
          </span>
        </p>

        <p>
          <a className="sl-btn sl-btn--primary" href="/pricing#comparison">
            Open the full comparison
            <ArrowRight size={16} aria-hidden="true" />
          </a>
        </p>
      </div>
    </section>
  );
}
