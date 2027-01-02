import { BOOKING_COMMISSION_DISCLOSURE } from './CommercialFacts';
import { useEffect, useState } from 'react';
import AnimatedContent from '../AnimatedContent';
import { DemoProvider } from '../nexora-pricing/DemoProvider';
import { OwnerPlanBilling } from '../OwnerPlanBilling';
import { supabase } from '../../lib/supabase';
import { trackNexoraFunnel } from '../../lib/nexoraFunnelTracking';
import {
  PRICING_PLANS,
  clearSubscriptionConfirmation,
  pricingAuthPath,
  savePendingPricingSelection,
  readSubscriptionConfirmation,
  type BillingInterval,
  type PricingPlan,
} from '../../lib/nexoraPricing';
import {
  clearRouteJsonLd,
  NEXORA_PUBLIC_ORIGIN,
  setCanonicalLink,
  setRobotsMeta,
} from '../../lib/publicSeo';
import { NEXORA_LANDING_SEO, nexoraSalonLandingSchema } from '../../lib/nexoraLandingContent';
import { STATIC_LANDING_MODEL } from '../../lib/nexoraLandingModel';
import { LandingContentProvider, useLandingModel } from './LandingContentProvider';
import { SiteHeader } from './sections/SiteHeader';
import { HeroSection } from './sections/HeroSection';
import { NexoraVoiceBookingInfo } from './NexoraVoiceBookingInfo';
import { CustomerAppExperienceSection } from './sections/CustomerAppExperienceSection';
import { ProductProofStrip, BookingWorkflowProof, PricingDecisionProof } from './sections/NexoraDecisionProof';
import { BusinessTypesSection } from './sections/BusinessTypesSection';
import { ProblemSolutionSection } from './sections/ProblemSolutionSection';
import { FeatureSections } from './sections/FeatureSections';
import { HowItWorksSection } from './sections/HowItWorksSection';
import { PricingSection } from './sections/PricingSection';
import { PricingDetailPointer } from './sections/PricingDetailPointer';
import { OperationsSection } from './sections/OperationsSection';
import { BenefitsSection } from './sections/BenefitsSection';
import { TestimonialSection } from './sections/TestimonialSection';
import { FaqSection } from './sections/FaqSection';
import { FinalCtaSection } from './sections/FinalCtaSection';
import { SiteFooter } from './sections/SiteFooter';
import { MobileActionBar } from './sections/MobileActionBar';
import './nexoraLanding.css';

/**
 * Page metadata.
 *
 * The prerendered document already carries the reviewed title, description,
 * canonical URL and Open Graph image, so the build never needs the network.
 * When the published `site_settings` row is available the same metadata is
 * refreshed in the browser from the database.
 */
// Keep the reviewed product/commercial facts from being replaced after
// hydration by older CMS rows. Approved testimonials and non-commercial
// editorial/navigation content continue to use the existing content provider.
const SALON_PRICING_OVERRIDES = {
  plans: PRICING_PLANS.map((plan) => ({ ...plan })),
  seo: NEXORA_LANDING_SEO,
  featureGroups: STATIC_LANDING_MODEL.featureGroups,
  catalogue: STATIC_LANDING_MODEL.catalogue,
  featureItems: STATIC_LANDING_MODEL.featureItems,
  comparisonGroups: STATIC_LANDING_MODEL.comparisonGroups,
  entitlements: STATIC_LANDING_MODEL.entitlements,
  facts: STATIC_LANDING_MODEL.facts,
  faqs: STATIC_LANDING_MODEL.faqs,
  disclosures: STATIC_LANDING_MODEL.disclosures,
};

