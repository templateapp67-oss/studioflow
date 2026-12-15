import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Home } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { DemoProvider } from '../nexora-pricing/DemoProvider';
import {
  FEATURE_CATEGORIES,
  FEATURE_PLAN_ENTITLEMENTS,
  PRICING_FAQS,
  PRICING_PLANS,
  clearPendingPricingSelection,
  clearSubscriptionConfirmation,
  isBillingInterval,
  isEntryPlanId,
  isPricingPlanId,
  pricingAuthPath,
  readPendingPricingSelection,
  readSubscriptionConfirmation,
  savePendingPricingSelection,
  type BillingInterval,
  type PricingPlan,
} from '../../lib/nexoraPricing';
import {
  clearRouteJsonLd,
  NEXORA_PUBLIC_ORIGIN,
  setCanonicalLink,
  setRobotsMeta,
} from '../../lib/publicSeo';
import { NEXORA_PRICING_SEO, nexoraPricingSchema } from '../../lib/nexoraPricingSeo';
import {
  NEXORA_LANDING_COMPARISON_GROUPS,
  NEXORA_LANDING_FEATURE_CATEGORIES,
  type LandingNavLink,
} from '../../lib/nexoraLandingContent';
import { LandingContentProvider, useLandingModel } from './LandingContentProvider';
import { SiteHeader } from './sections/SiteHeader';
import { NexoraBreadcrumbs } from './sections/NexoraBreadcrumbs';
import { BusinessTypesSection } from './sections/BusinessTypesSection';
import { ProblemSolutionSection } from './sections/ProblemSolutionSection';
import { PlatformOverviewSection } from './sections/PlatformOverviewSection';
import { FeatureSections } from './sections/FeatureSections';
import { HowItWorksSection } from './sections/HowItWorksSection';
import { PricingPlansSection } from './sections/PricingPlansSection';
import { ComparisonSection } from './sections/ComparisonSection';
import { EntryPricingSection } from './sections/EntryPricingSection';
import { BenefitsSection } from './sections/BenefitsSection';
import { CustomerAppExperienceSection } from './sections/CustomerAppExperienceSection';
import { MultiDeviceExperienceSection } from './sections/MultiDeviceExperienceSection';
import { RecurringPackagesSection } from './sections/RecurringPackagesSection';
import { GroupManagementSection } from './sections/GroupManagementSection';
import { CustomerRecallSection } from './sections/CustomerRecallSection';
import { BirthdaySpecialGiftsSection } from './sections/BirthdaySpecialGiftsSection';
import { CustomerLoyaltySection } from './sections/CustomerLoyaltySection';
import { WhatsAppCommunicationSection } from './sections/WhatsAppCommunicationSection';
import { StaffCommissionPerformanceSection } from './sections/StaffCommissionPerformanceSection';
import { NearbyCustomerDiscoverySection } from './sections/NearbyCustomerDiscoverySection';
import { TestimonialSection } from './sections/TestimonialSection';
import { FaqSection } from './sections/FaqSection';
import { FinalCtaSection } from './sections/FinalCtaSection';
import { OwnerPlanBilling } from '../OwnerPlanBilling';
import { trackNexoraFunnel } from '../../lib/nexoraFunnelTracking';
import './nexoraLanding.css';

/** Navigation for this route. Every entry resolves to a rendered section. */
const PRICING_NAV: LandingNavLink[] = [
  { label: 'Home', href: '/', external: true, icon: <Home size={16} aria-hidden="true" /> },
  { label: 'Plans', href: '#pricing' },
  { label: 'Compare plans', href: '#comparison' },
  { label: 'FAQs', href: '#faq' },
];

