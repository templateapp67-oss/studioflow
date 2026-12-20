import React, { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { ArrowRight, Check, Clock3, Globe2, LayoutGrid, MessageCircle, Smartphone } from 'lucide-react';
import { NEXORA_PUBLIC_TEMPLATES, NEXORA_PUBLIC_TEMPLATES_BY_ID } from '../lib/nexoraPublicTemplates';
import { applyPublicSeoMetadata, NEXORA_HOME_SEO } from '../lib/publicSeo';
import { nexoraDisplayName, sortTemplatesByPriority } from '../lib/nexoraTemplateCatalogue';
import {
  NEXORA_HOME_ANSWERS,
  NEXORA_HOME_AUDIENCE,
  NEXORA_HOME_FAQS,
  NEXORA_HOME_FEATURES,
  NEXORA_HOME_STEPS,
} from '../lib/nexoraHomeContent';
import { NEXORA_PRODUCT_DESCRIPTION } from '../lib/nexoraProductPositioning';
import type { BusinessTypeId } from '../types';
import { NexoraTemplateLibrary } from './nexora/NexoraTemplateLibrary';
import { ExploreNexoraSection } from './nexora/ExploreNexoraSection';
import { NexoraBrandMark } from './nexora/NexoraBrand';
import AnimatedContent from './AnimatedContent';
import StarBorder from './StarBorder';
import { StarBorderWrap } from './StarBorderWrap';
import { SiteHeader } from './nexora-landing/sections/SiteHeader';
import { NexoraBreadcrumbs } from './nexora-landing/sections/NexoraBreadcrumbs';
import { HoverCard } from './nexora-pricing/table/FeatureInfoTooltip';
import { NEXORA_OFFICIAL_WHATSAPP_URL } from '../lib/whatsappContact';
import { NEXORA_KNOWLEDGE_BASE_URL } from '../lib/nexoraSupport';
import { LUXURY_EDITORIAL_IMAGES } from '../lib/luxuryEditorial';
import { trackNexoraFunnel } from '../lib/nexoraFunnelTracking';
import { CUSTOMER_APP_PUBLIC_PATH } from '../lib/customerApp';
import './publicHomepage.css';

const TemplatePreviewModal = lazy(() => import('./TemplatePreviewModal').then((module) => ({ default: module.TemplatePreviewModal })));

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
  { label: '16 Templates', href: '#nexora-template-library' },
  { label: 'Pricing', href: '/pricing' },
  { label: 'Salon Software', href: '/salon-os' },
];

const moreLinks = [
  { label: 'About', href: '/about' },
  { label: 'FAQ', href: '#home-faq' },
  { label: 'How It Works', href: '#how-it-works' },
  { label: 'Categories', href: '#salon-categories' },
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
    description: 'Choose from 16 no-code website templates across 15 beauty and wellness categories. Preview every design free without an account.',
    href: '#nexora-template-library',
    action: 'Browse templates',
  },
  {
    icon: LayoutGrid,
    title: 'Salon Management Software',
    description: 'Manage appointments, customer records, staff and service prices. Compare plans for POS billing, inventory, WhatsApp and multi-branch features.',
    href: '/salon-os#platform',
    action: 'Explore management tools',
  },
  {
    icon: Smartphone,
    title: 'Customer Booking App',
    description: 'Customers can find published salons, see services and book available slots in the web app. Branded Android apps are offered separately.',
    href: '/salon-os#customer-app-experience',
    action: 'See the app and booking flow',
  },
];

const HERO_IMAGE = LUXURY_EDITORIAL_IMAGES.hero;
const PRIMARY_CTA_LABEL = 'Explore 16 Templates';
const PRIMARY_CTA_HREF = '#nexora-template-library';

function PublicBrand() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <NexoraBrandMark size="md" />
      <span className="flex flex-col leading-none">
        <span className="nx-t-lead font-black uppercase tracking-[0.18em] nx-ink">NEXORA</span>
        <span className="mt-1 nx-t-caption font-bold uppercase tracking-[0.18em] nx-accent">Salon OS</span>
      </span>
    </span>
  );
}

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
 *  · one H1, one primary action ("Explore 16 Templates") and one secondary
 *    ("Create My Salon Website") per view;
 *  · one category filter system, shared with the template library;
 *  · visible answers and FAQs that the JSON-LD graph mirrors exactly;
 *  · every band uses the shared spacing, type, colour and radius tokens.
 */