function LandingDocument() {
  const model = useLandingModel();
  const { seo } = model;
  const [interval, setBillingInterval] = useState<BillingInterval>('annual');
  const [selected, setSelected] = useState<PricingPlan | null>(null);
  const [autoStartCheckout, setAutoStartCheckout] = useState(false);
  const [showPostPaymentConfirmation, setShowPostPaymentConfirmation] = useState(false);
  const [isSelecting, setIsSelecting] = useState(false);
  const [selectionMessage, setSelectionMessage] = useState('');

  // Match /pricing: restore the confirmation after Razorpay redirects or the
  // browser refreshes, but only when the query marker matches the session record.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const confirmation = readSubscriptionConfirmation();
    const confirmedPlan = params.get('confirmed_plan');
    const confirmedInterval = params.get('billing_interval');
    const paymentId = params.get('subscription_payment_id') || '';
    const matchedSavedState = confirmation && confirmation.planId === confirmedPlan && confirmation.billingInterval === confirmedInterval;
    const durableReceiptLink = /^pay_[A-Za-z0-9]+$/.test(paymentId) &&
      PRICING_PLANS.some(plan => plan.id === confirmedPlan) && ['annual', 'monthly'].includes(confirmedInterval || '');
    if (params.get('subscription_confirmed') === '1' && (matchedSavedState || durableReceiptLink)) {
      const planId = confirmedPlan as PricingPlan['id'];
      const billingInterval = confirmedInterval as BillingInterval;
      setBillingInterval(billingInterval);
      setSelected(PRICING_PLANS.find((plan) => plan.id === planId) || null);
      setAutoStartCheckout(false);
      setShowPostPaymentConfirmation(true);
    }
  }, []);

  const clearConfirmationFromUrl = () => {
    const params = new URLSearchParams(window.location.search);
    params.delete('subscription_confirmed');
    params.delete('confirmed_plan');
    params.delete('billing_interval');
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${params.size ? `?${params}` : ''}${window.location.hash}`,
    );
  };

  useEffect(() => {
    const pageTitle = seo.title;
    const pageDescription = seo.description;
    const canonicalUrl = `${NEXORA_PUBLIC_ORIGIN}${seo.canonicalPath}`;
    const ogImage = seo.ogImagePath.startsWith('http')
      ? seo.ogImagePath
      : `${NEXORA_PUBLIC_ORIGIN}${seo.ogImagePath}`;

    document.title = pageTitle;
    const upsertMeta = (selector: string, attribute: 'name' | 'property', key: string, content: string) => {
      let node = document.head.querySelector<HTMLMetaElement>(selector);
      if (!node) {
        node = document.createElement('meta');
        node.setAttribute(attribute, key);
        document.head.appendChild(node);
      }
      node.content = content;
    };
    upsertMeta('meta[name="description"]', 'name', 'description', pageDescription);
    setRobotsMeta('index,follow');
    upsertMeta('meta[property="og:type"]', 'property', 'og:type', 'website');
    upsertMeta('meta[property="og:site_name"]', 'property', 'og:site_name', 'NEXORA SALONOS');
    upsertMeta('meta[property="og:title"]', 'property', 'og:title', pageTitle);
    upsertMeta('meta[property="og:description"]', 'property', 'og:description', pageDescription);
    upsertMeta('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
    upsertMeta('meta[property="og:image"]', 'property', 'og:image', ogImage);
    upsertMeta('meta[property="og:image:alt"]', 'property', 'og:image:alt', 'NEXORA SALONOS salon management software');
    upsertMeta('meta[name="twitter:card"]', 'name', 'twitter:card', 'summary_large_image');
    upsertMeta('meta[name="twitter:title"]', 'name', 'twitter:title', pageTitle);
    upsertMeta('meta[name="twitter:description"]', 'name', 'twitter:description', pageDescription);
    upsertMeta('meta[name="twitter:image"]', 'name', 'twitter:image', ogImage);

    setCanonicalLink(canonicalUrl);

    clearRouteJsonLd('nexora-salonos-jsonld');
    let script = document.getElementById('nexora-salonos-jsonld') as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement('script');
      script.id = 'nexora-salonos-jsonld';
      script.type = 'application/ld+json';
      document.head.appendChild(script);
    }
    script.textContent = JSON.stringify(
      nexoraSalonLandingSchema(NEXORA_PUBLIC_ORIGIN, {
        faqs: model.faqs,
        plans: model.plans.map((plan) => ({ annualTotal: plan.annualTotal })),
        description: pageDescription,
        canonicalPath: seo.canonicalPath,
      }),
    );
  }, [seo, model.faqs, model.plans]);

  /**
   * Keep /salon-os plan selection and checkout on the exact same path as /pricing:
   * preserve the selected billing interval for sign-up, then use OwnerPlanBilling
   * for the authoritative Razorpay order creation and payment verification.
   */
  const selectPlan = async (plan: PricingPlan) => {
    setSelectionMessage('');
    setShowPostPaymentConfirmation(false);
    clearSubscriptionConfirmation();
    setIsSelecting(true);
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
      setIsSelecting(false);
    }
  };

  if (selected && (autoStartCheckout || showPostPaymentConfirmation)) {
    return (
      <div className="sl-page sl-page--direct-test-checkout">
        <main id="sl-main" tabIndex={-1}>
          <section id="pricing" className="sl-section sl-subscription-checkout"
            aria-label={showPostPaymentConfirmation ? 'Activated subscription confirmation' : 'Razorpay TEST checkout'}>
            <div className="sl-container">
              <OwnerPlanBilling
                planId={selected.id}
                interval={interval}
                onBack={() => {
                  setAutoStartCheckout(false);
                  setShowPostPaymentConfirmation(false);
                  setSelected(null);
                  clearSubscriptionConfirmation();
                  clearConfirmationFromUrl();
                }}
                onRequireSignIn={() => {
                  const selection = { planId: selected.id, billingInterval: interval, savedAt: Date.now() };
                  savePendingPricingSelection(selection);
                  window.location.assign(pricingAuthPath(selection));
                }}
                autoStartCheckout={autoStartCheckout}
                showPostPaymentConfirmation={showPostPaymentConfirmation}
                onSubscriptionActivated={() => {
                  setAutoStartCheckout(false);
                  setShowPostPaymentConfirmation(true);
                }}
                onDismissConfirmation={() => {
                  // The permanent, authenticated receipt lives in the existing owner billing workspace.
                  window.location.assign('/?module=38');
                }}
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
      <SiteHeader currentPath="/salon-os" />
      <main id="sl-main" tabIndex={-1}>
        <AnimatedContent trigger="mount" distance={32} duration={0.65} style={{ visibility: 'visible' }}>
          <HeroSection secondaryAction="demo" secondaryLabel="Request a Product Walkthrough" />
        </AnimatedContent>
        <ProductProofStrip />
        <BusinessTypesSection aliasId="salon-categories" />
        <ProblemSolutionSection />
        <FeatureSections aliasId="platform" />
        <section className="sl-section" aria-labelledby="feature-access-title"><div className="sl-container">
          <h2 id="feature-access-title">Feature availability</h2>
          <p>Access varies by plan and configuration. Unverified functionality is not advertised as included.</p>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Feature availability table">
            <table className="w-full text-left text-sm"><thead><tr>{['Feature','Included','Add-on','Coming soon / not confirmed'].map(label => <th scope="col" className="p-3 border-b" key={label}>{label}</th>)}</tr></thead><tbody>
            {[
              ['Memberships and packages','Grow, Standard, Premium','—','—'],
              ['Loyalty and retention','Standard, Premium retention tools','—','Dedicated loyalty entitlement not confirmed'],
              ['Staff commissions','—','—','Dedicated commission ledger and payouts not confirmed'],
              ['Payroll','Grow (basic), Standard, Premium','—','—'],
              ['SMS/email campaigns','—','—','Dedicated bulk marketing campaigns not confirmed'],
              ['Multi-branch','Premium','Not available for Standard','—'],
              ['Reports','Lite (basic), Grow, Standard, Premium','—','—'],
              ['WhatsApp','Grow (basic reminders), Standard and Premium (API access)','—','Provider setup and consent required'],
            ].map(([feature,...statuses]) => <tr key={feature}><th scope="row" className="p-3 border-b">{feature}</th>{statuses.map((status,index) => <td key={index} className="p-3 border-b">{status}</td>)}</tr>)}
            </tbody></table>
          </div>
          <p className="mt-3">Other platforms also provide these workflows. <a className="underline" href="https://salonist.io/">Salonist</a> advertises payroll and integrations, and describes <a className="underline" href="https://salonist.io/features/membership-program">membership and loyalty benefits</a>. Compare the exact scope, plan and local terms.</p>
          <p className="mt-3">{BOOKING_COMMISSION_DISCLOSURE}</p>
          <a className="underline" href="/pricing#comparison">Compare plan features</a>
        </div></section>
        <BookingWorkflowProof />
        <NexoraVoiceBookingInfo />
        <CustomerAppExperienceSection />
        <HowItWorksSection />
        <PricingDecisionProof />
        <PricingSection
          interval={interval}
          onIntervalChange={setBillingInterval}
          onSelect={(plan) => {
            if (!isSelecting) void selectPlan(plan);
          }}
        />
        {selectionMessage ? <p className="sl-container sl-selection-message" role="status">{selectionMessage}</p> : null}
        <PricingDetailPointer />
        <OperationsSection />
        <BenefitsSection />
        <TestimonialSection />
        <FaqSection />
        <FinalCtaSection />
      </main>
      <SiteFooter />
      <MobileActionBar />
    </div>
  );
}

export function NexoraSalonLandingPage() {
  return (
    <LandingContentProvider overrides={SALON_PRICING_OVERRIDES}>
      <DemoProvider appearance="commerce">
        <LandingDocument />
      </DemoProvider>
    </LandingContentProvider>
  );
}
