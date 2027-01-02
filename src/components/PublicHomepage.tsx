import { BOOKING_COMMISSION_DISCLOSURE, WebsiteIncluded, VerifiedCustomerStories } from './nexora-landing/CommercialFacts';
import { HoverCard } from "./nexora-pricing/table/FeatureInfoTooltip";
import React, { useEffect } from 'react';
import { ArrowRight, Check, Globe2, LayoutGrid, MessageCircle, Mic2, Smartphone } from 'lucide-react';
import { applyPublicSeoMetadata, NEXORA_HOME_SEO } from '../lib/publicSeo';
import {
  NEXORA_HOME_ANSWERS,
  NEXORA_HOME_AUDIENCE,
  NEXORA_HOME_FAQS,
  NEXORA_HOME_FEATURES,
  NEXORA_HOME_STEPS,
} from '../lib/nexoraHomeContent';
import type { BusinessTypeId } from '../types';
import { NexoraBrandMark } from './nexora/NexoraBrand';
import DeployPlatformHeaderLaneway from './DeployPlatformHeaderLaneway';
import ScrollStack, { ScrollStackItem } from './scroll-stack/ScrollStack';
import './scroll-stack/nexoraPlatformScroll.css';
import { StarBorderWrap } from './StarBorderWrap';
import { NexoraBreadcrumbs } from './nexora-landing/sections/NexoraBreadcrumbs';
import { RogentaraSocialLinks } from './nexora-landing/sections/RogentaraSocialLinks';
import { NEXORA_OFFICIAL_WHATSAPP_URL } from '../lib/whatsappContact';
import { NEXORA_KNOWLEDGE_BASE_URL } from '../lib/nexoraSupport';
import { trackNexoraFunnel, trackNexoraMarketingEvent } from '../lib/nexoraFunnelTracking';
import { entryPlanAuthPath } from '../lib/nexoraPricing';
import { NexoraEcosystemSection } from './nexora/NexoraEcosystemSection';
import { NexoraAiToolsOverview } from './nexora-landing/NexoraAiToolsOverview';
import { CUSTOMER_APP_PUBLIC_PATH } from '../lib/customerApp';
import { NEXORA_BRAND_RELATIONSHIP, ROGENTARA_COMPANY_NAME, ROGENTARA_SHORT_DESCRIPTION } from '../lib/companyIdentity';
import './publicHomepage.css';

export const PUBLIC_SIGNUP_PATH = '/login?auth=signup';

export function templateSignupPath(templateId?: BusinessTypeId) {
  return templateId
    ? `${PUBLIC_SIGNUP_PATH}&template=${encodeURIComponent(templateId)}&create=1`
    : PUBLIC_SIGNUP_PATH;
}

/**
 * Primary navigation. Deliberately short: the header measures its own width and
 * collapses to a menu, and every entry here is a real destination or an anchor
 * that exists on this page.
 */
const navigation = [
  { label: 'Platform', href: '#features' },
  { label: 'Templates', href: '/salon-onboarding#templates' },
  { label: 'Pricing', href: '/pricing' },
  { label: 'Salon Software', href: '/salon-os' },
];

const moreLinks = [
  { label: 'About', href: '/about' },
  { label: 'Customer Web App', href: '/customer-app' },
  { label: 'B2B Beauty Marketplace', href: '/b2b-beauty-marketplace' },
  { label: 'Salon Job Portal', href: '/salon-job-portal' },
  { label: 'Growth Partner Network', href: '/growth-partner-network' },
  { label: 'FAQs', href: '/faq' },
  { label: 'How It Works', href: '#how-it-works' },
  { label: 'Templates', href: '/salon-onboarding#templates' },
  { label: 'Request a Demo', href: '/salon-os#product-demo' },
  { label: 'Salon Onboarding', href: '/salon-onboarding' },
  { label: 'Salon Growth', href: '/salon-growth' },
  { label: 'Partner Rewards', href: '/partner-rewards' },
  { label: 'Growth Partner Rewards', href: '/growth-partner-rewards' },
  { label: 'Privacy', href: '/privacy' },
  { label: 'Help Centre', href: NEXORA_KNOWLEDGE_BASE_URL },
];

