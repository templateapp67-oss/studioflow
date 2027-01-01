import { FeatureComparisonTable } from '../../nexora-pricing/table/FeatureComparisonTable';
import type { BillingInterval } from '../../../lib/nexoraPricing';
import { NEXORA_STAFF_SEAT_LIMITS } from '../../../lib/nexoraComparisonMatrix';
import { usePublicCommercialCatalog } from '../../../lib/usePublicCommercialCatalog';
import '../../nexora-pricing/table/comparisonTable.css';

export function ComparisonSection({ id = 'comparison', interval }: { id?: string; interval: BillingInterval }) {
  const { catalog, status, retry } = usePublicCommercialCatalog();

  return (
    <section className="sl-section sl-section--soft" id={id} aria-labelledby={`${id}-title`}>
      <div className="sl-container">
        <h2 id={`${id}-title`}>Compare all six Nexora options</h2>
        <p>Compare the included tools and team capacity for each option. Staff-seat limits include the salon owner. Paid SalonOS subscriptions have 0% NEXORA booking commission on direct bookings; the planned Marketplace Partner split is separate.</p>
        <p><a href="#entry-marketplace_partner">Marketplace Partner</a> is Coming Soon; enrollment is not currently offered. <a href="#entry-trial">The 14-day trial</a> gives eligible workspaces Standard access.</p>
        {status === 'unavailable' && <p role="status">Showing the published plan details. <button type="button" className="sl-btn sl-btn--secondary" onClick={retry}>Refresh live features</button></p>}
        <FeatureComparisonTable idPrefix="sl-comparison" commercial={{ catalog, interval }} />
        <div className="mt-6 rounded-2xl border border-[#e9e0eb] bg-white p-5 sm:p-6" aria-labelledby="sl-plan-conditions-title">
          <h3 id="sl-plan-conditions-title" className="text-lg font-extrabold text-[#312347]">Plan limits and setup conditions to confirm</h3>
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="font-bold text-[#312347]">Staff seats (owner included)</dt>
              <dd className="mt-1 text-sm leading-6 text-[#685f70]">Free Forever: {NEXORA_STAFF_SEAT_LIMITS.free}; Lite: {NEXORA_STAFF_SEAT_LIMITS.lite}; Grow: {NEXORA_STAFF_SEAT_LIMITS.grow}; Standard: {NEXORA_STAFF_SEAT_LIMITS.standard}; Premium: {NEXORA_STAFF_SEAT_LIMITS.premium}. The salon owner counts as one seat. Additional-seat add-on pricing is not configured.</dd>
            </div>
            <div>
              <dt className="font-bold text-[#312347]">Custom domain</dt>
              <dd className="mt-1 text-sm leading-6 text-[#685f70]">Custom Domain Connection is included from Grow onward in the published comparison. Domain registration, renewal, DNS configuration and any external provider/setup charges are separate; confirm the total cost before connecting a domain.</dd>
            </div>
            <div>
              <dt className="font-bold text-[#312347]">AI tools and AI Voice Booking</dt>
              <dd className="mt-1 text-sm leading-6 text-[#685f70]">The comparison marks AI Offer Creator and AI Poster Creator as limited in Grow and included in Standard/Premium; AI Business Assistant is listed as included in Standard and advanced in Premium; confirm availability and scope of the separate workflow. AI Voice Booking has no approved plan-by-plan row, so confirm availability and setup for your workspace.</dd>
            </div>
            <div>
              <dt className="font-bold text-[#312347]">Multi-branch management</dt>
              <dd className="mt-1 text-sm leading-6 text-[#685f70]">Premium includes the approved multi-branch entitlement. Standard add-on availability and exact branch limits are not configured, so the comparison marks Standard as Not confirmed rather than promising a purchasable add-on.</dd>
            </div>
            <div>
              <dt className="font-bold text-[#312347]">WhatsApp Business API</dt>
              <dd className="mt-1 text-sm leading-6 text-[#685f70]">The approved matrix includes WhatsApp Business API in Standard and Premium. Provider configuration, approved templates and applicable message/provider charges may still apply.</dd>
            </div>
            <div>
              <dt className="font-bold text-[#312347]">Support and onboarding</dt>
              <dd className="mt-1 text-sm leading-6 text-[#685f70]">Priority Support and Premium Support service levels are not configured or included in the approved plan source. Use the published support channels; do not assume a response-time or onboarding commitment.</dd>
            </div>
          </dl>
          <p className="mt-4 text-xs leading-5 text-[#756b7b]">Free Forever includes booking management, not a standalone CRM or booking-history entitlement in its published offer. The named CRM level for Free Forever, planned Marketplace Partner and Lite, and Grow attendance/retention access, are marked Not confirmed where the catalogue and approved plan descriptions differ. Basic customer records and booking history on paid plans remain separate from full CRM access.</p>
          <p className="mt-4 text-xs leading-5 text-[#756b7b]">Prices and standard feature inclusions remain sourced from the current approved pricing and entitlement configuration. These notes do not change the plan, checkout or billing rules.</p>
        </div>
      </div>
    </section>
  );
}