const PRICING_FOOTER_NAV = [
  {
    title: 'Plans',
    links: [
      { label: 'Subscription plans', href: '#pricing' },
      { label: 'Compare plans', href: '#comparison' },
      { label: 'Pricing FAQs', href: '#faq' },
    ] as LandingNavLink[],
  },
  {
    title: 'Account',
    links: [
      { label: 'Login', href: '/login', external: true },
      { label: 'Get started', href: '/login?auth=signup', external: true },
      { label: 'SalonOS landing page', href: '/salon-os', external: true },
    ] as LandingNavLink[],
  },
  {
    title: 'Legal',
    links: [
      { label: 'Privacy notice', href: '/privacy', external: true },
    ] as LandingNavLink[],
  },
];

/**
 * The approved commercial configuration stays authoritative for this route.
 * Published database rows may refresh the marketing copy, but prices,
 * entitlements and the feature catalogue come from `src/lib/nexoraPricing.ts`.
 */
const APPROVED_CATALOGUE = FEATURE_CATEGORIES.flatMap((category) => category.items);

const pricingOverrides = {
  plans: PRICING_PLANS.map((plan) => ({ ...plan })),
  entitlements: Object.fromEntries(
    Object.entries(FEATURE_PLAN_ENTITLEMENTS).map(([featureId, plans]) => [featureId, { ...plans }]),
  ),
  catalogue: APPROVED_CATALOGUE,
  featureItems: Object.fromEntries(APPROVED_CATALOGUE.map((item) => [item.id, { ...item }])),
  comparisonGroups: NEXORA_LANDING_COMPARISON_GROUPS.map((group) => ({ ...group, featureIds: [...group.featureIds] })),
  featureGroups: NEXORA_LANDING_FEATURE_CATEGORIES.map((group) => ({ ...group, featureIds: [...group.featureIds] })),
  faqs: PRICING_FAQS.map(([question, answer]) => ({ question, answer })),
  nav: PRICING_NAV,
  mobileNav: PRICING_NAV,
  footerNav: PRICING_FOOTER_NAV,
};

