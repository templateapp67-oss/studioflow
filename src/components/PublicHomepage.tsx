import React, { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  BriefcaseBusiness,
  CalendarCheck2,
  Check,
  ChevronDown,
  Clock3,
  Eye,
  Images,
  IndianRupee,
  LayoutTemplate,
  MessageCircle,
  MonitorSmartphone,
  Rocket,
  Sparkles,
  Star,
  UsersRound,
  WandSparkles,
} from 'lucide-react';
import { NEXORA_PUBLIC_TEMPLATES, NEXORA_PUBLIC_TEMPLATES_BY_ID } from '../lib/nexoraPublicTemplates';
import { applyPublicSeoMetadata, NEXORA_HOME_SEO } from '../lib/publicSeo';
import {
  NEXORA_CATEGORIES,
  nexoraCategoryFilters,
  nexoraDisplayName,
  sortTemplatesByPriority,
} from '../lib/nexoraTemplateCatalogue';
import type { BusinessTypeId } from '../types';
import { NexoraTemplateLibrary } from './nexora/NexoraTemplateLibrary';
import { CategoryIconTile, NexoraBrandMark } from './nexora/NexoraBrand';
import { SiteHeader } from './nexora-landing/sections/SiteHeader';
import { NexoraBreadcrumbs } from './nexora-landing/sections/NexoraBreadcrumbs';
import { HoverCard } from './nexora-pricing/table/FeatureInfoTooltip';
import { NEXORA_OFFICIAL_WHATSAPP_URL } from '../lib/whatsappContact';
import { NEXORA_KNOWLEDGE_BASE_URL } from '../lib/nexoraSupport';
import { LUXURY_EDITORIAL_IMAGES } from '../lib/luxuryEditorial';
import './publicHomepage.css';

const TemplatePreviewModal = lazy(() => import('./TemplatePreviewModal').then((module) => ({ default: module.TemplatePreviewModal })));

export const PUBLIC_SIGNUP_PATH = '/login?auth=signup';

export function templateSignupPath(templateId?: BusinessTypeId) {
  return templateId
    ? `${PUBLIC_SIGNUP_PATH}&template=${encodeURIComponent(templateId)}&create=1`
    : PUBLIC_SIGNUP_PATH;
}

const navigation = [
  { label: 'Partner Rewards', href: '/partner-rewards' },
  { label: 'Salon OS', href: '/salon-os' },
  { label: 'Privacy', href: '/privacy' },
  { label: 'About NEXORA', href: '/about' },
  { label: 'Categories', href: '#salon-categories' },
  { label: '16 Templates', href: '#nexora-template-library' },
  { label: 'How It Works', href: '#how-it-works' },
  { label: 'Features', href: '#features' },
  { label: 'Pricing', href: '/pricing' },
  { label: 'Help Centre', href: NEXORA_KNOWLEDGE_BASE_URL },
];

const moreLinks = [
  { label: 'Salon Onboarding', href: '/salon-onboarding' },
  { label: 'Salon Growth', href: '/salon-growth' },
  { label: 'Growth Partner Rewards', href: '/growth-partner-rewards' },
  { label: 'Partner Rewards & Recognition', href: '/partner-rewards' },
];

