import { LandingIcon } from '../icons';
import { SectionHeading } from '../ui';
import { FEATURE_CATEGORIES, FEATURE_PLAN_ENTITLEMENTS, PRICING_PLANS, type FeatureItem } from '../../../lib/nexoraPricing';
import { NEXORA_STAFF_SEAT_LIMITS, NEXORA_EXTRA_SEAT_DISCLOSURE, NEXORA_BRANCH_DISCLOSURE } from '../../../lib/nexoraComparisonMatrix';
import { useLandingModel } from '../LandingContentProvider';

const FEATURE_AUDIENCES: Record<string, string> = {
  appointments: 'Salon owners and reception teams',
  customers: 'Owners and customer-facing staff',
  billing: 'Owners, reception teams and cashiers',
  staff: 'Salon owners and team managers',
  inventory: 'Owners and stock handlers',
  marketing: 'Owners and customer-care teams',
  analytics: 'Owners and branch managers',
  business: 'Owners and multi-location managers',
};

const BUSINESS_FEATURE_IDS = new Set([
  'advanced-salon-management',
  'multiple-staff',
  'branches',
  'advanced-permissions',
  'performance-dashboard',
]);

function featureEligibility(featureId: string): string {
  const entitlements = FEATURE_PLAN_ENTITLEMENTS[featureId];
  if (!entitlements) return 'Check the plan comparison';
  const included = PRICING_PLANS.filter((plan) => entitlements[plan.id] === 'included').map((plan) => plan.name);
  const confirmed = included.length ? 'Included in: ' + included.join(', ') : 'Not included in current paid plans';
  // Keep the detailed SalonOS feature labels in sync with the unresolved
  // cells in the public comparison. Do not alter approved entitlements.
  if (featureId === 'crm') return confirmed + '. Lite CRM level: Not confirmed.';
  if (featureId === 'attendance' || featureId === 'retention') return confirmed + '. Grow access: Not confirmed.';
  if (featureId === 'branches') return NEXORA_BRANCH_DISCLOSURE;
  return confirmed;
}