function PricingLandingDocument({
  interval,
  selected,
  setBillingInterval,
  onBackToPlans,
  onRequireSignIn,
  autoStartCheckout,
  showPostPaymentConfirmation,
  setAutoStartCheckout,
  setShowPostPaymentConfirmation,
  onDismissConfirmation,
  selectPlan,
  selectionMessage,
  selectingPlanId,
  onCheckoutEnded,
}: {
  interval: BillingInterval;
  selected: PricingPlan | null;
  setBillingInterval: (interval: BillingInterval) => void;
  onBackToPlans: () => void;
  onRequireSignIn: () => void;
  autoStartCheckout: boolean;
  showPostPaymentConfirmation: boolean;
  setAutoStartCheckout: (value: boolean) => void;
  setShowPostPaymentConfirmation: (value: boolean) => void;
  onDismissConfirmation: () => void;
  selectPlan: (plan: PricingPlan) => void;
  selectionMessage: string;
  selectingPlanId: PricingPlan['id'] | null;
  onCheckoutEnded: (message?: string) => void;
}) {
  const model = useLandingModel();
  const { seo } = model;

  useEffect(() => {
    const canonicalUrl = `${NEXORA_PUBLIC_ORIGIN}${NEXORA_PRICING_SEO.canonicalPath}`;
    const ogImage = `${NEXORA_PUBLIC_ORIGIN}${NEXORA_PRICING_SEO.ogImagePath}`;
    document.title = NEXORA_PRICING_SEO.title;

    const upsertMeta = (attribute: 'name' | 'property', key: string, content: string) => {
      let node = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
      if (!node) {
        node = document.createElement('meta');
        node.setAttribute(attribute, key);
        document.head.appendChild(node);
      }
      node.setAttribute('content', content);
    };
    upsertMeta('name', 'description', NEXORA_PRICING_SEO.description);
    setRobotsMeta('index,follow');
    upsertMeta('property', 'og:type', 'website');
    upsertMeta('property', 'og:site_name', 'NEXORA SALONOS');
    upsertMeta('property', 'og:title', NEXORA_PRICING_SEO.title);
    upsertMeta('property', 'og:description', NEXORA_PRICING_SEO.description);
    upsertMeta('property', 'og:url', canonicalUrl);
    upsertMeta('property', 'og:image', ogImage);
    upsertMeta('property', 'og:image:width', '1200');
    upsertMeta('property', 'og:image:height', '630');
    upsertMeta('property', 'og:image:alt', 'NEXORA SALONOS salon management software');
    upsertMeta('name', 'twitter:card', 'summary_large_image');
    upsertMeta('name', 'twitter:title', NEXORA_PRICING_SEO.title);
    upsertMeta('name', 'twitter:description', NEXORA_PRICING_SEO.description);
    upsertMeta('name', 'twitter:image', ogImage);

    setCanonicalLink(canonicalUrl);

    const schema = nexoraPricingSchema(NEXORA_PUBLIC_ORIGIN);
    clearRouteJsonLd('nexora-pricing-faq-jsonld');
    let script = document.getElementById('nexora-pricing-faq-jsonld') as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement('script');
      script.id = 'nexora-pricing-faq-jsonld';
      script.type = 'application/ld+json';
      document.head.appendChild(script);
    }
    script.textContent = JSON.stringify(schema);
  }, [seo]);

  if (selected && showPostPaymentConfirmation) {
    return (
      <div className="sl-page sl-page--subscription-confirmation">
        <main id="sl-main">
          {/* Plain link to the platform root: no checkout, no session change.
              ?public=1 keeps signed-in subscribers on the landing page rather
              than restoring the workspace after hydration. */}
          <div className="sl-container sl-pricing-home-return">
            <a className="sl-btn sl-btn--secondary" href="/?public=1">
              <ArrowLeft size={16} aria-hidden="true" /> Back to Home
            </a>
          </div>
          <section id="pricing" className="sl-section sl-subscription-checkout" aria-label="Activated subscription confirmation">
            <div className="sl-container">
              <OwnerPlanBilling
                planId={selected.id}
                interval={interval}
                onBack={onBackToPlans}
                onRequireSignIn={onRequireSignIn}
                autoStartCheckout={autoStartCheckout}
                showPostPaymentConfirmation={showPostPaymentConfirmation}
                onSubscriptionActivated={() => {
                  setAutoStartCheckout(false);
                  setShowPostPaymentConfirmation(true);
                }}
                onDismissConfirmation={onDismissConfirmation}
              />
            </div>
          </section>
          {selectionMessage ? <p className="sl-container sl-selection-message" role="status">{selectionMessage}</p> : null}
        </main>
      </div>
    );
  }

  return (
    <div className="sl-page">
      <a className="sl-skip" href="#sl-main">
        Skip to main content
      </a>
      <SiteHeader links={PRICING_NAV} mobileLinks={PRICING_NAV} demoLabel="Request a Product Walkthrough" currentPath="/pricing" />
      <main id="sl-main">
        <section className="sl-section" aria-labelledby="sl-hero-title">
          <div className="sl-container">
            <NexoraBreadcrumbs path="/pricing" />
            {/* Quick return to the platform root, above the pricing banner.
                A plain anchor: it never opens checkout or alters the session;
                ?public=1 keeps signed-in owners on the landing page. */}
            <p className="sl-pricing-home-return">
              <a className="sl-btn sl-btn--secondary" href="/?public=1">
                <ArrowLeft size={16} aria-hidden="true" /> Back to Home
              </a>
            </p>
            <p className="sl-eyebrow">NEXORA SALONOS · SUBSCRIPTION PRICING</p>
            <h1 id="sl-hero-title">Choose the right plan for your salon.</h1>
            <p>Compare GST-inclusive monthly and yearly prices, included tools and team seats before you choose.</p>
            <div className="sl-hero__actions">
              <a className="sl-btn sl-btn--primary" href="#pricing" onClick={() => trackNexoraFunnel('cta_click', { cta_id: 'view_annual_plans', placement: 'pricing_hero', destination: '#pricing' })}>View Plans</a>
              <a className="sl-btn sl-btn--secondary" href="#comparison" onClick={() => trackNexoraFunnel('cta_click', { cta_id: 'compare_plan_features', placement: 'pricing_hero', destination: '#comparison' })}>Compare Features</a>
            </div>
            <p><a href="/why-nexora" className="sl-btn sl-btn--secondary">See Why Nexora Is Different</a></p>
            <p className="sl-hero__cta-note">Monthly and yearly prices include GST. Yearly plans are billed in one payment. Plan selection does not charge or activate a subscription.</p>
          </div>
        </section>
        <PricingPlansSection
          interval={interval}
          onIntervalChange={setBillingInterval}
          onSelect={selectPlan}
          busyPlanId={selectingPlanId ?? (autoStartCheckout ? selected?.id ?? null : null)}
        />
        {selected && autoStartCheckout && !showPostPaymentConfirmation ? (
          <OwnerPlanBilling
            planId={selected.id}
            interval={interval}
            onBack={onBackToPlans}
            autoStartCheckout
            onRequireSignIn={onRequireSignIn}
            onCheckoutEnded={onCheckoutEnded}
          />
        ) : null}
        {selectionMessage ? (
          <p className="sl-container sl-selection-message" role="status">
            {selectionMessage}
          </p>
        ) : null}
        <ComparisonSection id="comparison" interval={interval} />
        <EntryPricingSection />
        <FaqSection id="faq" />
      </main>
      <footer className="sl-footer"><div className="sl-container sl-footer__bottom"><p>© {new Date().getFullYear()} NEXORA SALONOS</p><a href="/why-nexora">Compare Nexora</a><a href="/privacy">Privacy notice</a></div></footer>
    </div>
  );
}