const homepageWhatsAppAction = {
  label: 'WhatsApp',
  compactLabel: 'Chat with NEXORA on WhatsApp',
  className: 'nexora-site-header__secondary--whatsapp',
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

const steps = [
  {
    number: '01',
    title: 'Choose Your Template',
    description: 'Choose a suitable design from the 16 existing templates.',
    Icon: LayoutTemplate,
  },
  {
    number: '02',
    title: 'Customise Your Website',
    description: 'Add salon details, images, services, staff information and other business details.',
    Icon: WandSparkles,
  },
  {
    number: '03',
    title: 'Launch Your Website',
    description: 'Publish your salon website and share it with customers.',
    Icon: Rocket,
  },
];

const features = [
  {
    title: 'Ready-made salon websites',
    description: 'Start with one of 16 purpose-built salon, spa and beauty-business templates.',
    Icon: LayoutTemplate,
  },
  {
    title: 'Easy website customisation',
    description: 'Update your branding, content, images and business details without coding.',
    Icon: WandSparkles,
  },
  {
    title: 'Services & pricing',
    description: 'Manage your service menu, categories, durations and INR pricing in one place.',
    Icon: IndianRupee,
  },
  {
    title: 'Staff profiles',
    description: 'Introduce your team with roles, experience, specialties and profile photos.',
    Icon: UsersRound,
  },
  {
    title: 'Online appointment booking',
    description: 'Let customers choose services and request appointments through your website.',
    Icon: CalendarCheck2,
  },
  {
    title: 'Gallery & customer reviews',
    description: 'Show your salon work and publish customer feedback on your website.',
    Icon: Images,
  },
  {
    title: 'Mobile-friendly websites',
    description: 'Give customers a clear, responsive experience on phones, tablets and desktops.',
    Icon: MonitorSmartphone,
  },
  {
    title: 'Easy business management',
    description: 'Keep website content, staff, services and appointments together in your workspace.',
    Icon: BriefcaseBusiness,
  },
];

/**
 * Broader buckets for the "Popular salon categories" shortcuts.
 *
 * Hick's Law asks for fewer initial options or broader groups. This does both:
 * each bucket previews its two most popular categories, and "Show all" reveals
 * every category in its bucket. Bucket membership is presentation only — the
 * underlying category IDs, filters and counts never change.
 */
const CATEGORY_BUCKETS = [
  {
    id: 'hair',
    label: 'Hair & Barbering',
    description: 'Cuts, colour, beard care and grooming.',
    categoryIds: [
      'haircut-studio',
      'barber-shop',
      'mens-hair-studio',
      'unisex-salon',
      'hair-colour-studio',
      'hair-spa',
    ],
  },
  {
    id: 'beauty',
    label: 'Beauty, Nails & Makeup',
    description: 'Parlours, nails, bridal and everyday makeovers.',
    categoryIds: ['beauty-parlour', 'nail-studio', 'makeup-studio', 'bridal-makeup', 'lash-brow'],
  },
  {
    id: 'skin-spa',
    label: 'Skin, Spa & Body Art',
    description: 'Clinics, massage, ayurveda and tattoo studios.',
    categoryIds: ['skin-aesthetic-clinic', 'massage-wellness', 'ayurvedic-wellness', 'tattoo-body-art'],
  },
] as const;

/** Categories shown per bucket before the visitor expands the section. */
const CATEGORY_PREVIEW_PER_BUCKET = 2;

function PublicBrand() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <NexoraBrandMark size="md" />
      <span className="flex flex-col leading-none">
        <span className="font-display text-lg font-black uppercase tracking-[0.2em] text-[#1B1630]">NEXORA</span>
        <span className="mt-1 text-[9px] font-bold uppercase tracking-[0.2em] text-[#7A4E8F]">Salon OS</span>
      </span>
    </span>
  );
}

