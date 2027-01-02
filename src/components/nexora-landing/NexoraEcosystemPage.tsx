import { lazy, Suspense, useEffect, useState } from "react";
import { marketplaceSplitLabel } from '../../lib/nexoraPricing';
import { nexoraPreviewImage, nexoraPreviewImageFallback } from '../../lib/nexoraPreviewImages';
import { NEXORA_PUBLIC_TEMPLATES } from '../../lib/nexoraPublicTemplates';
import { NexoraWebsiteOfferInfo } from '../nexora/NexoraWebsiteOfferInfo';
import { nexoraTemplatePagePath, NEXORA_CATEGORIES, NEXORA_TEMPLATE_META } from '../../lib/nexoraTemplateCatalogue';
import { NexoraEcosystemSeoHead } from './NexoraEcosystemSeoHead';
import { NexoraEcosystemHeader, NexoraEcosystemHero } from './ecosystem/NexoraEcosystemHero';
import { NexoraBreadcrumbs } from './sections/NexoraBreadcrumbs';
import { NEXORA_KNOWLEDGE_BASE_URL } from '../../lib/nexoraSupport';
import { NEXORA_OFFICIAL_WHATSAPP_URL } from '../../lib/whatsappContact';
import { NexoraAboutContent } from './NexoraAboutContent';
import { StarBorderWrap } from '../StarBorderWrap';
import { NexoraGrowthPartnerRewardsPage } from './NexoraGrowthPartnerRewardsPage';
import AnimatedContent from '../AnimatedContent';
import { NEXORA_BRAND_RELATIONSHIP, ROGENTARA_COMPANY_NAME } from '../../lib/companyIdentity';
import { RogentaraSocialLinks } from './sections/RogentaraSocialLinks';
import { NEXORA_B2B_MARKETPLACE_URL, NEXORA_GROWTH_PARTNER_NETWORK_URL, NEXORA_SALON_JOB_PORTAL_URL } from '../../lib/nexoraPublicModules';
import { trackNexoraMarketingEvent } from '../../lib/nexoraFunnelTracking';
import { GROWTH_PARTNER_EARNINGS_PATH, GROWTH_PARTNER_QUALIFICATION_RULES, GROWTH_PARTNER_SHARE_RATES } from '../../lib/nexoraGrowthPartnerFaqs';

const pageData = {
  '/reviews': { title: 'Reviews | NEXORA SalonOS', heading: 'Customer stories — coming soon', intro: 'Verified salon feedback will appear here only with permission.' },
  '/about': {
    title: 'About Rogentara Technologies',
    heading: 'About Rogentara Technologies, the company behind NEXORA SalonOS.',
    intro: 'Rogentara Technologies Private Limited is a technology company that designs and builds software, artificial intelligence and automation solutions for organisations across industries and geographies. NEXORA SalonOS is our product brand for the salon and wellness industry.',
  },
  '/salon-onboarding': {
    title: 'Explore 16 Salon Website Templates | NEXORA SalonOS',
    heading: 'Explore 16 Salon Website Templates.',
    intro: 'Browse 16 salon website designs across 15 beauty and wellness categories. Preview each live demo, choose a design that suits your business and understand customisation and publishing before you register.',
  },
  '/salon-growth': {
    title: 'Nexora SalonOS — Salon Customer Growth & Retention.',
    heading: 'Build lasting salon customer relationships.',
    intro: 'Nexora helps salons organise customer relationships, create supported follow-up opportunities and manage salon operations. Results depend on your salon, configuration and customer consent.',
  },
  '/growth-partner-rewards': {
    title: 'Nexora Growth Partner — Reward Journey.',
    heading: 'Salon Onboarding Se Achievement Tak.',
    intro: 'Growth Partner rewards are subject to current programme rules, qualifying shops, verified collections and approval. Confirm eligibility and fulfilment conditions with Nexora before relying on a reward.',
  },
  '/b2b-beauty-marketplace': {
    title: 'NEXORA B2B Beauty Marketplace',
    heading: 'Discover Beauty Products and Salon Supplies.',
    intro: 'Discover beauty products and salon business supplies through the NEXORA B2B Beauty Marketplace. View available listings and use the enquiry or ordering options shown for each product.',
  },
  '/salon-job-portal': {
    title: 'NEXORA Salon Job Portal',
    heading: 'Find Beauty Talent. Explore Salon Opportunities.',
    intro: 'Explore salon hiring and beauty professional opportunities through the NEXORA Salon Job Portal. Employers and candidates should follow the listing, application and contact steps actually provided by the portal.',
  },
  '/growth-partner-network': {
    title: 'NEXORA Growth Partner Network',
    heading: 'Build a Beauty Business Network with NEXORA.',
    intro: 'Explore the NEXORA Growth Partner Network and understand the conditions that apply before joining. Referral attribution, verified settled collections and current programme terms determine whether a reward may qualify.',
  },
} as const;

const growthTopics = [
  'Online booking requests and supported availability',
  'Organised customer information and follow-up opportunities',
  'Customer recall and retention workflows',
  'Digital salon presence and service information',
  'Customer discovery and salon profile experiences',
  'Business insights and supported reporting',
];

const onboardingFeatures = [
  { title: 'Your own salon website', text: 'Build a branded online home with your salon name, logo, colours, location and contact details.', image: '/templates/luxury-editorial/hero-960.webp', alt: 'NEXORA Ziya Hair Studio salon interior and styling presentation' },
  { title: 'Services customers can explore', text: 'Present haircuts, hair colour, skincare, beauty, nail and wellness services with clear descriptions, prices and durations.', image: '/templates/dermacure/hero.webp', alt: 'NEXORA Dermacure Skin and Aesthetic Clinic visual' },
  { title: 'A smoother booking journey', text: 'Give customers a clear way to view your salon information and use the booking options enabled for your account.', image: '/templates/pinky-nails/hero-nail-artist.webp', alt: 'NEXORA Pinky Nails Studio beauty service visual' },
  { title: 'Your team and salon story', text: 'Introduce your stylists, share your work and help new customers understand what makes your salon special.', image: '/templates/barber/hero.jpg', alt: 'NEXORA Royal Blade Barber Shop salon visual' },
];

