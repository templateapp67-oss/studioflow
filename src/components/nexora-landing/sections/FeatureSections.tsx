import { LandingIcon } from '../icons';
import { SectionHeading } from '../ui';
import { FEATURE_PLAN_ENTITLEMENTS, PRICING_PLANS, type FeatureItem } from '../../../lib/nexoraPricing';
import { useLandingModel } from '../LandingContentProvider';

const FEATURE_AUDIENCES: Record<string, string> = {
  appointments: 'Salon owners and reception teams',
  customers: 'Owners and customer-facing staff',
  billing: 'Owners, reception teams and cashiers',
  staff: 'Salon owners and team managers',
  inventory: 'Owners and stock handlers',
  marketing: 'Owners and customer-care teams',
  analytics: 'Owners and branch managers',
};

function featureEligibility(featureId: string): string {
  const entitlements = FEATURE_PLAN_ENTITLEMENTS[featureId];
  if (!entitlements) return 'Check the plan comparison';
  const included = PRICING_PLANS.filter((plan) => entitlements[plan.id] === 'included').map((plan) => plan.name);
  return included.length ? 'Included in: ' + included.join(', ') : 'Not included in current paid plans';
}

export function FeatureSections({ id = 'features', aliasId }: { id?: string; aliasId?: string }) {
  const { copy, featureGroups, featureItems } = useLandingModel();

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
              </article>
            );
          })}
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