export function FeatureSections({ id = 'features', aliasId }: { id?: string; aliasId?: string }) {
  const { copy, featureGroups, featureItems } = useLandingModel();
  const businessItems = FEATURE_CATEGORIES.flatMap((category) => category.items).filter((item) => BUSINESS_FEATURE_IDS.has(item.id));

  return (
    <section className="sl-section sl-section--soft" id={id} aria-labelledby="sl-features-title">
      {aliasId ? <span id={aliasId} className="sl-anchor-target" aria-hidden="true" /> : null}
      <div className="sl-container">
        <SectionHeading
          eyebrow="CORE FEATURES"
          id="sl-features-title"
          title={copy.featuresTitle}
          description={copy.featuresDescription}
        />

        <div className="sl-feature-grid">
          {featureGroups.map((category) => {
            const items = category.featureIds
              .map((id) => featureItems[id])
              .filter((item): item is FeatureItem => Boolean(item));
            return (
              <article className="sl-feature-card" key={category.id}>
                <span className="sl-feature-card__icon">
                  <LandingIcon name={category.icon} size={21} />
                </span>
                <h3>{category.title}</h3>
                <p className="sl-feature-card__benefit">{category.benefit}</p>
                <p className="mt-2 text-xs font-semibold text-[#6d5b76]">For: {FEATURE_AUDIENCES[category.id] ?? 'Salon teams'}</p>
                <ul className="sl-feature-card__list">
                  {items.map((item) => (
                    <li key={item.id}>
                      <span>{item.label}</span>
                      <span className="mt-1 block text-xs leading-5 text-[#766d7e]">{item.description}</span>
                      <span className="mt-1 block text-xs font-semibold text-[#5e4269]">{featureEligibility(item.id)}</span>
                    </li>
                  ))}
                </ul>
                {category.id === 'staff' && (
                  <p className="mt-3 text-xs leading-5 text-[#5e4269]">
                    Total team seats, including the salon owner: Free {NEXORA_STAFF_SEAT_LIMITS.free}, Lite {NEXORA_STAFF_SEAT_LIMITS.lite}, Grow {NEXORA_STAFF_SEAT_LIMITS.grow}, Standard {NEXORA_STAFF_SEAT_LIMITS.standard}, Premium {NEXORA_STAFF_SEAT_LIMITS.premium}. {NEXORA_EXTRA_SEAT_DISCLOSURE}
                  </p>
                )}
                <a href="/pricing#comparison" className="mt-4 inline-flex text-xs font-bold text-[#5e4269] underline underline-offset-2">See plan eligibility</a>
              </article>
            );
          })}
        </div>
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          <article className="sl-feature-card">
            <span className="sl-feature-card__icon"><LandingIcon name="building" size={21} /></span>
            <h3>Business management and branches</h3>
            <p className="sl-feature-card__benefit">For salon owners and managers planning team and location operations.</p>
            <ul className="sl-feature-card__list">
              {businessItems.map((item) => (
                <li key={item.id}>
                  <span>{item.label}</span>
                  <span className="mt-1 block text-xs leading-5 text-[#766d7e]">{item.description}</span>
                  <span className="mt-1 block text-xs font-semibold text-[#5e4269]">{featureEligibility(item.id)}</span>
                </li>
              ))}
            </ul>
            <a href="/pricing#comparison" className="mt-4 inline-flex text-xs font-bold text-[#5e4269] underline underline-offset-2">See plan eligibility</a>
          </article>
          <article id="ai-tools" className="sl-feature-card scroll-mt-24">
            <span className="sl-feature-card__icon"><LandingIcon name="sparkles" size={21} /></span>
            <h3>AI tools and voice booking</h3>
            <p className="sl-feature-card__benefit">For salon owners and customers using the AI capabilities already available in supported NEXORA workflows.</p>
            <ul className="sl-feature-card__list">
              <li><span>AI Voice Booking</span><span className="mt-1 block text-xs leading-5 text-[#766d7e]">Voice assistance guides customers to the normal online booking flow. The public voice assistant does not reserve appointments; confirmation comes from the booking system.</span><span className="mt-1 block text-xs font-semibold text-[#5e4269]">No approved plan-by-plan entitlement row is published for AI Voice Booking; confirm workspace access and setup.</span></li>
              <li><span>AI Offer Creator and AI Poster Creator</span><span className="mt-1 block text-xs leading-5 text-[#766d7e]">Promotion tools are limited in Grow and included in Standard and Premium according to the public comparison.</span></li>
              <li><span>AI Business Assistant</span><span className="mt-1 block text-xs leading-5 text-[#766d7e]">Included in Standard and advanced in Premium according to the public comparison. A separate business-assistant workflow is not independently verified; confirm availability and scope for your workspace.</span></li>
            </ul>
            <a href="/faq#ai-voice-booking" className="mt-4 inline-flex text-xs font-bold text-[#5e4269] underline underline-offset-2">Read AI Voice Booking FAQs</a>
          </article>
        </div>
        <div className="mt-5 rounded-2xl border border-[#e9e0eb] bg-white p-5">
          <h3 className="font-bold text-[#312347]">Features that depend on configuration</h3>
          <p className="mt-2 text-sm leading-6 text-[#685f70]">Walk-in queue management is not listed in the approved plan-entitlement matrix, so confirm whether it is enabled for your workspace before relying on it. Razorpay advance deposits are available only where the salon's booking and payment setup supports them; they are not a blanket plan entitlement. Multi-branch eligibility and setup should also be confirmed for the selected plan.</p>
          <a href="/faq" className="mt-3 inline-flex text-xs font-bold text-[#5e4269] underline underline-offset-2">Read configuration and payment FAQs</a>
        </div>
        <p className="mt-6 max-w-4xl text-sm leading-6 text-[#685f70]">
          Feature availability depends on the selected plan and approved entitlement matrix. Compare the current inclusions before subscribing. WhatsApp Business API, payment providers, custom domains and other external services may require separate setup or usage charges.
          {' '}<a href="/pricing#comparison" className="font-bold text-[#65466a] underline underline-offset-2">Compare plan features</a>
          {' '}· <a href="/faq" className="font-bold text-[#65466a] underline underline-offset-2">Read the FAQs</a>
        </p>
      </div>
    </section>
  );
}