const onboardingFaqs = [
  ['Can I create a website for my beauty parlour or salon?', 'Yes. Choose a salon category and a suitable NEXORA website template, then add your salon details, services, images and contact information.'],
  ['Can I use this for a barber shop or nail studio?', 'Yes. NEXORA includes different salon business categories and website templates, including hair salons, barber shops, beauty parlours, nail studios and other supported salon types.'],
  ['Can I add my own salon photos and logo?', 'Yes. Add your own brand details and suitable photos while setting up your salon website. Use images you own or have permission to publish.'],
  ['Will customers be able to book appointments online?', 'Booking options depend on your account setup, staff schedules, services and enabled features. Review the booking flow before publishing your website.'],
  ['Can I preview my website before it goes live?', 'Yes. Review your website design and content, check the desktop and mobile layouts, and make changes before you publish and share it.'],
  ['Is the free salon website the same as Free Forever?', 'No. The free salon website offer and the Free Forever SalonOS software plan are separate offers. A free template preview does not mean your website has been published. Check the current publishing conditions before registering.'],
  ['Can I download the template or its source code?', 'The catalogue provides live website previews, not a downloadable template pack or source-code ownership. Android Studio source code is a separate app-development offer with its own scope and licence.'],
  ['Which plan supports a custom domain?', 'The published pricing comparison lists Custom Domain Connection from Grow onward. Domain name purchase and renewal, DNS changes and any external provider or setup charges are separate; confirm the current written terms before connecting a domain.'],
];