/**
 * The complete NEXORA SALONOS landing page, published at `/pricing`.
 *
 * It reuses the reviewed landing sections (same design tokens, same honest
 * content rules) and keeps the pricing route's verified behaviour: pending
 * plan selection, the sign-up hand-off, the resume path and checkout
 * for signed-in visitors.
 */
export function NexoraPricingLandingPage() {
  const [interval, setBillingInterval] = useState<BillingInterval>('annual');
  const [selected, setSelected] = useState<PricingPlan | null>(null);
  const [autoStartCheckout, setAutoStartCheckout] = useState(false);
  const [showPostPaymentConfirmation, setShowPostPaymentConfirmation] = useState(false);
  const [selectingPlanId, setSelectingPlanId] = useState<PricingPlan['id'] | null>(null);
  const [selectionMessage, setSelectionMessage] = useState('');

  // Restore a plan selection that was started before sign-in.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const confirmed = params.get('subscription_confirmed') === '1';
    const confirmation = readSubscriptionConfirmation();
    const confirmedPlan = params.get('confirmed_plan');
    const confirmedInterval = params.get('billing_interval');
    if (
      confirmed &&
      confirmation &&
      confirmation.planId === confirmedPlan &&
      confirmation.billingInterval === confirmedInterval
    ) {
      setBillingInterval(confirmation.billingInterval);
      setSelected(PRICING_PLANS.find(plan => plan.id === confirmation.planId) || null);
      setAutoStartCheckout(false);
      setShowPostPaymentConfirmation(true);
      return;
    }

    const entryPlan = params.get('entry_plan');
    if (isEntryPlanId(entryPlan)) {
      clearPendingPricingSelection();
      document.getElementById(`entry-${entryPlan}`)?.focus();
      return;
    }
    const stored = readPendingPricingSelection();
    const planId = params.get('resume_plan');
    const resolvedPlanId = isPricingPlanId(planId) ? planId : stored?.planId;
    if (!resolvedPlanId) return;
    const requestedInterval = isPricingPlanId(planId) ? params.get('billing_interval') : stored?.billingInterval;
    const resolvedInterval = isBillingInterval(requestedInterval) ? requestedInterval : 'annual';
    setBillingInterval(resolvedInterval);
    setAutoStartCheckout(stored?.planId === resolvedPlanId && stored.billingInterval === resolvedInterval);
    setSelected(PRICING_PLANS.find((plan) => plan.id === resolvedPlanId) || null);
    clearPendingPricingSelection();
    if (params.has('resume_plan')) {
      params.delete('resume_plan');
      params.delete('billing_interval');
      const clean = `${window.location.pathname}${params.size ? `?${params}` : ''}${window.location.hash}`;
      window.history.replaceState(window.history.state, '', clean);
    }
  }, []);

  const overrides = useMemo(() => pricingOverrides, []);

  /**
   * Plan selection hand-off.
   *
   * A visitor without a session keeps their choice and continues to sign-up
   * with the plan attached. A signed-in visitor opens checkout on this page.
   */
  const selectPlan = async (plan: PricingPlan) => {
    if (selectingPlanId || autoStartCheckout) return;
    setSelectionMessage('');
    setShowPostPaymentConfirmation(false);
    clearSubscriptionConfirmation();
    setSelectingPlanId(plan.id);
    const selection = { planId: plan.id, billingInterval: interval, savedAt: Date.now() };
    trackNexoraFunnel('plan_selection', {
      plan_id: plan.id,
      plan_name: plan.name,
      billing_period: interval,
      next_step: 'account_setup_or_plan_summary',
    });
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (!data.session) {
        savePendingPricingSelection(selection);
        window.location.assign(pricingAuthPath(selection));
        return;
      }
      setAutoStartCheckout(true);
      setSelected(plan);
    } catch (error) {
      setSelectionMessage(
        error instanceof Error
          ? error.message
          : 'Could not check your sign-in status. Retry before continuing.',
      );
    } finally {
      setSelectingPlanId(null);
    }
  };

  const finishInlineCheckout = (message?: string) => {
    setAutoStartCheckout(false);
    setSelected(null);
    setSelectionMessage(message || '');
  };

  return (
    <LandingContentProvider overrides={overrides}>
      <DemoProvider>
        <PricingLandingDocument
          interval={interval}
          setBillingInterval={setBillingInterval}
          selected={selected}
          autoStartCheckout={autoStartCheckout}
          showPostPaymentConfirmation={showPostPaymentConfirmation}
          setAutoStartCheckout={setAutoStartCheckout}
          setShowPostPaymentConfirmation={setShowPostPaymentConfirmation}
          onBackToPlans={() => {
            setAutoStartCheckout(false);
            setShowPostPaymentConfirmation(false);
            setSelected(null);
            clearSubscriptionConfirmation();
            const params = new URLSearchParams(window.location.search);
            params.delete('subscription_confirmed');
            params.delete('confirmed_plan');
            params.delete('billing_interval');
            window.history.replaceState(window.history.state, '', `${window.location.pathname}${params.size ? `?${params}` : ''}${window.location.hash}`);
          }}
          onDismissConfirmation={() => {
            setShowPostPaymentConfirmation(false);
            clearSubscriptionConfirmation();
            const params = new URLSearchParams(window.location.search);
            params.delete('subscription_confirmed');
            params.delete('confirmed_plan');
            params.delete('billing_interval');
            window.history.replaceState(window.history.state, '', `${window.location.pathname}${params.size ? `?${params}` : ''}${window.location.hash}`);
          }}
          onRequireSignIn={() => {
            if (!selected) return;
            const selection = { planId: selected.id, billingInterval: interval, savedAt: Date.now() };
            savePendingPricingSelection(selection);
            window.location.assign(pricingAuthPath(selection));
          }}
          selectPlan={(plan) => {
            if (selectingPlanId || autoStartCheckout) return;
            void selectPlan(plan);
          }}
          selectionMessage={selectionMessage}
          selectingPlanId={selectingPlanId}
          onCheckoutEnded={finishInlineCheckout}
        />
      </DemoProvider>
    </LandingContentProvider>
  );
}