/** Public marketing homepage, also shown to authenticated owners at the site root. All template content comes from the existing registry. */
export function PublicHomepage({ authenticated = false }: { authenticated?: boolean } = {}) {
  const templates = sortTemplatesByPriority(NEXORA_PUBLIC_TEMPLATES);
  const categoryFilters = nexoraCategoryFilters(templates).slice(1);
  const [activeCategory, setActiveCategory] = useState('all');
  const [previewId, setPreviewId] = useState<BusinessTypeId | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showAllCategories, setShowAllCategories] = useState(false);
  const closePreview = useCallback(() => setPreviewId(null), []);

  useEffect(() => {
    applyPublicSeoMetadata(NEXORA_HOME_SEO);
  }, []);

  const scrollToLibrary = useCallback(() => {
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    document.getElementById('nexora-template-library')?.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'start',
    });
  }, []);

  const chooseCategory = useCallback((categoryId: string) => {
    setActiveCategory(categoryId);
    window.setTimeout(scrollToLibrary, 0);
  }, [scrollToLibrary]);

  const customizeTemplate = useCallback((templateId: BusinessTypeId) => {
    window.location.assign(templateSignupPath(templateId));
  }, []);

  const previewTemplate = useCallback((templateId: BusinessTypeId) => {
    setMenuOpen(false);
    setPreviewId(templateId);
  }, []);

  const heroTemplate = NEXORA_PUBLIC_TEMPLATES_BY_ID.hair_salon;

  // Hick's Law: the categories section groups all fifteen business types into
  // three buckets, each previewing two popular categories. "Show all" reveals
  // every category in its bucket, and the library filters below always carry
  // the full set.
  const categoryShortcuts = NEXORA_CATEGORIES.filter((category) =>
    categoryFilters.some((entry) => entry.id === category.categoryId),
  );
  const categoryBuckets = CATEGORY_BUCKETS.map((bucket) => ({
    ...bucket,
    categories: bucket.categoryIds.flatMap((categoryId) => {
      const category = categoryShortcuts.find((entry) => entry.categoryId === categoryId);
      return category ? [category] : [];
    }),
  })).filter((bucket) => bucket.categories.length > 0);
  // The disclosure must stay on screen after expanding, otherwise there is no
  // way back to the collapsed state. Base it on the collapsed total, not the
  // current visibility.
  const collapsedCategoryCount = categoryBuckets.reduce(
    (total, bucket) => total + Math.min(CATEGORY_PREVIEW_PER_BUCKET, bucket.categories.length),
    0,
  );
  const hasMoreCategories = categoryShortcuts.length > collapsedCategoryCount;

  return (
    <div className="public-homepage min-h-screen bg-surface font-body-md text-on-surface antialiased">
      <a className="public-skip-link" href="#public-main-content">Skip to main content</a>
      <SiteHeader
        appearance="homepage"
        brand={<PublicBrand />}
        links={navigation}
        mobileLinks={navigation}
        overflowLinks={moreLinks}
        overflowLabel="MORE"
        secondaryAction={homepageWhatsAppAction}
        currentPath="/"
        primaryAction={{
          label: authenticated ? 'Open Workspace' : 'Get Started',
          href: authenticated ? '/login' : PUBLIC_SIGNUP_PATH,
        }}
        showLogin
        loginHref="/login"
        loginLabel={authenticated ? 'Owner Workspace' : 'Sign In'}
        authenticated={authenticated}
        menuOpen={menuOpen}
        onMenuOpenChange={setMenuOpen}
      />

      <main id="public-main-content">
        {/* 1 · Premium hero — keeps the real NEXORA template and signup flows */}
        <section aria-labelledby="public-home-title" className="relative isolate overflow-hidden border-b border-[#E9DED5] bg-[#FBF7F3]">
          <div aria-hidden="true" className="pointer-events-none absolute -right-32 -top-36 h-[460px] w-[460px] rounded-full bg-[#EBCFC9]/35 blur-3xl" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-52 -left-40 h-[420px] w-[420px] rounded-full bg-[#E9DCCB]/45 blur-3xl" />
          <div className="relative mx-auto grid max-w-[1440px] items-center gap-9 px-4 py-10 sm:px-6 sm:py-14 lg:grid-cols-[0.92fr_1.08fr] lg:gap-14 lg:px-10 lg:py-20 xl:gap-20">
            {/* The headline column owns its own stacking context (see
                .public-hero-copy). Decorative labels live inside the media
                column and can never be painted across this text. */}
            <div className="public-hero-copy min-w-0">
              <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#E5D5CD] bg-white/90 px-3.5 py-2 text-xs font-extrabold tracking-[0.02em] text-[#39263A] shadow-sm">
                <Sparkles size={14} aria-hidden="true" className="text-[#9C566F]" />
                Your salon. Your website. Your brand.
              </div>
              <NexoraBreadcrumbs path="/" />
              <h1 id="public-home-title" className="max-w-[680px] font-display text-[2.35rem] font-extrabold leading-[1.08] tracking-[-0.035em] text-[#251A24] sm:text-5xl lg:text-[3.3rem] xl:text-[3.7rem]" style={{ textWrap: 'balance' }}>
                Build your salon website and manage appointments, customers, billing and more.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-7 text-[#51434D] sm:text-lg sm:leading-8">
                Choose a ready-made NEXORA design, add your services and business details, and give customers a simple way to explore your salon and book appointments.
              </p>
              <div className="mt-7 flex flex-col gap-3 sm:flex-row">
                <HoverCard
                  label="NEXORA Template Library link preview"
                  className="public-homepage__template-preview"
                  trigger={(
                    <a
                      href="#nexora-template-library"
                      className={`nx-home-btn ${authenticated ? 'nx-home-btn--secondary' : 'nx-home-btn--primary'}`}
                    >
                      Explore 16 Templates <ArrowRight size={17} aria-hidden="true" />
                    </a>
                  )}
                >
                  <div className="public-homepage__template-preview-card">
                    <span className="nx-hover-card__eyebrow">This page · section preview</span>
                    <h2 className="nx-hover-card__title">NEXORA Template Library</h2>
                    <p className="nx-hover-card__summary">Browse salon, spa and beauty-business website designs before choosing a template.</p>
                    <div className="nx-hover-card__meta" aria-label="Library contents">
                      <span>16 templates</span>
                      <span>15 categories</span>
                    </div>
                    <a className="nx-hover-card__action" href="#nexora-template-library">
                      Browse the library <ArrowRight size={14} aria-hidden="true" />
                    </a>
                  </div>
                </HoverCard>
                {/* Same action, same treatment as the header: dark primary with
                    the shared arrow. Signed-out visitors keep the supporting
                    style so the hero has a single primary action either way. */}
                <a
                  href={authenticated ? '/login' : PUBLIC_SIGNUP_PATH}
                  className={`nx-home-btn ${authenticated ? 'nx-home-btn--primary' : 'nx-home-btn--secondary'}`}
                >
                  {authenticated ? 'Open Workspace' : 'Get Started'} <ArrowRight size={16} aria-hidden="true" />
                </a>
              </div>
              <a
                data-nexora-whatsapp-cta="hero"
                href={NEXORA_OFFICIAL_WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="nx-home-btn nx-home-btn--quiet mt-4 self-start sm:mt-2"
              >
                <MessageCircle size={17} aria-hidden="true" />
                Questions? Chat with NEXORA on WhatsApp
              </a>
              <ul className="mt-7 flex flex-wrap gap-x-5 gap-y-3 text-xs font-semibold text-[#51434D]" aria-label="NEXORA product features">
                <li className="inline-flex items-center gap-1.5">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#F1E1E4] text-[#743D55]"><Check size={12} strokeWidth={3} aria-hidden="true" /></span>
                  {templates.length} ready-made designs
                </li>
                <li className="inline-flex items-center gap-1.5">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#F1E1E4] text-[#743D55]"><Check size={12} strokeWidth={3} aria-hidden="true" /></span>
                  No coding required
                </li>
                <li className="inline-flex items-center gap-1.5">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#F1E1E4] text-[#743D55]"><Check size={12} strokeWidth={3} aria-hidden="true" /></span>
                  Preview before signup
                </li>
              </ul>
              <p className="mt-5 text-xs font-medium text-[#62515B]">
                Built for salons, spas, beauty parlours and wellness businesses.
              </p>
            </div>

            <div className="public-hero-media mx-auto w-full min-w-0 max-w-[680px] lg:mx-0">
              <div className="public-hero-photo relative isolate overflow-hidden rounded-3xl border border-[#E5D5CD] bg-[#EADBD4] shadow-[0_24px_70px_rgba(59,36,49,0.18)]">
                <picture className="block h-full w-full">
                  <source
                    type="image/webp"
                    srcSet={LUXURY_EDITORIAL_IMAGES.hero.srcSet}
                    sizes="(max-width: 639px) calc(100vw - 32px), (max-width: 1023px) calc(100vw - 48px), (max-width: 1439px) 48vw, 620px"
                  />
                  <img
                    src="/templates/luxury-editorial/hero-fallback.jpg"
                    alt={LUXURY_EDITORIAL_IMAGES.hero.alt}
                    width={288}
                    height={360}
                    loading="eager"
                    fetchPriority="high"
                    decoding="async"
                    className="h-full w-full object-cover object-center"
                  />
                </picture>
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#241820]/75 via-[#241820]/5 to-transparent" />
                <div className="absolute left-4 top-4 inline-flex items-center gap-2 rounded-full border border-[#E5D5CD] bg-white px-3 py-2 text-[10px] font-extrabold tracking-[0.04em] text-[#39263A] shadow-md sm:left-5 sm:top-5">
                  <span className="h-2 w-2 rounded-full bg-[#9C566F]" aria-hidden="true" />
                  NEXORA · Featured design
                </div>
                {/* Opaque caption panel: text over a photo scrim can never be measured
                    by axe-core, and the scrim alone cannot guarantee 4.5:1 on every
                    image. A solid panel makes the contrast fixed and verifiable. */}
                <div className="absolute inset-x-3 bottom-3 rounded-2xl bg-[#241820] px-4 py-3 text-white shadow-lg sm:inset-x-4 sm:bottom-4 sm:px-5 sm:py-4">
                  <p className="text-xs font-bold leading-4 tracking-[0.06em] text-[#F5DDE4]">Haircut Studio · Template 01</p>
                  <h2 className="mt-1 max-w-[520px] font-display text-xl font-semibold leading-snug sm:text-2xl">
                    {nexoraDisplayName('hair_salon', heroTemplate.title)}
                  </h2>
                  <p className="mt-2 max-w-md text-sm leading-6 text-[#F0E7EB]">
                    A real website design to preview, personalise and make your own.
                  </p>
                </div>
              </div>

              <div className="relative mt-4 flex flex-col gap-3 rounded-2xl border border-[#E5D5CD] bg-white p-4 shadow-[0_12px_34px_rgba(59,36,49,0.08)] sm:flex-row sm:items-center sm:justify-between sm:px-5">
                {/* The template name is already the H2 over the artwork. This bar
                    carries only the next step, so the title is not repeated. */}
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#3F3550]">Open the actual template preview before creating your website.</p>
                </div>
                <button
                  type="button"
                  onClick={() => previewTemplate('hair_salon')}
                  aria-label={`Open interactive preview of ${nexoraDisplayName('hair_salon', heroTemplate.title)}`}
                  className="nx-home-btn nx-home-btn--primary shrink-0"
                >
                  <Eye size={15} aria-hidden="true" /> Open interactive preview
                </button>
              </div>
              {/* Decorative badge: anchored inside the media card from lg up, where
                  the media sits beside the headline. It never overlaps the H1 and
                  is hidden in the single-column layout where negative offsets could
                  drift into the copy above. */}
              <div data-hero-badge className="public-hero-badge pointer-events-none absolute right-3 top-3 z-10 hidden items-center gap-2 rounded-2xl border border-[#E5D5CD] bg-white px-3.5 py-3 shadow-xl lg:flex">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#F7E9EB] text-[#743D55]"><Clock3 size={17} aria-hidden="true" /></span>
                <span><strong className="block text-xs text-[#251A24]">Simple guided setup</strong><span className="text-[10px] text-[#62515B]">No code needed</span></span>
              </div>
            </div>
          </div>
        </section>

        {/* 2 · Existing category system, connected to the library's own filter state */}
        <section id="salon-categories" aria-labelledby="salon-categories-title" className="scroll-mt-24 bg-white">
          <div className="mx-auto max-w-[1440px] px-4 py-16 sm:px-6 sm:py-20 lg:px-10">
            <div>
              <p className="text-xs font-extrabold tracking-[0.02em] text-primary">Find your perfect starting point</p>
              {/* The heading and its global action share one row so the button
                  sits on the heading line, at the container edge, instead of
                  floating mid-height between the title and the grid. */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                <h2 id="salon-categories-title" className="font-display text-3xl font-extrabold tracking-tight text-[#1B1630] sm:text-4xl">Popular salon categories</h2>
                <a href="#nexora-template-library" onClick={() => setActiveCategory('all')} className="nx-home-btn nx-home-btn--secondary shrink-0">
                  View All Templates <ArrowRight size={15} aria-hidden="true" />
                </a>
              </div>
              <p className="mt-3 max-w-2xl text-sm leading-6 text-[#5B5470] sm:text-base">Choose your business type to see its matching NEXORA template. Categories are grouped by speciality, and every shortcut uses the same library filters below.</p>
            </div>

            <div id="salon-category-grid" className="mt-9 grid gap-7 lg:grid-cols-3 lg:gap-6">
              {categoryBuckets.map((bucket) => {
                const preview = showAllCategories
                  ? bucket.categories
                  : bucket.categories.slice(0, CATEGORY_PREVIEW_PER_BUCKET);
                return (
                  <div
                    key={bucket.id}
                    role="group"
                    aria-labelledby={`salon-category-group-${bucket.id}`}
                    className="min-w-0"
                  >
                    <h3 id={`salon-category-group-${bucket.id}`} className="font-display text-base font-extrabold text-[#1B1630]">
                      {bucket.label}
                    </h3>
                    <p className="mt-1 text-xs leading-5 text-[#6B5E7A]">{bucket.description}</p>
                    <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-1">
                      {preview.map((category) => {
                        const filter = categoryFilters.find((entry) => entry.id === category.categoryId);
                        if (!filter) return null;
                        const selected = activeCategory === category.categoryId;
                        return (
                          <button
                            key={category.categoryId}
                            type="button"
                            data-category-shortcut={category.categoryId}
                            aria-pressed={selected}
                            onClick={() => chooseCategory(category.categoryId)}
                            className={`nx-home-filter nx-home-filter--card group flex min-w-0 flex-col items-start text-left ${selected ? 'is-selected' : ''}`}
                          >
                            <span className="flex w-full items-start justify-between gap-2">
                              <CategoryIconTile icon={category.icon} color={category.color} tint={category.tint} size="md" />
                              <span className="rounded-full bg-white px-2 py-1 text-[10px] font-extrabold text-[#6B5E7A] ring-1 ring-[#E4DCCB]">{filter.count} {filter.count === 1 ? 'design' : 'designs'}</span>
                            </span>
                            <span className="mt-4 text-sm font-extrabold leading-snug text-[#1B1630]">{category.categoryName}</span>
                            <span className="mt-1.5 hidden text-xs leading-5 text-[#6B5E7A] sm:block">{category.categoryDescription}</span>
                            <span className="mt-auto inline-flex items-center gap-1 pt-3 text-xs font-extrabold uppercase tracking-wider text-[#7A4E8F]">View template{filter.count > 1 ? 's' : ''} <ArrowRight size={12} aria-hidden="true" className="transition group-hover:translate-x-0.5" /></span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {hasMoreCategories && (
              <div className="mt-6 flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAllCategories((open) => !open)}
                  aria-expanded={showAllCategories}
                  aria-controls="salon-category-grid"
                  className="nx-home-btn nx-home-btn--secondary"
                >
                  {showAllCategories ? 'Show fewer categories' : `Show all ${categoryShortcuts.length} categories`}
                  <ChevronDown
                    size={16}
                    aria-hidden="true"
                    className={`transition-transform ${showAllCategories ? 'rotate-180' : ''}`}
                  />
                </button>
                <p className="text-xs text-[#6B5E7A]">
                  Or filter the full template library below by any salon type.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* 3 · The one existing 16-template library */}
        <div className="bg-surface py-16 sm:py-20">
          <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10">
            <NexoraTemplateLibrary
              appearance="public-homepage"
              templates={templates}
              activeCategory={activeCategory}
              onCategoryChange={setActiveCategory}
              onPreview={previewTemplate}
              onCustomize={customizeTemplate}
            />
          </div>
        </div>

        {/* 4 · Three-step launch process */}
        <section id="how-it-works" aria-labelledby="how-it-works-title" className="scroll-mt-24 bg-[#2A1E4A] text-white">
          <div className="mx-auto max-w-[1440px] px-4 py-16 sm:px-6 sm:py-20 lg:px-10">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-xs font-extrabold tracking-[0.02em] text-[#C9A66B]">From idea to online</p>
              <h2 id="how-it-works-title" className="mt-3 font-display text-3xl font-extrabold tracking-tight text-white sm:text-4xl">How it works</h2>
              <p className="mt-3 text-sm leading-6 text-[#E4DCCB] sm:text-base">Three clear steps between your salon and a professional website.</p>
            </div>
            <ol className="mt-10 grid gap-5 lg:grid-cols-3 lg:gap-7">
              {steps.map(({ number, title, description, Icon }) => (
                <li key={number} className="relative rounded-2xl border border-white/15 bg-[#3E2A63]/70 p-6 shadow-xl sm:p-7">
                  <div className="flex items-center justify-between gap-4">
                    <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F6F1E6] text-[#7A4E8F]"><Icon size={23} aria-hidden="true" /></span>
                    <span className="font-display text-3xl font-extrabold text-[#C9A66B]">{number}</span>
                  </div>
                  <h3 className="mt-6 font-display text-xl font-extrabold text-white">{title}</h3>
                  <p className="mt-3 text-sm leading-6 text-[#E4DCCB]">{description}</p>
                </li>
              ))}
            </ol>
            <div className="mt-9 text-center">
              <a href={authenticated ? '/login' : PUBLIC_SIGNUP_PATH} className="nx-home-btn nx-home-btn--secondary">
                {authenticated ? 'Open Owner Workspace' : 'Start building your website'} <ArrowRight size={16} aria-hidden="true" />
              </a>
            </div>
          </div>
        </section>

        {/* 5 · Existing supported capabilities only */}
        <section id="features" aria-labelledby="features-title" className="scroll-mt-24 bg-white">
          <div className="mx-auto max-w-[1440px] px-4 py-16 sm:px-6 sm:py-20 lg:px-10">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-xs font-extrabold tracking-[0.02em] text-primary">One connected salon workspace</p>
              <h2 id="features-title" className="mt-3 font-display text-3xl font-extrabold tracking-tight text-[#1B1630] sm:text-4xl">Everything your salon website needs</h2>
              <p className="mt-3 text-sm leading-6 text-[#5B5470] sm:text-base">Practical tools already built into NEXORA Salon OS, from your first design to daily appointments.</p>
            </div>
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-5">
              {features.map(({ title, description, Icon }) => (
                <article key={title} className="rounded-2xl border border-[#E4DCCB] bg-[#FBF8F2]/60 p-5 transition hover:-translate-y-0.5 hover:border-[#C9A66B] hover:bg-white hover:shadow-lg sm:p-6">
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#EDE9FE] text-[#7A4E8F]"><Icon size={21} aria-hidden="true" /></span>
                  <h3 className="mt-5 font-display text-base font-extrabold leading-snug text-[#1B1630]">{title}</h3>
                  <p className="mt-2.5 text-sm leading-6 text-[#5B5470]">{description}</p>
                </article>
              ))}
            </div>
            <div className="mt-10 flex flex-col items-center justify-between gap-5 rounded-2xl border border-[#E4DCCB] bg-[#F6F1E6] p-6 sm:flex-row sm:p-7">
              <div className="flex items-start gap-3 text-center sm:text-left">
                <span className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-primary shadow-sm sm:inline-flex"><Star size={21} aria-hidden="true" /></span>
                <div><p className="font-display text-lg font-extrabold text-[#1B1630]">Your next salon website starts here.</p><p className="mt-1 text-sm text-[#5B5470]">Explore every template freely, then customise when you are ready.</p></div>
              </div>
              <a href="#nexora-template-library" className="nx-home-btn nx-home-btn--primary shrink-0">Explore Templates <ArrowRight size={15} aria-hidden="true" /></a>
            </div>
          </div>
        </section>
        <section className="border-y border-[#E9DED5] bg-[#FBF7F3] px-4 py-14 sm:px-6 lg:px-10" aria-labelledby="ecosystem-heading">
          <div className="mx-auto max-w-[1440px]">
            <div className="rounded-2xl bg-[#FBF7F3] p-4 sm:p-5">
            <p className="text-xs font-extrabold uppercase tracking-[.2em] text-[#8C4D67]">NEXORA SALONOS</p>
            <h2 id="ecosystem-heading" className="mt-3 max-w-3xl font-display text-3xl font-black text-[#1B1630] sm:text-4xl">Apne Business Ko Next Level Par Le Jaiye.</h2>
            <p className="mt-4 max-w-3xl leading-7 text-[#5B5470]">Nexora SalonOS helps Indian salons build their digital identity, manage customer relationships and organise their business through one connected platform.</p>
            <div className="mt-7 flex flex-wrap gap-3"><a href="/salon-growth" className="nx-home-btn nx-home-btn--primary">Explore Salon Growth</a><a href="#nexora-template-library" className="nx-home-btn nx-home-btn--secondary">Explore Salon Website Templates</a><a href={authenticated ? '/login' : PUBLIC_SIGNUP_PATH} className="nx-home-btn nx-home-btn--secondary">{authenticated ? 'Open Workspace' : 'Get Started'}</a></div>
            </div>
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[
              ['Digital salon branding', '/salon-onboarding'], ['Online booking & availability', '/salon-growth'], ['Customer management & recall', '/salon-growth'], ['Birthday and loyalty workflows', '/salon-growth'], ['Salon QR experience', '/salon-growth'], ['Customer discovery', '/salon-growth'], ['Salon business growth', '/salon-growth'], ['Growth Partner rewards', '/growth-partner-rewards'], ['NEXORA Partner Rewards & Jaipur Awards', '/partner-rewards'],
            ].map(([label, href]) => <a key={label} href={href} className="rounded-xl border border-[#E4DCCB] bg-white p-5 font-bold text-[#3F3550] shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">{label} <span aria-hidden="true">↗</span></a>)}</div>
            <div className="mt-8 rounded-2xl bg-white p-6 shadow-sm"><div className="flex flex-wrap items-center justify-between gap-4"><div><h3 className="text-xl font-extrabold text-[#1B1630]">Growth Partner Rewards</h3><p className="mt-1 text-sm text-[#5B5470]">Explore programme milestones and eligibility terms.</p></div><a href="/growth-partner-rewards" className="nx-home-btn nx-home-btn--secondary">Explore Growth Partner Rewards →</a></div></div>
            <div className="mt-5 grid grid-cols-1 min-w-0 gap-6 overflow-hidden rounded-3xl border border-[#E6D8E4] bg-[#24172D] p-5 text-white shadow-xl lg:grid-cols-[1.15fr_0.85fr] lg:items-center lg:p-8"><div className="rounded-2xl bg-[#24172D] p-2"><p className="text-xs font-black uppercase tracking-[.22em] text-[#F0C77E]">NEXORA TOP SALON JAIPUR AWARDS</p><h3 className="mt-3 max-w-2xl text-2xl font-black sm:text-3xl">Your Growth Deserves Recognition.</h3><p className="mt-3 max-w-2xl text-sm leading-6 text-[#F0E5EF]">Earn NEXORA-branded partner rewards, register for the fixed 90-day Jaipur salon competition and view verified competitor report cards.</p><a href="/partner-rewards" className="nx-home-btn nx-home-btn--secondary mt-5">Explore Partner Rewards & Recognition <ArrowRight size={15} aria-hidden="true" /></a></div><img className="w-full rounded-2xl border border-white/20" style={{ width: '100%', maxWidth: '100%', height: 'auto' }} src="/nexora-jaipur-awards/top-salon-jaipur-awards.svg" alt="NEXORA Top Salon Jaipur Awards poster" width="1600" height="1000" loading="lazy" decoding="async" /></div>
          </div>
        </section>
      </main>

      {/* 6 · Professional footer with working destinations only */}
      <footer className="bg-[#1B1630] text-[#E4DCCB]">
        <div className="mx-auto max-w-[1440px] px-4 py-12 sm:px-6 lg:px-10 lg:py-14">
          <div className="grid gap-10 border-b border-white/10 pb-10 md:grid-cols-2 lg:grid-cols-[1.35fr_0.8fr_0.8fr_1fr]">
            <div>
              <a href="/" aria-label="NEXORA Salon OS home" className="inline-flex rounded-md focus-visible:outline-2 focus-visible:outline-[#C9A66B]">
                <span className="inline-flex items-center gap-2.5"><NexoraBrandMark size="md" /><span className="flex flex-col leading-none"><span className="font-display text-lg font-black uppercase tracking-[0.2em] text-white">NEXORA</span><span className="mt-1 text-[9px] font-bold uppercase tracking-[0.2em] text-[#C9A66B]">Salon OS</span></span></span>
              </a>
              <p className="mt-5 max-w-sm text-sm leading-6 text-[#C8C0D3]">Professional salon websites, easy customisation and connected business tools for Indian beauty and wellness businesses.</p>
              <p className="mt-4 inline-flex items-center gap-2 text-xs font-semibold text-[#C9A66B]"><Check size={14} aria-hidden="true" /> 16 templates · 15 salon categories</p>
            </div>
            <nav aria-label="Footer product navigation">
              <p className="text-xs font-extrabold tracking-[0.02em] text-white">Product</p>
              <ul className="mt-4 grid gap-3 text-sm">
                {navigation.map((item) => <li key={item.href}><a href={item.href} className="inline-flex min-h-[28px] items-center text-[#C8C0D3] transition hover:text-white">{item.label}</a></li>)}
              </ul>
            </nav>
            <nav aria-label="Footer template navigation">
              <p className="text-xs font-extrabold tracking-[0.02em] text-white">Popular templates</p>
              <ul className="mt-4 grid gap-3 text-sm">
                {NEXORA_CATEGORIES.slice(0, 4).map((category) => (
                  <li key={category.categoryId}><a href="#nexora-template-library" onClick={() => setActiveCategory(category.categoryId)} className="inline-flex min-h-[28px] items-center text-[#C8C0D3] transition hover:text-white">{category.categoryName}</a></li>
                ))}
                <li><a href="#nexora-template-library" onClick={() => setActiveCategory('all')} className="inline-flex min-h-[28px] items-center font-bold text-[#C9A66B] hover:text-white">View All Templates</a></li>
              </ul>
            </nav>
            <nav aria-label="Footer account navigation">
              <p className="text-xs font-extrabold tracking-[0.02em] text-white">Your NEXORA account</p>
              <p className="mt-4 text-sm leading-6 text-[#C8C0D3]">Already have a salon workspace? {authenticated ? 'Open it to continue where you left off.' : 'Sign in to continue where you left off.'}</p>
              <div className="mt-5 flex flex-wrap gap-2.5">
                <a href="/login" className="nx-home-btn nx-home-btn--secondary">{authenticated ? 'Owner Workspace' : 'Sign In'}</a>
                <a href={authenticated ? '/login' : PUBLIC_SIGNUP_PATH} className="nx-home-btn nx-home-btn--primary">{authenticated ? 'Open Workspace' : 'Get Started'} <ArrowRight size={13} aria-hidden="true" /></a>
              </div>
            </nav>
          </div>
          <div className="mt-8 flex flex-col gap-3 rounded-2xl border border-white/15 bg-white/5 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-extrabold tracking-[0.02em] text-[#E9C98E]">Contact NEXORA</p>
            <p className="mt-1 text-sm font-semibold text-white">Questions about NEXORA Salon OS? Chat with our team.</p>
            <p className="mt-1 text-xs text-[#C8C0D3]">+91 7852877721</p>
          </div>
          <a
            href={NEXORA_KNOWLEDGE_BASE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="nx-home-btn nx-home-btn--secondary shrink-0"
          >
            Help Centre
          </a>
          <a
            data-nexora-whatsapp-cta="footer"
            href={NEXORA_OFFICIAL_WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="nx-home-btn nx-home-btn--secondary shrink-0 self-start sm:self-auto"
          >
            <MessageCircle size={18} aria-hidden="true" />
            WhatsApp Support
            <ArrowRight size={15} aria-hidden="true" />
          </a>
        </div>
        <div className="flex flex-col gap-3 pt-7 text-xs text-[#AFA5BC] sm:flex-row sm:items-center sm:justify-between">
            <p>© 2026 NEXORA Salon OS. Your brand, your business.</p>
            <p>Made for salons, spas and beauty professionals.</p>
          </div>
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