export function NexoraEcosystemPage({ path }: { path: keyof typeof pageData }) {
  const page = pageData[path];
  const isAbout = path === '/about';
  const isOnboarding = path === '/salon-onboarding';
  const isRewards = path === '/growth-partner-rewards';
  const isMarketplace = path === '/b2b-beauty-marketplace';
  const isJobPortal = path === '/salon-job-portal';
  const isGrowthPartnerNetwork = path === '/growth-partner-network';

  if (path === '/reviews') {
    return <div className="min-h-screen bg-white text-[#211B2B]">
      <NexoraEcosystemSeoHead path={path} />
      <a className="nexora-site-skip" href="#reviews-title">Skip to main content</a>
      <div className="bg-[#191323]"><NexoraEcosystemHeader currentPath={path} /></div>
      <main className="mx-auto max-w-6xl px-5 py-14">
        <NexoraBreadcrumbs path={path} />
        <h1 id="reviews-title" className="mt-5 text-4xl font-extrabold">{page.heading}</h1>
        <p className="mt-4">{page.intro}</p>
        <p className="mt-4">No verified published reviews at present.</p>
      </main>
      <footer className="border-t px-5 py-8"><a className="underline" href="/">Home</a> · <a className="underline" href="/pricing">Pricing</a> · <a className="underline" href="/privacy">Privacy notice</a></footer>
    </div>;
  }
  if (isRewards) {
    return <><NexoraEcosystemSeoHead path={path} /><NexoraGrowthPartnerRewardsPage /></>;
  }

  if (isOnboarding) {
    return (
      <div className="min-h-screen bg-white text-[#211B2B]">
        <NexoraEcosystemSeoHead path={path} />
        <a className="nexora-site-skip" href="#nxe-hero-title">Skip to main content</a>
        <div className="bg-[#191323]"><NexoraEcosystemHeader currentPath={path} /></div>
        <main>
          <div className="mx-auto max-w-7xl px-5 py-3"><NexoraBreadcrumbs path={path} /></div>
          <OnboardingLanding />
        </main>
        <footer className="border-t border-[#eee] px-5 py-8">
          <div className="mx-auto flex max-w-7xl flex-wrap gap-5 text-sm">
            <a href="/">Home</a>
            <a href="/about">About Rogentara</a>
            <a href="/salon-onboarding">Salon Onboarding</a>
            <a href="/salon-growth">Salon Growth</a>
            <a href="/growth-partner-rewards">Growth Partner Rewards</a>
            <a href="/customer-app">Customer Web App</a>
            <a href="/b2b-beauty-marketplace">B2B Beauty Marketplace</a>
            <a href="/salon-job-portal">Salon Job Portal</a>
            <a href="/growth-partner-network">Growth Partner Network</a>
            <a href="/pricing">Pricing</a>
            <a href="/privacy">Privacy notice</a>
            <a href="/login">Owner Workspace</a>
            <a href={NEXORA_KNOWLEDGE_BASE_URL} target="_blank" rel="noopener noreferrer">Help Centre</a>
            <a href={NEXORA_OFFICIAL_WHATSAPP_URL} target="_blank" rel="noopener noreferrer">WhatsApp Support</a>
          </div>
          <p className="mx-auto mt-4 max-w-7xl text-sm text-[#665d6c]">{NEXORA_BRAND_RELATIONSHIP}</p>
          <RogentaraSocialLinks className="mx-auto mt-4 max-w-7xl" />
        </footer>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white text-[#211B2B]">
      <NexoraEcosystemSeoHead path={path} />
      <a className="nexora-site-skip" href="#nxe-hero-title">Skip to main content</a>
      <AnimatedContent trigger="mount" distance={32} duration={0.65} style={{ visibility: 'visible' }}>
      <NexoraEcosystemHero
        key={path}
        path={path}
        heading={page.heading}
        intro={page.intro}
        primaryLabel={isAbout ? 'Explore NEXORA SalonOS' : isMarketplace ? 'Open B2B Marketplace' : isJobPortal ? 'Open Salon Job Portal' : isGrowthPartnerNetwork ? 'Explore Partner Programme' : 'Explore Salon Growth'}
        primaryHref={isAbout ? '/salon-os' : isMarketplace ? NEXORA_B2B_MARKETPLACE_URL : isJobPortal ? NEXORA_SALON_JOB_PORTAL_URL : isGrowthPartnerNetwork ? NEXORA_GROWTH_PARTNER_NETWORK_URL : '#growth'}
        onPrimaryActionClick={isMarketplace ? () => trackNexoraMarketingEvent('marketplace_open', { placement: 'b2b_marketplace_hero' }) : isJobPortal ? () => trackNexoraMarketingEvent('job_portal_open', { placement: 'salon_job_hero' }) : isGrowthPartnerNetwork ? () => trackNexoraMarketingEvent('growth_partner_open', { placement: 'growth_partner_hero' }) : undefined}
        tagNumber={isAbout ? '01' : '02'}
      />
      </AnimatedContent>
      <main id={isAbout ? 'about-nexora' : undefined}>
        {isAbout ? (
          <>
            <NexoraAboutContent />
            <section id="editorial-team" className="border-t border-[#eee] bg-[#fcfafc] px-5 py-12">
              <div className="mx-auto max-w-6xl">
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#84617a]">Editorial profile</p>
                <h2 className="mt-2 text-3xl font-extrabold">Rogentara Editorial Team</h2>
                <p className="mt-4 max-w-3xl leading-7 text-[#665d6c]">The Rogentara team reviews company information, product capabilities, engineering content and published platform documentation. Content is based on documented services and current product workflows. Where a feature depends on plan, setup, a third-party provider or customer consent, the page states that limitation rather than promising an outcome. This is a team profile, not an individual author biography or a claim of professional accreditation.</p>
              </div>
            </section>
            <section className="mx-auto max-w-6xl px-5 py-12">
              <h2 className="text-3xl font-extrabold">Company and product identity</h2>
              <dl className="mt-6 grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-[#ece7ed] p-5"><dt className="text-sm text-[#665d6c]">Parent company</dt><dd className="mt-1 font-bold">{ROGENTARA_COMPANY_NAME}</dd></div>
                <div className="rounded-xl border border-[#ece7ed] p-5"><dt className="text-sm text-[#665d6c]">Product brand</dt><dd className="mt-1 font-bold">NEXORA SalonOS</dd></div>
                <div className="rounded-xl border border-[#ece7ed] p-5"><dt className="text-sm text-[#665d6c]">Product website</dt><dd className="mt-1 font-bold"><a href="https://nexorasalon.online/">nexorasalon.online</a></dd></div>
                <div className="rounded-xl border border-[#ece7ed] p-5"><dt className="text-sm text-[#665d6c]">Customer support</dt><dd className="mt-1 font-bold"><a href={NEXORA_OFFICIAL_WHATSAPP_URL} target="_blank" rel="noopener noreferrer">WhatsApp · +91 7852877721</a></dd></div>
                <div className="rounded-xl border border-[#ece7ed] p-5"><dt className="text-sm text-[#665d6c]">Help centre</dt><dd className="mt-1 font-bold"><a href={NEXORA_KNOWLEDGE_BASE_URL} target="_blank" rel="noopener noreferrer">NEXORA Help Centre</a></dd></div>
              </dl>
              <p className="mt-5 text-sm leading-6 text-[#665d6c]">{NEXORA_BRAND_RELATIONSHIP} No physical office address or social profile is listed because verified public details for those fields have not been supplied.</p>
              <a className="mt-4 inline-block font-semibold text-[#65466a] underline" href="/nexora-directory-profile.json">View machine-readable directory profile</a>
            </section>
          </>
        ) : isMarketplace ? (
          <B2BMarketplaceContent />
        ) : isJobPortal ? (
          <SalonJobPortalContent />
        ) : isGrowthPartnerNetwork ? (
          <GrowthPartnerNetworkContent />
        ) : (
          <>
            <section id="growth" className="mx-auto max-w-6xl px-5 py-14">
              <h2 className="text-3xl font-extrabold">Support the customer journey</h2>
              <p className="mt-4 max-w-3xl leading-7 text-[#665d6c]">From digital salon identity to booking requests and organised follow-up, Nexora brings supported workflows together. Retention is about long-term customer relationships, not a guaranteed booking or revenue outcome.</p>
              <div className="mt-8 grid gap-4 sm:grid-cols-2">
                {growthTopics.map((topic) => <article key={topic} className="rounded-xl border border-[#ece7ed] p-5"><span className="font-bold">{topic}</span></article>)}
              </div>
            </section>
            <InfoSection title="Communications, promotions and QR" items={['Messages and reminders depend on configured channels, customer consent and integrations.', 'Promotional discounts apply only to eligible salons, services and campaigns.', 'Use a salon-specific verified destination for functional QR codes; campaign artwork is not a payment QR.', 'Do not treat automated messaging or payment processing as available unless configured and confirmed.']} />
            <InfoSection title="Discover and grow responsibly" items={['Digital presence, customer activity and supported business insights', 'Reviews and referrals depend on genuine customer activity.', 'No Google ranking, customer count, revenue or automated return is guaranteed.', 'AI growth and ranking features are demonstrations or planned unless explicitly released.']} />
            <InfoSection title="Salon business transformation" items={['Before: scattered records, manual follow-ups and disconnected operations.', 'With supported Nexora tools: organised information, digital presence, booking workflows and reporting.', 'Explore your setup options on Salon Onboarding or review the approved plans on Pricing.']} />
          </>
        )}
      </main>
      <footer className="border-t border-[#eee] px-5 py-8">
        <div className="mx-auto flex max-w-7xl flex-wrap gap-5 text-sm">
          <a href="/">Home</a>
          <a href="/about">About Rogentara</a>
          <a href="/salon-onboarding">Salon Onboarding</a>
          <a href="/salon-growth">Salon Growth</a>
          <a href="/growth-partner-rewards">Growth Partner Rewards</a>
          <a href="/b2b-beauty-marketplace">B2B Marketplace</a>
          <a href="/salon-job-portal">Salon Job Portal</a>
          <a href="/growth-partner-network">Growth Partner Network</a>
          <a href="/pricing">Pricing</a>
          <a href="/privacy">Privacy notice</a>
          <a href="/login">Owner Workspace</a>
          <a href={NEXORA_KNOWLEDGE_BASE_URL} target="_blank" rel="noopener noreferrer">Help Centre</a>
          <a href={NEXORA_OFFICIAL_WHATSAPP_URL} target="_blank" rel="noopener noreferrer">WhatsApp Support</a>
        </div>
        <p className="mx-auto mt-4 max-w-7xl px-5 text-sm text-[#665d6c]">{NEXORA_BRAND_RELATIONSHIP}</p>
        <RogentaraSocialLinks className="mx-auto mt-4 max-w-7xl px-5" />
      </footer>
    </div>
  );
}

const PublicTemplateBrowser = lazy(() => import("../nexora/PublicTemplateBrowser"));
function OnboardingLanding() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [browse, setBrowse] = useState(false);
  return <>
    <AnimatedContent trigger="mount" distance={32} duration={0.65} style={{ visibility: 'visible' }}>
    <section className="relative isolate min-h-[620px] overflow-hidden bg-[#20192d] text-white sm:min-h-[680px]">
      <img src="/templates/aura-unisex/hero-main-720.webp" alt="Luxury modern salon interior with premium styling stations" className="absolute inset-0 -z-20 h-full w-full object-cover object-center" fetchPriority="high" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-r from-[#1d1728]/95 via-[#261b31]/80 to-[#261b31]/25" />
      <div className="mx-auto grid min-h-[620px] max-w-7xl items-center gap-12 px-5 py-20 sm:min-h-[680px] lg:grid-cols-[1.1fr_.9fr]">
        <div className="max-w-3xl">
          <p className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-4 py-2 text-xs font-bold uppercase tracking-[.2em] text-[#f3d6a1]">The salon brand starts here · NEXORA</p>
          <h1 id="nxe-hero-title" tabIndex={-1} className="mt-7 text-4xl font-black leading-[1.08] tracking-tight sm:text-6xl lg:text-7xl">Your Salon Deserves a <span className="text-[#f3d6a1]">Beautiful Digital Identity.</span></h1>
          <p className="mt-6 max-w-2xl text-lg leading-8 text-white/85 sm:text-xl">Create a professional salon website, show your services and team, and make it easier for customers to discover your brand. One polished online experience, made for the way Indian salons work.</p>
          <div className="mt-9 flex flex-wrap gap-3"><StarBorderWrap radius={999}><a href="#templates" className="nx-tactile rounded-full bg-[#f3d6a1] px-7 py-3.5 font-extrabold text-[#2d2035] shadow-lg transition hover:-translate-y-0.5">Explore Salon Designs <span aria-hidden="true">→</span></a></StarBorderWrap><StarBorderWrap radius={999}><a href="/login?auth=signup&create=1" className="nx-tactile rounded-full border border-white/50 bg-white/10 px-7 py-3.5 font-bold text-white backdrop-blur transition hover:bg-white/20">Register Your Salon</a></StarBorderWrap></div>
          <div className="mt-10 flex flex-wrap gap-x-7 gap-y-3 text-sm text-white/80"><span>✓ Mobile-friendly layouts</span><span>✓ Your brand, your content</span><span>✓ Preview before publishing</span></div>
        </div>
        <div className="hidden lg:block">
          <div className="ml-auto max-w-[440px] rounded-[2rem] border border-white/25 bg-white/10 p-3 shadow-2xl backdrop-blur-md">
            <img src="/templates/roop-mahal/hero-bridal.webp" alt="Stylist providing a premium salon service" className="h-[420px] w-full rounded-[1.5rem] object-cover" loading="lazy" />
            <div className="flex items-center justify-between gap-4 p-4"><div><p className="text-xs uppercase tracking-widest text-[#f3d6a1]">Made for salon owners</p><p className="mt-1 text-lg font-bold">Look professional. Grow with confidence.</p></div><span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[#f3d6a1] text-xl text-[#2d2035]">✦</span></div>
          </div>
        </div>
      </div>
      <div className="absolute bottom-0 left-0 h-1 w-full bg-gradient-to-r from-[#c9a56a] via-[#f3d6a1] to-[#9b6b83]" />
    </section>
    </AnimatedContent>

    <section className="border-b border-[#eee7ed] bg-[#fbf9fc] px-5 py-8"><div className="mx-auto grid max-w-7xl gap-5 text-center sm:grid-cols-3"><div><p className="text-sm font-extrabold text-[#49345e]">16 Website Templates</p><p className="mt-1 text-sm text-[#756b7b]">Across 15 salon and beauty categories</p></div><div><p className="text-sm font-extrabold text-[#49345e]">Free Preview</p><p className="mt-1 text-sm text-[#756b7b]">Explore designs before signing up</p></div><div><p className="text-sm font-extrabold text-[#49345e]">Guided Customisation</p><p className="mt-1 text-sm text-[#756b7b]">Add your salon brand and business details</p></div></div></section>

    <section aria-labelledby="nxe-template-categories-title" className="mx-auto max-w-7xl px-5 pb-6 pt-10">
      <div className="max-w-3xl">
        <p className="text-xs font-extrabold uppercase tracking-[.2em] text-[#805875]">Browse by business type</p>
        <h2 id="nxe-template-categories-title" className="mt-2 text-2xl font-black text-[#312347]">15 salon and beauty categories</h2>
        <p className="mt-3 leading-7 text-[#716777]">Choose a category to understand which salon style each design is made for. Beauty Parlour has two template variations, giving you 16 designs in total.</p>
      </div>
      <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {NEXORA_CATEGORIES.map((category) => {
          const count = NEXORA_TEMPLATE_META.filter((item) => item.categoryId === category.categoryId).length;
          return (
            <li key={category.categoryId} className="rounded-xl border border-[#e9e4eb] bg-white p-4">
              <div className="flex items-start justify-between gap-3">
                <h3 className="font-extrabold text-[#312347]">{category.categoryName}</h3>
                <span className="shrink-0 rounded-full bg-[#f5f0f7] px-2.5 py-1 text-xs font-bold text-[#49345e]">{count} {count === 1 ? 'template' : 'templates'}</span>
              </div>
              <p className="mt-2 text-sm leading-6 text-[#716777]">{category.categoryDescription}</p>
              <a href="#templates" className="mt-3 inline-flex min-h-9 items-center text-xs font-bold text-[#65466a] underline underline-offset-2">View website designs</a>
            </li>
          );
        })}
      </ul>
    </section>

    <section id="templates" className="mx-auto max-w-7xl px-5 py-16 sm:py-20">
      <div className="flex flex-wrap items-end justify-between gap-5"><div className="max-w-2xl"><p className="text-xs font-extrabold uppercase tracking-[.2em] text-[#805875]">Find your salon look</p><h2 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">A Website Style That Feels Like Your Brand</h2><p className="mt-4 leading-7 text-[#716777]">Explore NEXORA salon website templates for hair salons, barber shops, beauty parlours, nail studios and more. Choose a look that matches your services and your customers.</p></div><a href="#templates" className="font-bold text-[#65466a] hover:underline">Browse all 16 templates ↑</a></div>
      <button type="button" className="nx-tactile mt-5 min-h-11 rounded-full bg-[#49345e] px-5 font-bold text-white" disabled={!ready} aria-pressed={browse} onClick={() => setBrowse(!browse)}>{browse ? "Show all demo links" : "Search and filter templates"}</button>
      {browse ? <Suspense fallback={<p role="status">Loading templates…</p>}><PublicTemplateBrowser /></Suspense> : (
      <div className="mt-9 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {NEXORA_PUBLIC_TEMPLATES.map((template) => {
          const meta = NEXORA_TEMPLATE_META.find((item) => item.templateId === template.id);
          return (
            <article key={template.id} className="group flex h-full flex-col overflow-hidden rounded-2xl border border-[#e9e4eb] bg-white shadow-sm transition hover:-translate-y-1 hover:shadow-xl">
              <a href={nexoraTemplatePagePath(template.id)} onClick={() => trackNexoraMarketingEvent("template_preview_open", { placement: "salon_templates_catalogue", template_id: template.id })} className="flex h-full flex-col">
                <div className="relative overflow-hidden">
                  <img className="h-56 w-full object-cover transition duration-500 group-hover:scale-105" src={nexoraPreviewImage(template)} data-registry-cover={template.coverImageUrl} alt={`${meta?.displayName ?? template.shortName} salon website template preview`} width={280} height={176} loading="lazy" decoding="async" onError={(event) => {
                    const image = event.currentTarget;
                    const fallback = nexoraPreviewImageFallback(template);
                    if (image.dataset.fallback !== '1' && fallback && image.getAttribute('src') !== fallback) {
                      image.dataset.fallback = '1';
                      image.src = fallback;
                    }
                  }}/>
                  <span className="absolute bottom-3 left-3 rounded-full bg-white/95 px-3 py-1 text-xs font-bold text-[#49345e]">{meta?.categoryName ?? 'Salon Website'}</span>
                </div>
                <div className="flex flex-1 flex-col p-5">
                  <h3 className="text-lg font-extrabold">{meta?.displayName ?? template.shortName}</h3>
                  {meta?.shortDescription ? <p className="mt-2 text-sm leading-6 text-[#716777]">{meta.shortDescription}</p> : null}
                  {meta?.bestFor ? <p className="mt-3 text-xs font-semibold text-[#49345e]">Best for: {meta.bestFor}</p> : null}
                  <span className="mt-auto pt-4 inline-flex text-sm font-bold text-[#65466a]">View live demo <span aria-hidden="true" className="ml-1">→</span></span>
                </div>
              </a>
            </article>
          );
        })}
      </div>
      )}
    </section>
    <NexoraWebsiteOfferInfo />

    <section className="bg-[#f8f4f7] px-5 py-16 sm:py-20"><div className="mx-auto max-w-7xl"><div className="mx-auto max-w-2xl text-center"><p className="text-xs font-extrabold uppercase tracking-[.2em] text-[#805875]">Everything in one place</p><h2 className="mt-3 text-3xl font-black sm:text-4xl">More Than a Salon Website</h2><p className="mt-4 leading-7 text-[#716777]">Build your digital salon presence and bring important customer-facing details together in one clear experience.</p></div><div className="mt-10 grid gap-5 md:grid-cols-2">{onboardingFeatures.map((feature, index) => <article key={feature.title} className="grid overflow-hidden rounded-2xl border border-[#ece5ed] bg-white shadow-sm sm:grid-cols-[.9fr_1.1fr]"><img src={feature.image} alt={feature.alt} className="h-56 w-full object-cover sm:h-full" loading="lazy"/><div className="p-6"><span className="text-xs font-bold tracking-widest text-[#a47c91]">0{index + 1} / NEXORA</span><h3 className="mt-3 text-xl font-extrabold">{feature.title}</h3><p className="mt-3 text-sm leading-6 text-[#716777]">{feature.text}</p></div></article>)}</div></div></section>

    <section className="mx-auto grid max-w-7xl items-center gap-10 px-5 py-16 sm:py-20 lg:grid-cols-2"><div className="overflow-hidden rounded-[2rem]"><img src="/templates/kesh-prakriti/hero-reference.jpg" alt="Bright and welcoming salon interior ready for customers" className="h-[360px] w-full object-cover sm:h-[470px]" loading="lazy"/></div><div><p className="text-xs font-extrabold uppercase tracking-[.2em] text-[#805875]">Simple steps, polished result</p><h2 className="mt-3 text-3xl font-black sm:text-4xl">From Salon Details to Your Live Website</h2><p className="mt-4 leading-7 text-[#716777]">Your salon website setup is designed to be clear and guided. Add the information customers need, review your pages and publish when everything looks right.</p><ol className="mt-7 space-y-4">{[['01','Choose your salon category and website design'],['02','Add your salon name, logo, photos and contact details'],['03','Add services, prices, durations and team information'],['04','Preview on mobile and desktop, then publish and share']].map(([number, label]) => <li key={number} className="flex items-start gap-4"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#312347] text-xs font-extrabold text-white">{number}</span><span className="pt-1 font-semibold text-[#413649]">{label}</span></li>)}</ol><StarBorderWrap radius={999} className="mt-8"><a href="/login?auth=signup&create=1" className="nx-tactile inline-flex rounded-full bg-[#312347] px-7 py-3.5 font-bold text-white transition hover:bg-[#49345e]">Start Salon Registration →</a></StarBorderWrap></div></section>

    <section className="bg-[#241b2d] px-5 py-16 text-white sm:py-20"><div className="mx-auto grid max-w-7xl items-center gap-8 lg:grid-cols-[1fr_360px]"><div><p className="text-xs font-bold uppercase tracking-[.2em] text-[#e5c18e]">Your brand deserves to be seen</p><h2 className="mt-3 max-w-3xl text-3xl font-black sm:text-4xl">Make Your Salon Easier to Discover Online</h2><p className="mt-4 max-w-2xl leading-7 text-white/75">A clear salon website can help people understand your services, location, timings and how to contact you. NEXORA helps you create that online starting point. Search visibility depends on your content, location, competition and ongoing SEO work.</p><p className="mt-5 text-xs font-bold uppercase tracking-[.12em] text-[#e5c18e]">Salon Website · Beauty Parlour Website · Barber Shop Website · Nail Studio Website</p><StarBorderWrap radius={999} className="mt-7"><a href="/login?auth=signup&create=1" className="nx-tactile inline-flex justify-center rounded-full bg-[#f3d6a1] px-7 py-3.5 font-extrabold text-[#2d2035]">Create Your Salon Website →</a></StarBorderWrap></div><div className="relative overflow-hidden rounded-[1.75rem] border border-white/15 shadow-2xl"><img src="/templates/vogue-noir/hero-1.webp" alt="NEXORA Vogue Noir Makeup Studio visual" className="h-[260px] w-full object-cover" loading="lazy"/><div className="absolute inset-0 bg-gradient-to-t from-[#1b1424]/90 via-transparent to-transparent"/><p className="absolute bottom-5 left-5 right-5 text-lg font-extrabold">A beautiful first impression starts with your salon story.</p></div></div></section>

    <section className="mx-auto grid max-w-7xl items-start gap-10 px-5 py-16 sm:py-20 lg:grid-cols-[.72fr_1.28fr]"><div className="overflow-hidden rounded-[1.75rem]"><img src="/templates/11/hero-bride.webp" alt="NEXORA Shringaar Royal Bridal Lounge salon photography" className="h-[300px] w-full object-cover sm:h-[420px]" loading="lazy"/><div className="bg-[#f5edf3] p-6"><p className="text-xs font-extrabold uppercase tracking-[.18em] text-[#805875]">NEXORA SALONOS</p><h2 className="mt-2 text-2xl font-black text-[#211b2b]">Questions, answered.</h2><p className="mt-2 text-sm leading-6 text-[#716777]">Know how salon templates, images and booking setup work before you get started.</p></div></div><div><p className="text-xs font-extrabold uppercase tracking-[.2em] text-[#805875]">Helpful information</p><h2 className="mt-3 text-3xl font-black sm:text-4xl">Salon Website & Onboarding FAQs</h2><div className="mt-9 divide-y divide-[#eee7ed] border-y border-[#eee7ed]">{onboardingFaqs.map(([question, answer]) => <details key={question} className="group py-5"><summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-bold text-[#35283e]">{question}<span className="text-xl text-[#9a718b] transition group-open:rotate-45">+</span></summary><p className="mt-3 max-w-4xl leading-7 text-[#716777]">{answer}</p></details>)}</div></div></section>
    <section className="px-5 pb-20"><div className="mx-auto grid max-w-6xl overflow-hidden rounded-[2rem] bg-[#f5edf3] lg:grid-cols-[1.15fr_.85fr]"><div className="px-6 py-12 text-center sm:px-12 lg:py-16 lg:text-left"><p className="text-xs font-extrabold uppercase tracking-[.2em] text-[#805875]">Welcome to NEXORA</p><h2 className="mt-3 text-3xl font-black sm:text-4xl">Your Salon Story Deserves a Beautiful Online Home.</h2><p className="mt-4 leading-7 text-[#716777]">Start with your salon category, make the design your own and create a website that reflects the care you bring to every customer.</p><StarBorderWrap radius={999} className="mt-7"><a href="/login?auth=signup&create=1" className="nx-tactile inline-flex rounded-full bg-[#312347] px-8 py-4 font-bold text-white shadow-lg transition hover:-translate-y-0.5">Register Your Salon with NEXORA →</a></StarBorderWrap></div><img src="/templates/bodhi-tree/preview.webp" alt="NEXORA Bodhi Tree Massage and Wellness salon photography" className="h-[260px] w-full object-cover sm:h-[340px] lg:h-full" loading="lazy"/></div></section>
  </>;
}

function InfoSection({ title, items }: { title: string; items: string[] }) {
  return <section className="border-t border-[#eee] bg-[#fcfafc] px-5 py-12"><div className="mx-auto max-w-6xl"><h2 className="text-3xl font-extrabold">{title}</h2><ul className="mt-6 grid gap-3 sm:grid-cols-2">{items.map((item) => <li key={item} className="rounded-xl bg-white p-5 leading-6 shadow-sm">{item}</li>)}</ul></div></section>;
}

function B2BMarketplaceContent() {
  return (
    <section className="mx-auto max-w-6xl px-5 py-14" aria-labelledby="nexora-b2b-title">
      <p className="text-sm font-bold uppercase tracking-[.16em] text-[#775481]">NEXORA BUSINESS-TO-BUSINESS</p>
      <h2 id="nexora-b2b-title" className="mt-2 text-3xl font-extrabold text-[#312347]">Discover beauty products and salon business supplies.</h2>
      <p className="mt-4 max-w-3xl leading-7 text-[#665d6c]">
        The NEXORA B2B Beauty Marketplace is a live, separate product-discovery and business-supplies module for salon businesses, beauty buyers and suppliers. Buyers can review available listings and use the enquiry or ordering options shown for the selected product.
      </p>
      <p className="mt-3">Free access, duration and any SalonOS plan requirement are not yet confirmed. Check the current portal terms. Product prices, delivery charges and supplier fees are separate.</p>
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <article className="rounded-2xl border border-[#e9dfea] bg-[#fbf7fc] p-6">
          <h3 className="text-lg font-extrabold text-[#312347]">Buyer journey</h3>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-[#665d6c]">
            <li>Open the marketplace and browse the product categories and listings currently available.</li>
            <li>Open a listing and review its product details, seller information and displayed terms.</li>
            <li>Use the enquiry or ordering action provided for that listing.</li>
            <li>Before committing, confirm the final price, applicable taxes or fees, payment method, delivery, returns and support terms shown by the marketplace or seller.</li>
          </ol>
        </article>
        <article className="rounded-2xl border border-[#e9dfea] bg-[#fbf7fc] p-6">
          <h3 className="text-lg font-extrabold text-[#312347]">Supplier journey</h3>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-[#665d6c]">
            <li>Open the marketplace and find the seller, supplier or contact option currently provided.</li>
            <li>Follow the onboarding instructions and submit only the business information requested through that route.</li>
            <li>Check listing eligibility, review or approval status, and product-publishing conditions returned by the marketplace.</li>
            <li>Use the marketplace's own enquiry and order tools to handle buyer questions where those tools are available.</li>
          </ol>
          <p className="mt-4 text-xs leading-5 text-[#756b7b]">Supplier verification, account approval, listing fees and seller service levels are not promised by this information page. Confirm current requirements on the marketplace.</p>
        </article>
      </div>
      <div className="mt-6 rounded-xl border border-[#eadfed] bg-white p-5">
        <h3 className="font-extrabold text-[#312347]">Payment, delivery, returns and disputes</h3>
        <p className="mt-2 text-sm leading-6 text-[#665d6c]">
          These are transaction-specific terms. Review the live listing and the marketplace or seller policy before placing an order; do not assume a particular payment gateway, delivery coverage, return window, refund guarantee or dispute outcome from this NEXORA overview page.
        </p>
      </div>
      <p className="mt-6 rounded-xl border border-[#eadfed] bg-[#fbf7fc] p-5 text-sm leading-6 text-[#665d6c]">
        The B2B Beauty Marketplace sells or promotes products and supplies. Marketplace Partner is a separate salon-appointment booking programme, currently marked Coming Soon. Its planned {marketplaceSplitLabel} booking model does not apply to B2B product orders.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <a href={NEXORA_B2B_MARKETPLACE_URL} target="_blank" rel="noopener noreferrer" onClick={() => trackNexoraMarketingEvent("marketplace_open", { placement: "b2b_marketplace_page_cta" })} className="nx-tactile inline-flex min-h-12 items-center justify-center rounded-full bg-[#312347] px-6 py-3 font-bold text-white">
          Open B2B Beauty Marketplace ↗
        </a>
        <a href="/faq#b2b-marketplace" className="nx-tactile inline-flex min-h-12 items-center justify-center rounded-full border border-[#d9cce1] px-6 py-3 font-bold text-[#312347]">Read marketplace FAQs</a>
        <a href={NEXORA_OFFICIAL_WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className="nx-tactile inline-flex min-h-12 items-center justify-center rounded-full border border-[#d9cce1] px-6 py-3 font-bold text-[#312347]">Contact NEXORA</a>
      </div>
      <p className="mt-3 text-xs leading-5 text-[#756b7b]">The marketplace link opens a separate service. Review its live policies and terms there before sharing business documents or making a purchase.</p>
    </section>
  );
}


function SalonJobPortalContent() {
  return (
    <section className="mx-auto max-w-6xl px-5 py-14" aria-labelledby="nexora-jobs-title">
      <p className="text-sm font-bold uppercase tracking-[.16em] text-[#775481]">BEAUTY INDUSTRY OPPORTUNITIES</p>
      <h2 id="nexora-jobs-title" className="mt-2 text-3xl font-extrabold text-[#312347]">Find beauty talent. Explore salon opportunities.</h2>
      <p className="mt-4 max-w-3xl leading-7 text-[#665d6c]">
        The NEXORA Salon Job Portal is a live, separate service connecting salon employers with beauty and wellness professionals who are exploring work opportunities. Employer listings and candidate applications take place through the portal's own workflow.
      </p>
      <p className="mt-3">Free job posting, duration and any SalonOS plan requirement are not yet confirmed. Review the live portal's listing terms before posting.</p>
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <article className="rounded-2xl border border-[#e9dfea] bg-[#fbf7fc] p-6">
          <h3 className="text-lg font-extrabold text-[#312347]">For salon employers</h3>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-[#665d6c]">
            <li>Open the employer area and review its account or registration instructions.</li>
            <li>Check current listing eligibility, any fees and employer-verification requirements before posting.</li>
            <li>Submit job information through the form and fields provided by the portal.</li>
            <li>Review candidate information and use the contact method offered by the portal.</li>
          </ol>
        </article>
        <article className="rounded-2xl border border-[#e9dfea] bg-[#fbf7fc] p-6">
          <h3 className="text-lg font-extrabold text-[#312347]">For beauty professionals</h3>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-[#665d6c]">
            <li>Open the job-seeker area and browse the listings currently available.</li>
            <li>Review the role, employer information and requirements shown for the opportunity.</li>
            <li>Prepare the candidate information requested by the portal and submit an application through its official form.</li>
            <li>Follow the portal's instructions for employer contact, interview updates and next steps.</li>
          </ol>
        </article>
      </div>
      <div className="mt-6 rounded-xl border border-[#eadfed] bg-white p-5">
        <h3 className="font-extrabold text-[#312347]">Profiles, applications and privacy</h3>
        <p className="mt-2 text-sm leading-6 text-[#665d6c]">
          Listing, candidate-profile, skill, document, verification and employer-contact fields depend on the portal's current forms. Before sharing personal details or documents, read the portal's own privacy notice and terms, understand how the information will be used, and submit it only through the portal's official route. The NEXORA website Privacy Notice does not claim to document every external portal data flow.
        </p>
      </div>
      <p className="mt-5 text-sm leading-6 text-[#665d6c]">
        A job listing or application does not guarantee an interview, selection, hire or job placement. Listing approval, verification, fees and support depend on current portal rules. <a className="font-bold underline" href="/faq#job-find-talent">How can salons find candidates?</a>
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <a href={NEXORA_SALON_JOB_PORTAL_URL} target="_blank" rel="noopener noreferrer" onClick={() => trackNexoraMarketingEvent("job_portal_open", { placement: "salon_job_page_cta" })} className="nx-tactile inline-flex min-h-12 items-center justify-center rounded-full bg-[#312347] px-6 py-3 font-bold text-white">
          Open Salon Job Portal ↗
        </a>
        <a href="/privacy" className="nx-tactile inline-flex min-h-12 items-center justify-center rounded-full border border-[#d9cce1] px-6 py-3 font-bold text-[#312347]">NEXORA Privacy Notice</a>
        <a href={NEXORA_OFFICIAL_WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className="nx-tactile inline-flex min-h-12 items-center justify-center rounded-full border border-[#d9cce1] px-6 py-3 font-bold text-[#312347]">Contact NEXORA</a>
      </div>
    </section>
  );
}


function GrowthPartnerNetworkContent() {
  const exampleNexoraCommissionPercent = GROWTH_PARTNER_QUALIFICATION_RULES.illustrativeExampleNexoraCommissionBps / 100;
  const bonusExampleCommission = 15000 * exampleNexoraCommissionPercent / 100;
  const bonusExampleReward = bonusExampleCommission * GROWTH_PARTNER_QUALIFICATION_RULES.activationBonusPercent / 100;

  return (
    <section className="mx-auto max-w-6xl px-5 py-14" aria-labelledby="nexora-growth-partner-title">
      <p className="text-sm font-bold uppercase tracking-[.16em] text-[#775481]">REFERRAL & ELIGIBLE REWARD PROGRAMME</p>
      <h2 id="nexora-growth-partner-title" className="mt-2 text-3xl font-extrabold text-[#312347]">Refer salons. Earn only when qualifying activity is verified.</h2>
      <p className="mt-4 max-w-3xl leading-7 text-[#665d6c]">
        The NEXORA Growth Partner Network is a referral and eligible-reward programme. Registering a partner account or salon alone does not create an earning entitlement. Any eligible commission share or reward depends on referral attribution, salon verification, genuine settled collections, refunds and reversals, and the written terms that apply to the partner.
      </p>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <article className="rounded-xl border border-[#eadfed] bg-[#fbf7fc] p-5">
          <h3 className="font-extrabold text-[#312347]">Who can apply?</h3>
          <p className="mt-2 text-sm leading-6 text-[#665d6c]">People interested in introducing salon businesses can review the registration criteria on the partner portal. The portal and current written offer control partner identity, region, account, KYC and approval requirements; this overview does not invent additional eligibility criteria. Registration alone is not approval or an earning event.</p>
        </article>
        <article className="rounded-xl border border-[#eadfed] bg-[#fbf7fc] p-5">
          <h3 className="font-extrabold text-[#312347]">Programme and enrolment status</h3>
          <p className="mt-2 text-sm leading-6 text-[#665d6c]">The NEXORA Growth Partner Network portal is a live destination for partner registration and onboarding information. Open the portal to review its current registration route, provide the requested details and follow the verification steps. Portal access does not itself approve an account or create an earning entitlement; current signed programme terms, referral attribution, salon eligibility and qualifying settled activity still apply.</p>
        </article>
      </div>

      <section className="mt-8" aria-labelledby="nexora-gpn-steps-title">
        <h3 id="nexora-gpn-steps-title" className="text-xl font-extrabold text-[#312347]">How the programme is assessed</h3>
        <ol className="mt-4 grid gap-4 md:grid-cols-2">
          <li className="rounded-2xl border border-[#e9dfea] bg-[#fbf7fc] p-5">
            <h4 className="font-extrabold text-[#312347]">1. Referral attribution</h4>
            <p className="mt-2 text-sm leading-6 text-[#665d6c]">Follow the referral steps provided by the partner portal. Check that the referred salon is recorded against the correct partner account; a registration on its own is not an earning event.</p>
          </li>
          <li className="rounded-2xl border border-[#e9dfea] bg-[#fbf7fc] p-5">
            <h4 className="font-extrabold text-[#312347]">2. Salon eligibility</h4>
            <p className="mt-2 text-sm leading-6 text-[#665d6c]">The published qualifying model requires the salon to be verified, KYC-approved and QR-active. The programme's current partner and salon eligibility checks still apply.</p>
          </li>
          <li className="rounded-2xl border border-[#e9dfea] bg-[#fbf7fc] p-5">
            <h4 className="font-extrabold text-[#312347]">3. Consecutive qualifying days</h4>
            <p className="mt-2 text-sm leading-6 text-[#665d6c]">Each qualifying day needs at least ₹{GROWTH_PARTNER_QUALIFICATION_RULES.minDailySettledQrRupees.toLocaleString('en-IN')} in genuine settled QR collections after refunds and at least ₹{GROWTH_PARTNER_QUALIFICATION_RULES.minDailyClearedNexoraCommissionRupees} in cleared NEXORA commission. The condition must be met for {GROWTH_PARTNER_QUALIFICATION_RULES.consecutiveQualifyingDays} consecutive qualifying days.</p>
          </li>
          <li className="rounded-2xl border border-[#e9dfea] bg-[#fbf7fc] p-5">
            <h4 className="font-extrabold text-[#312347]">4. Claim review</h4>
            <p className="mt-2 text-sm leading-6 text-[#665d6c]">Programme material describes a claim-review window on days {GROWTH_PARTNER_QUALIFICATION_RULES.claimReviewWindowStartDay}–{GROWTH_PARTNER_QUALIFICATION_RULES.claimReviewWindowEndDay}. Previous-period records, shop eligibility and a collection audit are reviewed before any approved fulfilment. This is a review window, not a guaranteed payout date.</p>
          </li>
        </ol>
      </section>

      <section className="mt-10" aria-labelledby="nexora-gpn-rewards-title">
        <h3 id="nexora-gpn-rewards-title" className="text-xl font-extrabold text-[#312347]">Advertised Growth Partner earning model</h3>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <article className="rounded-2xl border border-[#e9dfea] bg-white p-5">
            <h4 className="font-extrabold text-[#312347]">One-time activation bonus</h4>
            <p className="mt-2 text-sm leading-6 text-[#665d6c]">The programme material advertises a {GROWTH_PARTNER_QUALIFICATION_RULES.activationBonusPercent}% bonus on eligible NEXORA commission earned during the qualifying {GROWTH_PARTNER_QUALIFICATION_RULES.consecutiveQualifyingDays}-day period, subject to attribution, audit and approval.</p>
            <p className="mt-3 rounded-xl bg-[#fbf7fc] p-4 text-sm leading-6 text-[#49345e]"><strong>Illustrative example:</strong> ₹15,000 of qualifying settled QR collections at a {exampleNexoraCommissionPercent}% NEXORA rate gives ₹{bonusExampleCommission.toLocaleString('en-IN')} NEXORA commission. A {GROWTH_PARTNER_QUALIFICATION_RULES.activationBonusPercent}% bonus on that commission is ₹{bonusExampleReward.toLocaleString('en-IN')}, before adjustments and subject to approval.</p>
          </article>
          <article className="rounded-2xl border border-[#e9dfea] bg-white p-5">
            <h4 className="font-extrabold text-[#312347]">Recurring Growth Share schedule</h4>
            <table className="mt-3 w-full text-left text-sm">
              <caption className="sr-only">Advertised partner share of eligible NEXORA commission</caption>
              <thead><tr><th className="border-b border-[#eee] py-2 pr-3">Period</th><th className="border-b border-[#eee] py-2">Share</th></tr></thead>
              <tbody>
                {GROWTH_PARTNER_SHARE_RATES.map(([period, rate]) => <tr key={period}><th className="border-b border-[#eee] py-2 pr-3 font-semibold">{period}</th><td className="border-b border-[#eee] py-2">{rate}</td></tr>)}
              </tbody>
            </table>
            <p className="mt-3 text-sm leading-6 text-[#665d6c]">The share is calculated on eligible NEXORA commission, not the salon's total sales. Programme material describes a {GROWTH_PARTNER_QUALIFICATION_RULES.describedPayoutCycleDays}-day payout cycle. {GROWTH_PARTNER_QUALIFICATION_RULES.cashGrowthShareEnabledOnWebsite ? 'Cash Growth Share is available only under the current written offer and eligibility rules.' : 'Cash Growth Share is not enabled through this website.'} Confirm current payout eligibility and the applicable written offer separately.</p>
          </article>
        </div>
      </section>

      <div className="mt-6 rounded-xl border border-[#eadfed] bg-[#fbf7fc] p-5">
        <h3 className="font-extrabold text-[#312347]">Milestone rewards, tax and programme status</h3>
        <p className="mt-2 text-sm leading-6 text-[#665d6c]">Milestone items are separate non-cash recognition, not the same thing as the one-time activation bonus or recurring Growth Share. Qualifying-shop counts, collection periods, refund/reversal adjustments and reward fulfilment are verified against the approved programme rules.</p>
        <p className="mt-2 text-sm leading-6 text-[#665d6c]">The public programme material does not state a definitive tax/TDS rate or a universal payout promise. Confirm the applicable tax handling, deductions, claim process and current terms in writing before relying on a payment or reward.</p>
      </div>

      <div className="mt-6 flex flex-wrap gap-3">
        <a href={NEXORA_GROWTH_PARTNER_NETWORK_URL} target="_blank" rel="noopener noreferrer" onClick={() => trackNexoraMarketingEvent("growth_partner_open", { placement: "growth_partner_page_cta" })} className="nx-tactile inline-flex min-h-12 items-center justify-center rounded-full bg-[#312347] px-6 py-3 font-bold text-white">Open Growth Partner Network ↗</a>
        <a href={GROWTH_PARTNER_EARNINGS_PATH} className="nx-tactile inline-flex min-h-12 items-center justify-center rounded-full border border-[#d9cce1] px-6 py-3 font-bold text-[#312347]">See milestone rewards and verification</a>
        <a href="/faq#growth-partner-qualify" className="nx-tactile inline-flex min-h-12 items-center justify-center rounded-full border border-[#d9cce1] px-6 py-3 font-bold text-[#312347]">Read Growth Partner FAQs</a>
        <a href={NEXORA_OFFICIAL_WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className="nx-tactile inline-flex min-h-12 items-center justify-center rounded-full border border-[#d9cce1] px-6 py-3 font-bold text-[#312347]">Contact NEXORA support</a>
      </div>
      <p className="mt-4 text-xs leading-5 text-[#756b7b]">No guaranteed income, qualified salon, reward, cash payout or payout date is promised. Programme terms are updated by the programme owner and the partner's current written offer controls.</p>
    </section>
  );
}

