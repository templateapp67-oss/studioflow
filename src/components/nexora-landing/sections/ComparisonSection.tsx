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
        <div className="mt-6 rounded-2xl border border-[#e9e0eb] bg-white p-5 sm:p-6" aria-labelledby="sl-plan-conditions-title">
          <h3 id="sl-plan-conditions-title" className="text-lg font-extrabold text-[#312347]">Plan limits and setup conditions to confirm</h3>
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="font-bold text-[#312347]">Staff seats</dt>
              <dd className="mt-1 text-sm leading-6 text-[#685f70]">Staff-management tools are plan-dependent. Numeric seat limits for each plan and whether the owner counts as a seat are not published in the approved entitlement configuration. Confirm the exact limit before subscribing.</dd>
            </div>
            <div>
              <dt className="font-bold text-[#312347]">Custom domain</dt>
              <dd className="mt-1 text-sm leading-6 text-[#685f70]">Template preview, website publishing, domain registration and custom-domain connection are separate. Confirm current plan eligibility, DNS setup and any domain or setup charges with NEXORA.</dd>
            </div>
            <div>
              <dt className="font-bold text-[#312347]">AI tools and AI Voice Booking</dt>
              <dd className="mt-1 text-sm leading-6 text-[#685f70]">These are existing product capabilities, but they do not have a published plan-by-plan entitlement row in the approved comparison matrix. Confirm access and any setup conditions for your workspace.</dd>
            </div>
            <div>
              <dt className="font-bold text-[#312347]">Multi-branch management</dt>
              <dd className="mt-1 text-sm leading-6 text-[#685f70]">The current matrix marks this capability for Premium, while the commercial decision about branch limits and add-on requirements remains open. Confirm the exact limit and setup before relying on it.</dd>
            </div>
            <div>
              <dt className="font-bold text-[#312347]">WhatsApp Business API</dt>
              <dd className="mt-1 text-sm leading-6 text-[#685f70]">The approved matrix includes WhatsApp Business API in Standard and Premium. Provider configuration, approved templates and applicable message/provider charges may still apply.</dd>
            </div>
            <div>
              <dt className="font-bold text-[#312347]">Support and onboarding</dt>
              <dd className="mt-1 text-sm leading-6 text-[#685f70]">No Priority or Premium Support response-time commitment is configured in the current plan source. Ask NEXORA to confirm any separate onboarding or support arrangement in writing.</dd>
            </div>
          </dl>
          <p className="mt-4 text-xs leading-5 text-[#756b7b]">Prices and standard feature inclusions remain sourced from the current approved pricing and entitlement configuration. These notes do not change the plan, checkout or billing rules.</p>
        </div>
      </div>
    </section>
  );
}
