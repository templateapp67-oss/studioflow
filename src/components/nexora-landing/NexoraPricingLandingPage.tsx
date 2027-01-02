import { PlanPriceTable } from './CommercialFacts';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { DemoProvider } from '../nexora-pricing/DemoProvider';
import {
  marketplaceSplitLabel,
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
import { STATIC_LANDING_MODEL } from '../../lib/nexoraLandingModel';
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
import { QrCommissionSection } from './sections/QrCommissionSection';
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
import type { CheckoutErrorDetails } from '../OwnerPlanBilling';
import { trackNexoraFunnel, trackNexoraMarketingEvent } from '../../lib/nexoraFunnelTracking';
import './nexoraLanding.css';
import './nexoraCommercePricing.css';

const OwnerPlanBilling = lazy(() => import('../OwnerPlanBilling').then(module => ({ default: module.OwnerPlanBilling })));
const CheckoutIssueNotice = lazy(() => import('../OwnerPlanBilling').then(module => ({ default: module.CheckoutIssueNotice })));

/** Navigation for this route. Every entry resolves to a rendered section. */
const PRICING_NAV: LandingNavLink[] = [
  { label: 'Plans', href: '#pricing' },
  { label: 'Compare plans', href: '#comparison' },
  { label: 'QR commission', href: '#qr-commission' },
  { label: 'FAQs', href: '#faq' },
];

const PRICING_EXPLORE_LINKS: LandingNavLink[] = [
  { label: 'Salon management software', href: '/salon-os' },
  { label: 'Website templates', href: '/salon-onboarding#templates' },
  { label: 'About Nexora', href: '/about' },
];

const PRICING_FOOTER_NAV = [
  {
    title: 'Plans',
    links: [
      { label: 'Subscription plans', href: '#pricing' },
      { label: 'Compare plans', href: '#comparison' },
      { label: 'Pricing FAQs', href: '#faq' },
      { label: 'All NEXORA FAQs', href: '/faq', external: true },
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

type ActivePricingSubscription = {
  id?: string | null;
  plan_key: string;
  billing_period: 'trial' | 'days_30' | 'annual' | string;
  starts_at: string;
  ends_at: string | null;
  remaining_days: number | null;
};

type OwnerPricingBillingSnapshot = {
  status: string;
  current_term: ActivePricingSubscription | null;
};

function formatPricingDate(value: string | null | undefined): string {
  if (!value) return 'No expiry date';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    }).format(date);
}

function activeBillingCycle(period: string): string {
  if (period === 'annual') return 'Yearly';
  if (period === 'days_30') return 'Monthly';
  if (period === 'trial') return 'Trial';
  return period.replaceAll('_', ' ');
}

function activePlanDisplayName(planKey: string): string {
  return PRICING_PLANS.find((plan) => plan.id === planKey)?.name
    ?? planKey.replaceAll(/[-_]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function activeDaysRemaining(term: ActivePricingSubscription): number | null {
  if (!term.ends_at) return null;
  const expiry = Date.parse(term.ends_at);
  return Number.isFinite(expiry)
    ? Math.max(0, Math.ceil((expiry - Date.now()) / 86_400_000))
    : null;
}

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
  facts: STATIC_LANDING_MODEL.facts,
  disclosures: STATIC_LANDING_MODEL.disclosures,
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
  checkoutIssue,
  onViewActivePlan,
  onContactSupport,
  activeSubscription,
  subscriptionStatusLoading,
  subscriptionStatusError,
  ownerBillingAvailable,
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
  onCheckoutEnded: (message?: string, issue?: CheckoutErrorDetails | null) => void;
  checkoutIssue: CheckoutErrorDetails | null;
  onViewActivePlan: () => void;
  onContactSupport: () => void;
  activeSubscription: ActivePricingSubscription | null;
  subscriptionStatusLoading: boolean;
  subscriptionStatusError: string;
  ownerBillingAvailable: boolean;
}) {
  const model = useLandingModel();
  const { seo } = model;
  const [showBillingHistory, setShowBillingHistory] = useState(false);

  useEffect(() => {
    trackNexoraMarketingEvent('pricing_plan_view', { page_path: '/pricing' });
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
    upsertMeta('property', 'og:image:width', String(NEXORA_PRICING_SEO.ogImageWidth));
    upsertMeta('property', 'og:image:height', String(NEXORA_PRICING_SEO.ogImageHeight));
    upsertMeta('property', 'og:image:alt', NEXORA_PRICING_SEO.ogImageAlt);
    upsertMeta('name', 'twitter:card', 'summary_large_image');
    upsertMeta('name', 'twitter:title', NEXORA_PRICING_SEO.title);
    upsertMeta('name', 'twitter:description', NEXORA_PRICING_SEO.description);
    upsertMeta('name', 'twitter:image', ogImage);
    upsertMeta('name', 'twitter:image:alt', NEXORA_PRICING_SEO.ogImageAlt);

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
      <div className="sl-page nx-commerce sl-page--subscription-confirmation">
        <main id="sl-main" tabIndex={-1}>
          <section id="pricing" className="sl-section sl-subscription-checkout" aria-label="Activated subscription confirmation">
            <div className="sl-container">
              <Suspense fallback={<p role="status">Loading subscription confirmation…</p>}>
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
                  onDismissConfirmation={() => {
                    setShowBillingHistory(true);
                    onDismissConfirmation();
                  }}
                />
              </Suspense>
            </div>
          </section>
          {selectionMessage ? <p className="sl-container sl-selection-message" role="status">{selectionMessage}</p> : null}
        </main>
      </div>
    );
  }

  return (
    <div className="sl-page nx-commerce">
      <a className="sl-skip" href="#sl-main">
        Skip to main content
      </a>
      <SiteHeader
        links={PRICING_NAV}
        mobileLinks={PRICING_NAV}
        overflowLabel="Explore"
        overflowLinks={PRICING_EXPLORE_LINKS}
        demoLabel="Request a Product Walkthrough"
        currentPath="/pricing"
      />
      <main id="sl-main" tabIndex={-1}>
        <section className="nx-commerce-hero" aria-labelledby="sl-hero-title">
          <div className="sl-container">
            <NexoraBreadcrumbs path="/pricing" />
            <div className="nx-commerce-hero__grid">
              <div>
                <h1 id="sl-hero-title">Choose the right plan for your salon.</h1>
                <p>Compare GST-inclusive monthly and yearly prices and check the features included in each plan before you choose.</p>
                <div className="sl-hero__actions">
                  <a className="sl-btn sl-btn--primary" href="#pricing" onClick={() => trackNexoraFunnel('cta_click', { cta_id: 'view_annual_plans', placement: 'pricing_hero', destination: '#pricing' })}>View Plans</a>
                  <a className="sl-btn sl-btn--secondary" href="#comparison" onClick={() => trackNexoraFunnel('cta_click', { cta_id: 'compare_plan_features', placement: 'pricing_hero', destination: '#comparison' })}>Compare Features</a>
                </div>
              </div>
              <aside className="nx-commerce-hero__note" aria-label="Billing at a glance">
                <h2>Billing at a glance</h2>
                <p>Monthly and yearly prices include GST. Yearly plans are billed in one payment. Plan selection does not charge or activate a subscription.</p>
                <a className="sl-qr-commission-link" href="#qr-commission">Marketplace Partner booking model — Coming Soon (planned {marketplaceSplitLabel})</a>
                <a href="/why-nexora">See Why Nexora Is Different</a>
              </aside>
            </div>
          </div>
        </section>
        {activeSubscription ? (
          <aside id="active-subscription-summary" className="sl-pricing-subscription-summary sl-container" aria-label="Your active subscription">
            <div className="sl-pricing-subscription-summary__heading">
              <CheckCircle2 size={22} aria-hidden="true" />
              <div>
                <strong>Your current plan is active</strong>
                <span>You will not be charged for another plan while this plan is active.</span>
              </div>
            </div>
            <dl className="sl-pricing-subscription-summary__details">
              <div>
                <dt>Active plan</dt>
                <dd>{activePlanDisplayName(activeSubscription.plan_key)} ({activeBillingCycle(activeSubscription.billing_period)})</dd>
              </div>
              <div>
                <dt>Started on</dt>
                <dd>{formatPricingDate(activeSubscription.starts_at)}</dd>
              </div>
              <div>
                <dt>Expires on</dt>
                <dd>{formatPricingDate(activeSubscription.ends_at)}</dd>
              </div>
              <div>
                <dt>Time remaining</dt>
                <dd>{activeDaysRemaining(activeSubscription) === null
                  ? 'No expiry date recorded'
                  : activeDaysRemaining(activeSubscription) === 1
                    ? '1 day remaining'
                    : `${activeDaysRemaining(activeSubscription)} days remaining`}</dd>
              </div>
            </dl>
            <div className="sl-pricing-subscription-summary__rules">
              <strong>What happens if you choose another plan?</strong>
              {activeSubscription.ends_at ? (
                <>
                  <p>Your {activePlanDisplayName(activeSubscription.plan_key)} ({activeBillingCycle(activeSubscription.billing_period)}) plan continues until {formatPricingDate(activeSubscription.ends_at)}. Selecting another Lite, Grow, Standard or Premium monthly/yearly plan now does not create a new order or take another payment.</p>
                  <p>The new plan is <strong>not queued</strong> and will <strong>not activate automatically</strong>. Nexora does not apply an immediate mid-cycle upgrade. Unused days are not credited towards a different plan.</p>
                  <p>After {formatPricingDate(activeSubscription.ends_at)}, choose your next plan and complete payment yourself. The new plan starts after that payment is verified.</p>
                </>
              ) : (
                <p>No expiry date is recorded, so we cannot estimate when a plan change will be available. Please contact Nexora support before making another subscription payment.</p>
              )}
            </div>
          </aside>
        ) : null}
        {subscriptionStatusError ? (
          <p className="sl-container sl-pricing-subscription-error" role="alert">{subscriptionStatusError}</p>
        ) : null}
        {checkoutIssue ? (
          <div className="sl-container sl-pricing-checkout-issue">
            <Suspense fallback={<p role="status">Loading payment status…</p>}>
              <CheckoutIssueNotice
                issue={checkoutIssue}
                actionLabel={checkoutIssue.code === 'ACTIVE_SUBSCRIPTION_LOCKED'
                  ? 'View Active Plan & Schedule'
                  : checkoutIssue.code === 'ORDER_ALREADY_PROCESSED'
                    ? 'Contact NEXORA Support'
                    : 'Back to Plans'}
                onAction={checkoutIssue.code === 'ACTIVE_SUBSCRIPTION_LOCKED'
                  ? onViewActivePlan
                  : checkoutIssue.code === 'ORDER_ALREADY_PROCESSED'
                    ? onContactSupport
                    : onBackToPlans}
              />
            </Suspense>
          </div>
        ) : null}
        {ownerBillingAvailable && (
          <section className="sl-container" aria-label="Subscription receipts">
            <button type="button" className="secondary-action" aria-expanded={showBillingHistory}
              onClick={() => setShowBillingHistory(value => !value)}>
              {showBillingHistory ? 'Close billing history' : 'Open billing history'}
            </button>
            {showBillingHistory && (
              <Suspense fallback={<p role="status">Loading billing history…</p>}>
                <OwnerPlanBilling planId="lite" interval={interval} onBack={onBackToPlans} historyOnly />
              </Suspense>
            )}
          </section>
        )}
        <PricingPlansSection
          interval={interval}
          onIntervalChange={setBillingInterval}
          onSelect={selectPlan}
          busyPlanId={selectingPlanId ?? (autoStartCheckout ? selected?.id ?? null : null)}
          activeSubscription={activeSubscription}
          subscriptionStatusLoading={subscriptionStatusLoading}
          subscriptionStatusError={subscriptionStatusError}
        />
        {selected && autoStartCheckout && !showPostPaymentConfirmation && !activeSubscription && !subscriptionStatusError ? (
          <Suspense fallback={null}>
            <OwnerPlanBilling
              planId={selected.id}
              interval={interval}
              onBack={onBackToPlans}
              autoStartCheckout
              onRequireSignIn={onRequireSignIn}
              onSubscriptionActivated={() => {
                setAutoStartCheckout(false);
                setShowPostPaymentConfirmation(true);
              }}
              onCheckoutEnded={onCheckoutEnded}
            />
          </Suspense>
        ) : null}
        {selectionMessage ? (
          <p className="sl-container sl-selection-message" role="status">
            {selectionMessage}
          </p>
        ) : null}
        <ComparisonSection id="comparison" interval={interval} />
        <section className="sl-section" aria-label="Monthly and yearly price comparison"><div className="sl-container"><PlanPriceTable /></div></section>
        <QrCommissionSection />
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
  const [checkoutIssue, setCheckoutIssue] = useState<CheckoutErrorDetails | null>(null);
  const [activeSubscription, setActiveSubscription] = useState<ActivePricingSubscription | null>(null);
  const [subscriptionStatusLoading, setSubscriptionStatusLoading] = useState(true);
  const [subscriptionStatusError, setSubscriptionStatusError] = useState('');
  const [ownerBillingAvailable, setOwnerBillingAvailable] = useState(false);

  const refreshSubscriptionStatus = useCallback(async (isCurrent: () => boolean = () => true) => {
    setSubscriptionStatusLoading(true);
    setSubscriptionStatusError('');
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session?.user?.id) {
        if (isCurrent()) {
          setActiveSubscription(null);
          setOwnerBillingAvailable(false);
          setSubscriptionStatusError('');
        }
        return;
      }

      // This authenticated RPC resolves the active term by auth.uid(); no
      // client-supplied email or user ID is trusted for subscription ownership.
      const { data, error } = await supabase.rpc('studioflow_owner_billing');
      if (error) {
        const errorCode = typeof error.code === 'string' ? error.code : '';
        if (errorCode === '42501' || /WORKSPACE_ACCESS_DENIED/i.test(error.message || '')) {
          if (isCurrent()) {
            setActiveSubscription(null);
            setOwnerBillingAvailable(false);
          }
          return;
        }
        throw error;
      }

      const snapshot = data as OwnerPricingBillingSnapshot | null;
      const term = snapshot?.current_term ?? null;
      const allowedPeriods = ['trial', 'days_30', 'annual'];
      const startsAt = term ? Date.parse(term.starts_at) : Number.NaN;
      const endsAt = term?.ends_at ? Date.parse(term.ends_at) : null;
      const active = Boolean(
        term &&
        ['active', 'trial'].includes(snapshot?.status ?? '') &&
        allowedPeriods.includes(term.billing_period) &&
        Number.isFinite(startsAt) &&
        startsAt <= Date.now() &&
        (endsAt === null || (Number.isFinite(endsAt) && endsAt > Date.now()))
      );

      if (isCurrent()) {
        setActiveSubscription(active ? term : null);
        setOwnerBillingAvailable(snapshot !== null && typeof snapshot === 'object');
        setSubscriptionStatusError('');
        if (active) setAutoStartCheckout(false);
        if (active && term?.billing_period === 'days_30') setBillingInterval('monthly');
        if (active && term?.billing_period === 'annual') setBillingInterval('annual');
      }
    } catch {
      if (isCurrent()) {
        setActiveSubscription(null);
        setOwnerBillingAvailable(false);
        setSubscriptionStatusError('We could not verify your subscription status. Refresh this page before selecting a plan.');
      }
    } finally {
      if (isCurrent()) setSubscriptionStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    void refreshSubscriptionStatus(() => mounted);
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session?.user) {
        setActiveSubscription(null);
        setSubscriptionStatusError('');
        setOwnerBillingAvailable(false);
        setSubscriptionStatusLoading(false);
        return;
      }
      window.setTimeout(() => {
        if (mounted) void refreshSubscriptionStatus(() => mounted);
      }, 0);
    });
    const refreshOnFocus = () => {
      if (document.visibilityState === 'visible') void refreshSubscriptionStatus(() => mounted);
    };
    window.addEventListener('focus', refreshOnFocus);
    document.addEventListener('visibilitychange', refreshOnFocus);
    return () => {
      mounted = false;
      data.subscription.unsubscribe();
      window.removeEventListener('focus', refreshOnFocus);
      document.removeEventListener('visibilitychange', refreshOnFocus);
    };
  }, [refreshSubscriptionStatus]);

  useEffect(() => {
    if (!activeSubscription?.ends_at) return;
    const expiry = Date.parse(activeSubscription.ends_at);
    if (!Number.isFinite(expiry)) return;
    const checkExpiry = () => {
      if (Date.now() >= expiry) void refreshSubscriptionStatus();
    };
    const timer = window.setInterval(checkExpiry, 60_000);
    return () => window.clearInterval(timer);
  }, [activeSubscription?.ends_at, refreshSubscriptionStatus]);

  // Restore a plan selection that was started before sign-in.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const confirmed = params.get('subscription_confirmed') === '1';
    const confirmation = readSubscriptionConfirmation();
    const confirmedPlan = params.get('confirmed_plan');
    const confirmedInterval = params.get('billing_interval');
    const receiptPaymentId = params.get('subscription_payment_id') || '';
    const durableReceiptLink = /^pay_[A-Za-z0-9]+$/.test(receiptPaymentId) &&
      isPricingPlanId(confirmedPlan) && isBillingInterval(confirmedInterval);
    const savedConfirmationMatchesUrl = Boolean(
      confirmation && confirmation.planId === confirmedPlan && confirmation.billingInterval === confirmedInterval,
    );
    const restoredPlanId = durableReceiptLink
      ? (isPricingPlanId(confirmedPlan) ? confirmedPlan : null)
      : savedConfirmationMatchesUrl ? confirmation?.planId ?? null : null;
    const restoredInterval = durableReceiptLink
      ? (isBillingInterval(confirmedInterval) ? confirmedInterval : null)
      : savedConfirmationMatchesUrl ? confirmation?.billingInterval ?? null : null;
    if (
      confirmed && isPricingPlanId(restoredPlanId) && isBillingInterval(restoredInterval) &&
      (durableReceiptLink || savedConfirmationMatchesUrl)
    ) {
      setBillingInterval(restoredInterval);
      setSelected(PRICING_PLANS.find(plan => plan.id === restoredPlanId) || null);
      setAutoStartCheckout(false);
      setShowPostPaymentConfirmation(true);
      return;
    }

    const entryPlan = params.get('entry_plan');
    if (isEntryPlanId(entryPlan)) {
      clearPendingPricingSelection();
      const entryCard = document.getElementById(`entry-${entryPlan}`);
      const agreement = entryCard?.querySelector<HTMLDetailsElement>('#marketplace-partner-agreement');
      if (agreement) agreement.open = true;
      entryCard?.focus();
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
    if (subscriptionStatusLoading || subscriptionStatusError) {
      setSelectionMessage(subscriptionStatusError || 'Checking your current subscription status. Please retry in a moment.');
      return;
    }
    if (activeSubscription) {
      setSelectionMessage('Your current plan is active. Plan changes are available after it expires.');
      return;
    }
    setSelectionMessage('');
    setCheckoutIssue(null);
    setShowPostPaymentConfirmation(false);
    clearSubscriptionConfirmation();
    setSelectingPlanId(plan.id);
    const selection = { planId: plan.id, billingInterval: interval, savedAt: Date.now() };
    trackNexoraMarketingEvent('pricing_plan_select', { plan_id: plan.id, billing_period: interval });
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

  const finishInlineCheckout = (message?: string, issue?: CheckoutErrorDetails | null) => {
    setAutoStartCheckout(false);
    setSelected(null);
    setSelectionMessage(message || '');
    setCheckoutIssue(issue ?? null);
    if (issue?.code === 'ACTIVE_SUBSCRIPTION_LOCKED') void refreshSubscriptionStatus();
  };

  const viewActivePlanSchedule = () => {
    const scrollToSummary = () => {
      document.getElementById('active-subscription-summary')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    if (activeSubscription) {
      scrollToSummary();
      return;
    }
    void refreshSubscriptionStatus().finally(() => {
      window.requestAnimationFrame(scrollToSummary);
    });
  };

  const contactNexoraSupport = () => {
    const supportPanel = document.querySelector<HTMLDetailsElement>('details.nexora-support');
    if (!supportPanel) return;
    supportPanel.open = true;
    supportPanel.scrollIntoView({ behavior: 'smooth', block: 'center' });
    supportPanel.querySelector<HTMLElement>('summary')?.focus({ preventScroll: true });
  };

  return (
    <LandingContentProvider overrides={overrides}>
      <DemoProvider appearance="commerce">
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
            void refreshSubscriptionStatus();
            clearSubscriptionConfirmation();
            const params = new URLSearchParams(window.location.search);
            params.delete('subscription_confirmed');
            params.delete('confirmed_plan');
            params.delete('subscription_payment_id');
            params.delete('billing_interval');
            window.history.replaceState(window.history.state, '', `${window.location.pathname}${params.size ? `?${params}` : ''}${window.location.hash}`);
          }}
          onDismissConfirmation={() => {
            setShowPostPaymentConfirmation(false);
            void refreshSubscriptionStatus();
            clearSubscriptionConfirmation();
            const params = new URLSearchParams(window.location.search);
            params.delete('subscription_confirmed');
            params.delete('confirmed_plan');
            params.delete('subscription_payment_id');
            params.delete('billing_interval');
            window.history.replaceState(window.history.state, '', `${window.location.pathname}${params.size ? `?${params}` : ''}${window.location.hash}`);
            // Once confirmation is dismissed, continue in the authenticated billing workspace.
            window.location.assign('/?module=38');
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
          checkoutIssue={checkoutIssue}
          onViewActivePlan={viewActivePlanSchedule}
          onContactSupport={contactNexoraSupport}
          activeSubscription={activeSubscription}
          subscriptionStatusLoading={subscriptionStatusLoading}
          subscriptionStatusError={subscriptionStatusError}
          ownerBillingAvailable={ownerBillingAvailable}
        />
      </DemoProvider>
    </LandingContentProvider>
  );
}