export function PublicHomepage({ authenticated = false }: { authenticated?: boolean } = {}) {
  const templates = sortTemplatesByPriority(NEXORA_PUBLIC_TEMPLATES);
  const [activeCategory, setActiveCategory] = useState('all');
  const [previewId, setPreviewId] = useState<BusinessTypeId | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const closePreview = useCallback(() => setPreviewId(null), []);

  useEffect(() => {
    applyPublicSeoMetadata(NEXORA_HOME_SEO);
  }, []);

  const customizeTemplate = useCallback((templateId: BusinessTypeId) => {
    trackNexoraFunnel('cta_click', { cta_id: 'create_salon_website', placement: 'template_library', template_id: templateId, destination: 'signup' });
    window.location.assign(templateSignupPath(templateId));
  }, []);

  const previewTemplate = useCallback((templateId: BusinessTypeId) => {
    trackNexoraFunnel('cta_click', { cta_id: 'preview_salon_template', placement: 'template_library', template_id: templateId });
    setMenuOpen(false);
    setPreviewId(templateId);
  }, []);

  const heroTemplate = NEXORA_PUBLIC_TEMPLATES_BY_ID.hair_salon;
  const signupLabel = authenticated ? 'Open Workspace' : 'Create My Salon Website';
  const signupHref = authenticated ? '/login' : PUBLIC_SIGNUP_PATH;

  return (
    <div className="public-homepage min-h-screen antialiased nx-surface">
      <a className="public-skip-link" href="#public-main-content">Skip to main content</a>
      <SiteHeader
        appearance="homepage"
        brand={<PublicBrand />}
        links={navigation}
        mobileLinks={navigation}
        overflowLinks={moreLinks}
        overflowLabel="More"
        secondaryAction={homepageWhatsAppAction}
        currentPath="/"
        /* A signed-in owner gets the workspace action in the header; the hero
           keeps the library action underneath it. */
        primaryAction={authenticated
          ? { label: 'Open Workspace', href: '/login' }
          : { label: PRIMARY_CTA_LABEL, href: PRIMARY_CTA_HREF }}
        showLogin
        loginHref="/login"
        loginLabel={authenticated ? 'Owner Workspace' : 'Sign In'}
        authenticated={authenticated}
        menuOpen={menuOpen}
        onMenuOpenChange={setMenuOpen}
      />

      <main id="public-main-content">
        {/* 1 · Hero — one H1, one primary action, the LCP image. */}
        <section aria-labelledby="public-home-title" className="relative isolate overflow-hidden border-b nx-border nx-surface-alt">
          <div className="relative mx-auto grid max-w-[1280px] items-center gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:gap-12 lg:px-8 lg:py-14">
            <div className="public-hero-copy min-w-0">
              <NexoraBreadcrumbs path="/" />
              <h1 id="public-home-title" className="mt-4 nx-t-display font-extrabold tracking-[-0.03em] nx-ink" style={{ textWrap: 'balance' }}>
                All-in-one salon software for India
              </h1>
              <p className="mt-4 max-w-xl nx-t-lead nx-body-ink">{NEXORA_PRODUCT_DESCRIPTION}</p>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                {/* The library action keeps its accessible link preview: the
                    trigger stays an ordinary anchor, and the rich card opens on
                    hover, on focus, and on ArrowDown. */}
                <HoverCard
                  label="NEXORA Template Library link preview"
                  className="public-homepage__template-preview"
                  trigger={(
                    <StarBorder
                      as="a"
                      href={PRIMARY_CTA_HREF}
                      onClick={() => trackNexoraFunnel('cta_click', { cta_id: 'explore_16_templates', placement: 'homepage_hero', destination: PRIMARY_CTA_HREF })}
                      className={`nx-home-btn ${authenticated ? 'nx-home-btn--secondary' : 'nx-home-btn--primary'}`}
                      color="#D6B36A"
                      trailColor="#FFF0C4"
                      duration={4}
                      direction="clockwise"
                      stars={1}
                      trailLength={0.3}
                      thickness={1}
                      radius={14}
                      glow={0.55}
                      hover="lap"
                      clickPulse
                      theme="dark"
                      backgroundColor="var(--nx-action-primary-bg)"
                      textColor="var(--nx-on-dark)"
                      borderColor="rgba(214, 179, 106, 0.32)"
                    >
                      {PRIMARY_CTA_LABEL} <ArrowRight size={17} aria-hidden="true" />
                    </StarBorder>
                  )}
                >
                  <div className="public-homepage__template-preview-card">
                    <span className="nx-hover-card__eyebrow">This page · section preview</span>
                    <h2 className="nx-hover-card__title">NEXORA Template Library</h2>
                    <p className="nx-hover-card__summary">
                      Browse salon, spa and beauty-business website designs before choosing a template.
                    </p>
                    <div className="nx-hover-card__meta" aria-label="Library contents">
                      <span>16 templates</span>
                      <span>15 categories</span>
                    </div>
                    <a className="nx-hover-card__action" href={PRIMARY_CTA_HREF}>
                      Browse the library <ArrowRight size={14} aria-hidden="true" />
                    </a>
                  </div>
                </HoverCard>
                {authenticated ? (
                  <StarBorderWrap radius={12}>
                    <a href="/login" className="nx-home-btn nx-home-btn--primary">
                      Open Workspace <ArrowRight size={17} aria-hidden="true" />
                    </a>
                  </StarBorderWrap>
                ) : (
                  <StarBorderWrap radius={12}>
                    <a href={signupHref} onClick={() => trackNexoraFunnel('cta_click', { cta_id: 'create_salon_website', placement: 'homepage_hero', destination: signupHref })} className="nx-home-btn nx-home-btn--secondary">
                      {signupLabel} <ArrowRight size={16} aria-hidden="true" />
                    </a>
                  </StarBorderWrap>
                )}
              </div>
              <p className="mt-3 nx-t-small nx-muted">Preview a template before signup. Creating an account does not charge a NEXORA subscription.</p>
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
                  onClick={() => trackNexoraFunnel('cta_click', { cta_id: 'open_customer_app', placement: 'homepage_hero', destination: CUSTOMER_APP_PUBLIC_PATH })}>
                  <Smartphone size={17} aria-hidden="true" /> Open Customer App
                </a>
              </div>
              <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 nx-t-small font-semibold nx-body-ink" aria-label="What the homepage offers">
                <li className="inline-flex items-center gap-1.5"><Check size={14} className="nx-success" aria-hidden="true" /> 16 ready-made designs</li>
                <li className="inline-flex items-center gap-1.5"><Check size={14} className="nx-success" aria-hidden="true" /> Free preview, no signup</li>
                <li className="inline-flex items-center gap-1.5"><Check size={14} className="nx-success" aria-hidden="true" /> No coding required</li>
              </ul>
            </div>

            <div className="public-hero-media mx-auto min-w-0 w-full max-w-[560px] lg:mx-0">
              <div className="public-hero-photo relative isolate overflow-hidden rounded-3xl border nx-border shadow-[0_18px_50px_rgba(59,36,49,0.16)]">
                <picture className="block h-full w-full">
                  <source type="image/webp" srcSet={HERO_IMAGE.srcSet} sizes="(max-width: 639px) calc(100vw - 32px), (max-width: 1023px) calc(100vw - 48px), 480px" />
                  <img
                    src="/templates/luxury-editorial/hero-fallback.jpg"
                    alt={HERO_IMAGE.alt}
                    width={288}
                    height={360}
                    loading="eager"
                    fetchPriority="high"
                    decoding="async"
                    className="h-full w-full object-cover object-center"
                  />
                </picture>
              </div>
              <div className="mt-3 rounded-2xl nx-surface-deep px-4 py-3 nx-on-dark">
                <p className="nx-t-caption font-bold nx-gold-on-dark">Featured template · Haircut Studio</p>
                <p className="mt-1 nx-t-lead font-semibold nx-on-dark">
                  {nexoraDisplayName('hair_salon', heroTemplate.title)}
                </p>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border nx-border nx-surface px-4 py-3">
                <p className="nx-t-small font-semibold nx-body-ink">
                  <Clock3 size={15} className="mr-1 inline nx-accent" aria-hidden="true" />
                  Preview the real design before you create an account.
                </p>
                <button
                  type="button"
                  onClick={() => previewTemplate('hair_salon')}
                  aria-label={`Open the interactive preview of ${nexoraDisplayName('hair_salon', heroTemplate.title)}`}
                  className="nx-home-btn nx-home-btn--secondary"
                >
                  Open preview
                </button>
              </div>
            </div>
          </div>
        </section>

        <section id="features" aria-labelledby="features-title" className="nx-section nx-surface">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
            <SectionHeading id="features-title" eyebrow="NEXORA SalonOS platform" title="Your website, booking app and owner workspace" />
            <AnimatedContent
              className="nx-home-platform"
              distance={100}
              direction="vertical"
              duration={0.8}
              ease="power3.out"
              blur={0}
              stagger={0.08}
              threshold={0.1}
            >
              {platformLinks.map(({ icon: Icon, title, description, href, action }) => (
                <article className="nx-home-platform__card" key={title}>
                  <Icon size={24} aria-hidden="true" />
                  <h3 className="nx-t-lead font-bold">{title}</h3>
                  <p className="nx-t-body nx-body-ink">{description}</p>
                  <a href={href} className="nx-home-platform__link">{action} <ArrowRight size={16} aria-hidden="true" /></a>
                </article>
              ))}
            </AnimatedContent>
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

        {/* 2 · Straight answers — direct, quotable paragraphs for answer engines. */}
        <section id="straight-answers" aria-labelledby="straight-answers-title" className="nx-section nx-surface">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
            <SectionHeading
              id="straight-answers-title"
              eyebrow="Straight answers"
              title="What NEXORA SalonOS is, what it costs and how fast you can publish"
              description="What is included, how pricing works and how to choose or publish a template."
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

        {/* 3 · The one 16-template library, with the one category filter system. */}
        <section id="salon-categories" aria-labelledby="nexora-library-title" className="nx-section nx-surface-alt border-y nx-border">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
            <NexoraTemplateLibrary
              appearance="public-homepage"
              templates={templates}
              activeCategory={activeCategory}
              onCategoryChange={setActiveCategory}
              onPreview={previewTemplate}
              onCustomize={customizeTemplate}
            />
          </div>
        </section>

        {/* 4 · Three-step launch process — mirrors the HowTo node. */}
        <section id="how-it-works" aria-labelledby="how-it-works-title" className="nx-section nx-surface-deep">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
            <SectionHeading
              id="how-it-works-title"
              eyebrow="From template to live website"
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
              <StarBorderWrap radius={12}><a href={PRIMARY_CTA_HREF} onClick={() => trackNexoraFunnel('cta_click', { cta_id: 'explore_16_templates', placement: 'homepage_how_it_works', destination: PRIMARY_CTA_HREF })} className="nx-home-btn nx-home-btn--primary">{PRIMARY_CTA_LABEL}</a></StarBorderWrap>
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
                eyebrow="Questions salon owners ask"
                title="Frequently asked questions"
                description="Answers about templates, pricing, customisation and what you can manage after publishing."
              />
              <StarBorderWrap radius={12} className="mt-5"><a href={PRIMARY_CTA_HREF} onClick={() => trackNexoraFunnel('cta_click', { cta_id: 'explore_16_templates', placement: 'homepage_faq', destination: PRIMARY_CTA_HREF })} className="nx-home-btn nx-home-btn--primary">{PRIMARY_CTA_LABEL}</a></StarBorderWrap>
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
        </section>

        {/* 7 · Partner rewards and the Jaipur salon awards — one recognition band. */}
        <section id="jaipur-awards" aria-labelledby="jaipur-awards-title" className="nx-section nx-surface-deep">
          <div className="mx-auto grid max-w-[1280px] gap-6 px-4 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:px-8">
            <div>
              <p className="nx-t-caption font-bold nx-gold-on-dark">NEXORA TOP SALON JAIPUR AWARDS</p>
              <h2 id="jaipur-awards-title" className="mt-2 nx-t-heading font-extrabold nx-on-dark">
                Your growth deserves recognition.
              </h2>
              <p className="mt-3 max-w-xl nx-t-body nx-on-dark-muted">
                Earn NEXORA partner rewards, register for the fixed 90-day Jaipur salon competition and read verified
                competitor report cards.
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
              <h2 id="closing-title" className="nx-t-heading font-extrabold nx-ink">Start with the templates, not a sales call.</h2>
              <p className="mt-2 nx-t-body nx-body-ink">Preview all 16 designs free, then create your salon website when one fits.</p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <StarBorderWrap radius={12}><a href={PRIMARY_CTA_HREF} onClick={() => trackNexoraFunnel('cta_click', { cta_id: 'explore_16_templates', placement: 'homepage_closing', destination: PRIMARY_CTA_HREF })} className="nx-home-btn nx-home-btn--primary">{PRIMARY_CTA_LABEL} <ArrowRight size={16} aria-hidden="true" /></a></StarBorderWrap>
              <StarBorderWrap radius={12}><a href={signupHref} onClick={() => trackNexoraFunnel('cta_click', { cta_id: 'create_salon_website', placement: 'homepage_closing', destination: signupHref })} className="nx-home-btn nx-home-btn--secondary">{signupLabel}</a></StarBorderWrap>
            </div>
          </div>
        </section>
        <ExploreNexoraSection />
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
            <p className="mt-3 nx-t-small nx-gold-on-dark">16 templates · 15 salon categories</p>
          </div>
          <nav aria-label="Footer product navigation">
            <h2 className="nx-t-small font-bold nx-on-dark">Product</h2>
            <ul className="mt-3 grid gap-2 nx-t-small">
              {navigation.map((item) => <li key={item.href}><a href={item.href} className="hover:underline">{item.label}</a></li>)}
              <li><a href={CUSTOMER_APP_PUBLIC_PATH} className="hover:underline">Customer App</a></li>
              <li><a href="/why-nexora" className="hover:underline">Compare Nexora</a></li>
              <li><a href="/privacy" className="hover:underline">Privacy</a></li>
            </ul>
          </nav>
          <nav aria-label="Footer template navigation">
            <h2 className="nx-t-small font-bold nx-on-dark">Browse templates</h2>
            <ul className="mt-3 grid gap-2 nx-t-small">
              <li><a href="#nexora-template-library" onClick={() => setActiveCategory('haircut-studio')} className="hover:underline">Haircut studio</a></li>
              <li><a href="#nexora-template-library" onClick={() => setActiveCategory('barber-shop')} className="hover:underline">Barber shop</a></li>
              <li><a href="#nexora-template-library" onClick={() => setActiveCategory('beauty-parlour')} className="hover:underline">Beauty parlour</a></li>
              <li><a href="#nexora-template-library" onClick={() => setActiveCategory('nail-studio')} className="hover:underline">Nail studio</a></li>
              <li><a href={PRIMARY_CTA_HREF} onClick={() => setActiveCategory('all')} className="font-bold nx-gold-on-dark hover:underline">All 16 templates</a></li>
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
          </div>
        </div>
        <div className="mx-auto flex max-w-[1280px] flex-col gap-2 border-t border-white/10 px-4 py-5 nx-t-caption sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <p>© 2026 NEXORA Salon OS. Your brand, your business.</p>
          <p>Made in Jaipur for salons, spas and beauty professionals.</p>
        </div>
      </footer>

      {previewId && (
        <Suspense fallback={<div role="status" aria-live="polite" className="sr-only">Loading interactive template preview…</div>}>
          <TemplatePreviewModal
            templateId={previewId}
            onSelectPreview={setPreviewId}
            onClose={closePreview}
            onChoose={() => {
              const id = previewId;
              setPreviewId(null);
              customizeTemplate(id);
            }}
            requireAuthToCustomize
          />
        </Suspense>
      )}
    </div>
  );
}

export default PublicHomepage;