const homepageWhatsAppAction = {
  label: 'WhatsApp',
  compactLabel: 'Chat with NEXORA on WhatsApp',
  href: NEXORA_OFFICIAL_WHATSAPP_URL,
  ariaLabel: 'Chat with NEXORA on WhatsApp',
  target: '_blank',
  rel: 'noopener noreferrer',
  icon: <MessageCircle size={16} aria-hidden="true" />,
  dataAttribute: {
    name: 'data-nexora-whatsapp-cta',
    desktopValue: 'desktop-header',
    compactValue: 'mobile-menu',
  },
};

const platformLinks = [
  {
    icon: Globe2,
    title: 'Salon Website Builder',
    description: 'Create a branded salon website, customise your salon details and preview the result before publishing.',
    href: '/salon-onboarding#templates',
    action: 'Explore all templates',
    onClick: undefined,
  },
  {
    icon: LayoutGrid,
    title: 'Salon Management Software',
    description: 'Manage appointments, customer records, staff and service prices. Compare plans for POS billing, inventory, WhatsApp and multi-branch features.',
    href: '/salon-os#platform',
    action: 'Explore management tools',
    onClick: undefined,
  },
  {
    icon: Mic2,
    title: 'AI Voice Booking',
    description: 'Customers can speak to the AI Voice Assistant for booking guidance, then complete an appointment through the official online booking screen. The public assistant does not reserve appointments.',
    href: '/salon-os#ai-voice-booking',
    action: 'Explore AI Voice Booking',
    onClick: () => trackNexoraMarketingEvent('homepage_cta_click', { cta_id: 'explore_ai_voice_booking', placement: 'homepage_platform', destination: '/salon-os#ai-voice-booking' }),
  },
  {
    icon: Smartphone,
    title: 'Customer Web App',
    description: 'A shared customer-facing web app to discover published salons, view services and continue into each salon’s configured booking flow. It is not the salon owner dashboard.',
    href: '/customer-app',
    action: 'Open Customer Web App',
    onClick: undefined,
  },
];

const PRIMARY_CTA_LABEL = 'Explore All 16 Templates';
const PRIMARY_CTA_HREF = '/salon-onboarding#templates';

function SectionHeading({
  id,
  eyebrow,
  title,
  description,
  tone = 'light',
}: {
  id: string;
  eyebrow: string;
  title: string;
  description?: string;
  tone?: 'light' | 'dark';
}) {
  return (
    <div className="max-w-3xl">
      <p className={`nx-t-small font-bold ${tone === 'dark' ? 'nx-gold-on-dark' : 'nx-accent-strong'}`}>{eyebrow}</p>
      <h2 id={id} className={`mt-2 nx-t-heading font-extrabold tracking-tight ${tone === 'dark' ? 'nx-on-dark' : 'nx-ink'}`}>
        {title}
      </h2>
      {description && <p className={`mt-3 nx-t-body ${tone === 'dark' ? 'nx-on-dark-muted' : 'nx-body-ink'}`}>{description}</p>}
    </div>
  );
}

/**
 * Public marketing homepage, also shown to authenticated owners at the site root.
 *
 * Content contract:
 *  · one H1 and clear primary/secondary product actions;
 *  · the template catalogue is intentionally kept on /salon-onboarding only;
 *  · visible answers and FAQs that the JSON-LD graph mirrors exactly;
 *  · every band uses the shared spacing, type, colour and radius tokens.
 */
export function PublicHomepage({ authenticated = false }: { authenticated?: boolean } = {}) {
  useEffect(() => {
    applyPublicSeoMetadata(NEXORA_HOME_SEO);
  }, []);

  const signupLabel = authenticated ? 'Open Workspace' : 'Create My Salon Website';
  const signupHref = authenticated ? '/login' : entryPlanAuthPath('free');

  return (
    <div className="public-homepage min-h-screen antialiased nx-surface">
      <a className="public-skip-link" href="#title">Skip to main content</a>
      <main id="public-main-content" tabIndex={-1}>
        <DeployPlatformHeaderLaneway authenticated={authenticated} />
        {/* 1 · Hero — one H1, one primary action, the LCP image. */}
        <section aria-labelledby="public-home-title" className="relative isolate overflow-hidden border-b nx-border nx-surface-alt">
          <div className="relative mx-auto grid max-w-[1280px] items-center gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:gap-12 lg:px-8 lg:py-14">
            <div className="public-hero-copy min-w-0">
              <NexoraBreadcrumbs path="/" />
              <h1 id="public-home-title" className="mt-4 nx-t-display font-extrabold tracking-[-0.03em] nx-ink" style={{ textWrap: 'balance' }}>
                Run Your Beauty Business. Build Your Brand. Grow with NEXORA.
              </h1>
              <p className="mt-4 max-w-xl nx-t-lead nx-body-ink">Create your salon website, manage bookings, customers and staff, and explore billing and other tools included in your plan. NEXORA also connects you to customer booking, beauty supplies, jobs and partner programmes.</p>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                {authenticated ? (
                  <StarBorderWrap radius={14}>
                    <a href="/login" className="nx-home-btn nx-home-btn--primary">
                      Open Workspace <ArrowRight size={17} aria-hidden="true" />
                    </a>
                  </StarBorderWrap>
                ) : (
                  <StarBorderWrap radius={14}>
                    <a href={signupHref} onClick={() => trackNexoraMarketingEvent('free_forever_click', { placement: 'homepage_hero' })} className="nx-home-btn nx-home-btn--primary">
                      Start Free <ArrowRight size={17} aria-hidden="true" />
                    </a>
                  </StarBorderWrap>
                )}
                <HoverCard className="public-homepage__template-preview" label="Salon website templates" trigger={
                  <StarBorderWrap radius={12}>
                  <a href={PRIMARY_CTA_HREF} onClick={() => trackNexoraMarketingEvent('homepage_cta_click', { cta_id: 'explore_16_templates', placement: 'homepage_hero', destination: PRIMARY_CTA_HREF })} className="nx-home-btn nx-home-btn--secondary">
                    Explore All 16 Templates <ArrowRight size={16} aria-hidden="true" />
                  </a>
                </StarBorderWrap>
                }>
                  <p>Choose from 16 designs across 15 categories.</p>
                  <a className="font-bold underline" href={PRIMARY_CTA_HREF}>Browse salon designs</a>
                </HoverCard>
                <a href="/salon-os" onClick={() => trackNexoraMarketingEvent('homepage_cta_click', { cta_id: 'explore_nexora', placement: 'homepage_hero', destination: '/salon-os' })} className="nx-home-btn nx-home-btn--quiet">
                  Explore NEXORA <ArrowRight size={16} aria-hidden="true" />
                </a>
              </div>
              <div className="mt-4 flex flex-wrap gap-2" aria-label="NEXORA starting options">
                <a href="/pricing#entry-free" className="rounded-full border nx-border nx-surface px-3 py-2 nx-t-small font-semibold nx-ink" onClick={() => trackNexoraMarketingEvent('homepage_cta_click', { cta_id: 'free_details', placement: 'homepage_offer_labels', destination: '/pricing#entry-free' })}>Free Forever</a>
                <a href="/pricing#entry-trial" className="rounded-full border nx-border nx-surface px-3 py-2 nx-t-small font-semibold nx-ink" onClick={() => trackNexoraMarketingEvent('homepage_cta_click', { cta_id: 'trial_details', placement: 'homepage_offer_labels', destination: '/pricing#entry-trial' })}>14-Day Standard Trial</a>
              </div>
              <p className="mt-3 nx-t-small nx-muted">{BOOKING_COMMISSION_DISCLOSURE}</p>
              <p className="mt-3 nx-t-small nx-muted">Free Forever is separate from the one-time 14-day Standard Trial and the free salon website offer. Eligible salons can try Standard for ₹0. No card is required and there is no automatic charge. Standard usage limits apply.</p>
              <a
                data-nexora-whatsapp-cta="hero"
                href={NEXORA_OFFICIAL_WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="nx-home-btn nx-home-btn--quiet mt-3"
              >
                <MessageCircle size={17} aria-hidden="true" />
                Questions? Chat with NEXORA on WhatsApp
              </a>
              <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border nx-border nx-surface px-4 py-3">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="nx-t-small font-bold nx-ink">Looking for a salon?</p>
                  <p className="mt-1 nx-t-small nx-body-ink">Find salons, book appointments and see your bookings.</p>
                </div>
                <a href={CUSTOMER_APP_PUBLIC_PATH} className="nx-home-btn nx-home-btn--secondary"
                  onClick={() => { trackNexoraMarketingEvent('customer_app_open', { placement: 'homepage_hero' }); trackNexoraFunnel('cta_click', { cta_id: 'open_customer_app', placement: 'homepage_hero', destination: CUSTOMER_APP_PUBLIC_PATH }); }}>
                  <Smartphone size={17} aria-hidden="true" /> Open Customer App
                </a>
              </div>
              <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 nx-t-small font-semibold nx-body-ink" aria-label="SalonOS benefits">
                <li className="inline-flex items-center gap-1.5"><Check size={14} className="nx-success" aria-hidden="true" /> Online customer booking</li>
                <li className="inline-flex items-center gap-1.5"><Check size={14} className="nx-success" aria-hidden="true" /> Salon owner workspace</li>
                <li className="inline-flex items-center gap-1.5"><Check size={14} className="nx-success" aria-hidden="true" /> No coding required</li>
              </ul>
            </div>

            <div className="public-hero-media mx-auto min-w-0 w-full max-w-[560px] lg:mx-0">
              <div className="overflow-hidden rounded-3xl border nx-border nx-surface shadow-[0_18px_50px_rgba(59,36,49,0.12)]">
                <div className="border-b nx-border px-5 py-4">
                  <p className="nx-t-caption font-bold nx-accent-strong">NEXORA SALONOS · OWNER WORKSPACE</p>
                  <h2 className="mt-2 nx-t-heading font-extrabold nx-ink">Your salon operations, connected.</h2>
                  <p className="mt-2 nx-t-small nx-body-ink">An illustrative overview of the core salon-management product.</p>
                </div>
                <div className="grid grid-cols-2 gap-3 p-4 sm:p-5">
                  {[
                    ['Appointments', 'Bookings and availability'],
                    ['Customers', 'Profiles and visit records'],
                    ['Team', 'Staff and schedules'],
                    ['Operations', 'Billing and plan-based tools'],
                  ].map(([title, description]) => (
                    <article key={title} className="min-w-0 rounded-2xl border nx-border nx-surface-alt p-4">
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-full nx-surface-deep nx-on-dark"><Check size={15} aria-hidden="true" /></span>
                      <h3 className="mt-3 nx-t-small font-bold nx-ink">{title}</h3>
                      <p className="mt-1 nx-t-caption nx-body-ink">{description}</p>
                    </article>
                  ))}
                </div>
                <div className="mx-4 mb-4 rounded-xl nx-surface-deep px-4 py-3 nx-on-dark sm:mx-5 sm:mb-5">
                  <p className="nx-t-caption font-bold nx-gold-on-dark">ONE CORE PRODUCT</p>
                  <p className="mt-1 nx-t-small nx-on-dark-muted">Explore SalonOS features and compare plan-specific capabilities.</p>
                  <a href="/salon-os#platform" className="mt-3 inline-flex items-center gap-2 nx-t-small font-bold nx-gold-on-dark">Explore SalonOS <ArrowRight size={14} aria-hidden="true" /></a>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="features" aria-labelledby="features-title" className="nx-section nx-surface">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
            <SectionHeading id="features-title" eyebrow="NEXORA SalonOS platform" title="Your website, booking app and owner workspace" />
            <ScrollStack
              className="nexora-platform-scroll"
              itemDistance={110}
              itemStackDistance={24}
              stackPosition="15%"
              itemScale={0.04}
              baseScale={0.9}
              dimAmount={0.14}
              blurAmount={0}
              holdDistance={160}
              smoothScroll={false}
              useWindowScroll
            >
              {platformLinks.map(({ icon: Icon, title, description, href, action, onClick }) => (
                <ScrollStackItem key={title} itemClassName="nexora-platform-scroll__item">
                  <article className="nx-home-platform__card nexora-platform-scroll__content">
                    <Icon size={24} aria-hidden="true" />
                    <h3 className="nx-t-lead font-bold">{title}</h3>
                    <p className="nx-t-body nx-body-ink">{description}</p>
                    <a href={href} onClick={onClick} className="nx-home-platform__link">
                      {action} <ArrowRight size={16} aria-hidden="true" />
                    </a>
                  </article>
                </ScrollStackItem>
              ))}
            </ScrollStack>
            <details className="nx-home-platform__details">
              <summary className="nx-t-body font-bold">What can I manage with SalonOS?</summary>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {NEXORA_HOME_FEATURES.map((feature) => (
                  <article key={feature.title} className="rounded-2xl border nx-border p-4">
                    <h3 className="nx-t-small font-bold nx-ink">{feature.title}</h3>
                    <p className="mt-1.5 nx-t-small nx-body-ink">{feature.description}</p>
                  </article>
                ))}
              </div>
              <p className="mt-4 nx-t-small nx-body-ink">Built for {NEXORA_HOME_AUDIENCE.join(', ').toLowerCase()}.</p>
            </details>
            <div className="mt-5 flex flex-wrap gap-3">
              <a href="/pricing" className="nx-home-btn nx-home-btn--secondary">Compare Plans</a>
              <a href="/salon-os#product-demo" className="nx-home-btn nx-home-btn--secondary">Request a Demo <ArrowRight size={16} aria-hidden="true" /></a>
            </div>
          </div>
        </section>

        <NexoraAiToolsOverview variant="homepage" />
        <NexoraEcosystemSection />

        {/* 2 · Straight answers — direct, quotable paragraphs for answer engines. */}
        <section id="straight-answers" aria-labelledby="straight-answers-title" className="nx-section nx-surface">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
            <SectionHeading
              id="straight-answers-title"
              eyebrow="Straight answers"
              title="What NEXORA SalonOS is, what it costs and how fast you can publish"
              description="What is included, how pricing works and what you can manage after publishing."
            />
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              {NEXORA_HOME_ANSWERS.map((entry) => (
                <article key={entry.id} className="rounded-2xl border nx-border nx-surface-tint p-5">
                  <h3 className="nx-t-lead font-bold nx-ink">{entry.question}</h3>
                  <p data-answer-snippet className="mt-2 nx-t-body nx-body-ink">{entry.answer}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 4 · Three-step launch process — mirrors the HowTo node. */}
        <section id="how-it-works" aria-labelledby="how-it-works-title" className="nx-section nx-surface-deep">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
            <SectionHeading
              id="how-it-works-title"
              eyebrow="Your website launch, step by step"
              title="How it works"
              description="Three steps between your salon and a published website. No designer, no developer and no plugin setup."
              tone="dark"
            />
            <ol className="mt-6 grid gap-4 md:grid-cols-3">
              {NEXORA_HOME_STEPS.map((step) => (
                <li key={step.number} data-howto-step className="rounded-2xl border border-white/15 p-5">
                  <p className="nx-t-small font-bold nx-gold-on-dark">Step {step.number}</p>
                  <h3 className="mt-1 nx-t-lead font-bold nx-on-dark">{step.title}</h3>
                  <p className="mt-2 nx-t-body nx-on-dark-muted">{step.description}</p>
                </li>
              ))}
            </ol>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <StarBorderWrap radius={12}><a href={PRIMARY_CTA_HREF} onClick={() => trackNexoraMarketingEvent('homepage_cta_click', { cta_id: 'explore_16_templates', placement: 'homepage_how_it_works', destination: PRIMARY_CTA_HREF })} className="nx-home-btn nx-home-btn--primary">{PRIMARY_CTA_LABEL}</a></StarBorderWrap>
              <StarBorderWrap radius={12}><a href={signupHref} onClick={() => trackNexoraFunnel('cta_click', { cta_id: 'create_salon_website', placement: 'homepage_how_it_works', destination: signupHref })} className="nx-home-btn nx-home-btn--secondary">{signupLabel}</a></StarBorderWrap>
            </div>
          </div>
        </section>

        {/* 6 · Visible FAQ. Every question is also in the FAQPage node. */}
        <section id="home-faq" aria-labelledby="home-faq-title" className="nx-section nx-surface-alt border-y nx-border">
          <div className="mx-auto grid max-w-[1280px] gap-6 px-4 sm:px-6 lg:grid-cols-[0.8fr_1.2fr] lg:px-8">
            <div>
              <SectionHeading
                id="home-faq-title"
                eyebrow="FAQ · Questions salon owners ask"
                title="Frequently asked questions"
                description="Answers about pricing, website setup and what you can manage after publishing."
              />
              <StarBorderWrap radius={12} className="mt-5"><a href={PRIMARY_CTA_HREF} onClick={() => trackNexoraMarketingEvent('homepage_cta_click', { cta_id: 'explore_16_templates', placement: 'homepage_faq', destination: PRIMARY_CTA_HREF })} className="nx-home-btn nx-home-btn--primary">{PRIMARY_CTA_LABEL}</a></StarBorderWrap>
            </div>
            <div className="divide-y rounded-2xl border nx-border nx-surface">
              {NEXORA_HOME_FAQS.map((faq, index) => (
                <details key={faq.question} data-faq-item className="group px-4 py-3" open={index === 0}>
                  <summary className="cursor-pointer nx-t-body font-bold nx-ink marker:nx-accent">
                    {faq.question}
                  </summary>
                  <p className="mt-2 nx-t-body nx-body-ink">{faq.answer}</p>
                </details>
              ))}
            </div>
          </div>
          <div className="mx-auto mt-5 max-w-[1280px] px-4 sm:px-6 lg:px-8">
            <a href="/faq" className="inline-flex items-center gap-2 font-bold nx-accent-strong hover:underline">Browse all 54 NEXORA FAQs <ArrowRight size={16} aria-hidden="true" /></a>
          </div>
        </section>

        <WebsiteIncluded />
        <VerifiedCustomerStories />
        {/* 7 · Partner rewards and the Jaipur salon awards — one recognition band. */}
        <section id="jaipur-awards" aria-labelledby="jaipur-awards-title" className="nx-section nx-surface-deep">
          <div className="mx-auto grid max-w-[1280px] gap-6 px-4 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:px-8">
            <div>
              <p className="nx-t-caption font-bold nx-gold-on-dark">NEXORA TOP SALON JAIPUR AWARDS</p>
              <h2 id="jaipur-awards-title" className="mt-2 nx-t-heading font-extrabold nx-on-dark">
                Your growth deserves recognition.
              </h2>
              <p className="mt-3 max-w-xl nx-t-body nx-on-dark-muted">
                Explore conditional NEXORA partner rewards and programme eligibility. No award or customer achievement is claimed.
              </p>
              <a href="/partner-rewards" onClick={() => trackNexoraFunnel('cta_click', { cta_id: 'explore_partner_rewards', placement: 'homepage_awards', destination: '/partner-rewards' })} className="nx-home-btn nx-home-btn--secondary mt-5">
                Explore Partner Rewards &amp; Recognition <ArrowRight size={15} aria-hidden="true" />
              </a>
            </div>
            {/* The poster is a 1600px-wide SVG. Its box is capped three ways so it
                can never widen a grid track: min-w-0 on the wrapper, the width and
                max-width utilities, and an inline cap that also holds while the
                stylesheet is still loading (the no-script render). The width and
                height attributes keep the 8:5 aspect ratio reserved. */}
            <div className="min-w-0 w-full" style={{ minWidth: 0, maxWidth: '100%' }}>
              <img
                src="/nexora-jaipur-awards/top-salon-jaipur-awards.svg"
                alt="NEXORA Top Salon Jaipur Awards poster"
                width={1600}
                height={1000}
                loading="lazy"
                decoding="async"
                style={{ width: '100%', maxWidth: '100%', height: 'auto' }}
                className="w-full max-w-full rounded-2xl border border-white/20"
              />
            </div>
          </div>
        </section>

        <section aria-labelledby="why-nexora-home-title" className="nx-section-tight nx-surface">
          <div className="mx-auto flex max-w-[1280px] flex-col items-start justify-between gap-4 px-4 sm:px-6 lg:flex-row lg:items-center lg:px-8">
            <div>
              <h2 id="why-nexora-home-title" className="nx-t-heading font-extrabold nx-ink">Why Nexora?</h2>
              <p className="mt-2 nx-t-body nx-body-ink">Compare booking fees, annual savings and the tools your salon needs to grow.</p>
            </div>
            <a href="/why-nexora" className="nx-home-btn nx-home-btn--secondary">Compare Nexora <ArrowRight size={16} aria-hidden="true" /></a>
          </div>
        </section>

        {/* 8 · Closing action band. */}
        <section aria-labelledby="closing-title" className="nx-section-tight nx-surface">
          <div className="mx-auto flex max-w-[1280px] flex-col items-start justify-between gap-4 px-4 sm:px-6 lg:flex-row lg:items-center lg:px-8">
            <div>
              <h2 id="closing-title" className="nx-t-heading font-extrabold nx-ink">Ready to build your salon’s online presence?</h2>
              <p className="mt-2 nx-t-body nx-body-ink">See the full website catalogue on the dedicated templates page, then choose a design that fits your business.</p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <StarBorderWrap radius={12}><a href={PRIMARY_CTA_HREF} onClick={() => trackNexoraFunnel('cta_click', { cta_id: 'explore_16_templates', placement: 'homepage_closing', destination: PRIMARY_CTA_HREF })} className="nx-home-btn nx-home-btn--primary">{PRIMARY_CTA_LABEL} <ArrowRight size={16} aria-hidden="true" /></a></StarBorderWrap>
              <StarBorderWrap radius={12}><a href={signupHref} onClick={() => trackNexoraFunnel('cta_click', { cta_id: 'create_salon_website', placement: 'homepage_closing', destination: signupHref })} className="nx-home-btn nx-home-btn--secondary">{signupLabel}</a></StarBorderWrap>
            </div>
          </div>
        </section>
      </main>

      <footer className="nx-surface-deep nx-on-dark-muted">
        <div className="mx-auto grid max-w-[1280px] gap-8 px-4 py-10 sm:px-6 md:grid-cols-2 lg:grid-cols-4 lg:px-8">
          <div>
            <a href="/" aria-label="NEXORA Salon OS home" className="inline-flex items-center gap-2.5">
              <NexoraBrandMark size="md" />
              <span className="flex flex-col leading-none">
                <span className="nx-t-lead font-black uppercase tracking-[0.18em] nx-on-dark">NEXORA</span>
                <span className="mt-1 nx-t-caption font-bold uppercase tracking-[0.18em] nx-gold-on-dark">Salon OS</span>
              </span>
            </a>
            <p className="mt-4 nx-t-small">
              Salon websites and salon management software for Indian beauty and wellness businesses.
            </p>
            <p className="mt-4 nx-t-small font-bold">{ROGENTARA_COMPANY_NAME}</p>
            <p className="mt-1 nx-t-small">{ROGENTARA_SHORT_DESCRIPTION}</p>
            <p className="mt-2 nx-t-caption">{NEXORA_BRAND_RELATIONSHIP}</p>
          </div>
          <nav aria-label="Footer product navigation">
            <h2 className="nx-t-small font-bold nx-on-dark">Product</h2>
            <ul className="mt-3 grid gap-2 nx-t-small">
              {navigation.map((item) => <li key={item.href}><a href={item.href} className="hover:underline">{item.label}</a></li>)}
              <li><a href={CUSTOMER_APP_PUBLIC_PATH} className="hover:underline">Customer App</a></li>
              <li><a href="/about" className="hover:underline">About Rogentara</a></li>
              <li><a href="/why-nexora" className="hover:underline">Compare Nexora</a></li>
              <li><a href="/privacy" className="hover:underline">Privacy</a></li>
              <li><a href="/faq" className="hover:underline">All FAQs</a></li>
            </ul>
          </nav>
          <nav aria-label="Template page navigation">
            <h2 className="nx-t-small font-bold nx-on-dark">Templates</h2>
            <ul className="mt-3 grid gap-2 nx-t-small">
              <li><a href="/salon-onboarding#templates" className="font-bold nx-gold-on-dark hover:underline">Explore all 16 templates</a></li>
              <li><a href="/salon-onboarding" className="hover:underline">Website customisation &amp; publishing</a></li>
            </ul>
          </nav>
          <div>
            <h2 className="nx-t-small font-bold nx-on-dark">Talk to NEXORA</h2>
            <p className="mt-3 nx-t-small">Questions about a template, a plan or the Android app?</p>
            <div className="mt-3 flex flex-col gap-2">
              <a
                data-nexora-whatsapp-cta="footer"
                href={NEXORA_OFFICIAL_WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="nx-home-btn nx-home-btn--quiet nx-on-dark-muted"
              >
                <MessageCircle size={17} aria-hidden="true" /> WhatsApp Support
              </a>
              <a href={NEXORA_KNOWLEDGE_BASE_URL} target="_blank" rel="noopener noreferrer" className="nx-home-btn nx-home-btn--quiet nx-on-dark-muted">
                Help Centre
              </a>
              <a href={signupHref} className="nx-home-btn nx-home-btn--secondary">{signupLabel} <ArrowRight size={15} aria-hidden="true" /></a>
            </div>
            <RogentaraSocialLinks className="mt-4" />
          </div>
        </div>
        <div className="mx-auto flex max-w-[1280px] flex-col gap-2 border-t border-white/10 px-4 py-5 nx-t-caption sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <p>© 2026 Rogentara Technologies Private Limited. All rights reserved.</p>
          <p>Made in Jaipur for salons, spas and beauty professionals.</p>
        </div>
      </footer>

    </div>
  );
}

export default PublicHomepage;
