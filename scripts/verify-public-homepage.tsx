import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseDocument } from 'htmlparser2';
import { textContent } from 'domutils';
import { AppRouter, requiresFullApplication } from '../src/AppRouter';
import { PublicHomepage, PUBLIC_SIGNUP_PATH, templateSignupPath } from '../src/components/PublicHomepage';
import { NEXORA_TAWK_WIDGET_URL } from '../src/components/NexoraTawkWidget';
import {
  buildWhatsAppClickToChatUrl,
  NEXORA_OFFICIAL_WHATSAPP_MESSAGE,
  NEXORA_OFFICIAL_WHATSAPP_NUMBER,
  NEXORA_OFFICIAL_WHATSAPP_URL,
} from '../src/lib/whatsappContact';
import { AuthPage } from '../src/components/AuthPage';
import { CATEGORY_TEMPLATES } from '../src/categoryTemplates';
import { NEXORA_TEMPLATE_META, nexoraTemplatePagePath } from '../src/lib/nexoraTemplateCatalogue';
import { NEXORA_ECOSYSTEM_ROUTES } from '../src/lib/nexoraEcosystemSeo';
import { NEXORA_HOME_JSONLD_ID, nexoraHomeSchema } from '../src/lib/nexoraHomeSchema';
import { nexoraPreviewImage } from '../src/lib/nexoraPreviewImages';
import { resolveSiteSlug } from '../src/lib/resolveSite';
import { generateSitemap, isEphemeralOrigin, sitemapOrigin, sitemapXml } from '../server/sitemap';
import { robotsTagForRequest } from '../server/robotsHeaders';
import { AUTH_CALLBACK_FRAGMENT_KEYS, AUTH_CALLBACK_QUERY_KEYS, hasAuthCallbackFragment, hasAuthCallbackQuery } from '../src/lib/authEntry';
import type { BusinessTypeId, SalonProfile } from '../types';
import {
  applyNoIndexMetadata,
  applyPublicSeoMetadata,
  hasNoIndexPathPrefix,
  NEXORA_HOME_OG_IMAGE,
  NEXORA_HOME_SEO,
  NEXORA_LOGIN_SEO,
  NEXORA_PUBLIC_ORIGIN,
  NOINDEX_QUERY_KEYS,
  NOINDEX_ROBOTS,
} from '../src/lib/publicSeo';
import { applySeoMetadata } from '../src/lib/useSeoMetadata';

const esc = (value: string) => value.replaceAll('&', '&amp;').replaceAll("'", '&#x27;').replaceAll('"', '&quot;');
assert.equal(requiresFullApplication({ pathname: '/', search: '', hash: '', hostname: 'www.nexora.app' }), false, 'public root stays lightweight');
assert.equal(requiresFullApplication({ pathname: '/', search: '?site=salon', hash: '', hostname: 'www.nexora.app' }), true, 'published salon route keeps using the application');
assert.equal(requiresFullApplication({ pathname: '/login', search: '', hash: '', hostname: 'www.nexora.app' }), true, 'auth routes keep using the application');
assert.equal(requiresFullApplication({ pathname: '/', search: '?app=1', hash: '', hostname: 'www.nexora.app' }), true, 'explicit application entry stays supported');
assert.equal(requiresFullApplication({ pathname: '/', search: '', hash: '', hostname: 'owner.nexorasalon.online' }), true, 'published salon subdomains keep using the application');

// Regression matrix: the prerendered public root must not swallow legacy query
// entries or Supabase auth callbacks/errors after the lightweight router split.
const publicRoot = { pathname: '/', hash: '', hostname: 'www.nexora.app' };
for (const search of ['', '?ref=ABC123', '?utm_source=audit']) {
  assert.equal(requiresFullApplication({ ...publicRoot, search }), false, `public root stays lightweight for ${search || '(no query)'}`);
}
assert.equal(requiresFullApplication({ ...publicRoot, search: '', hash: '#nexora-template-library' }), false, 'marketing fragments stay lightweight');
for (const key of ['site', 's', 'subdomain', 'app', 'customer', 'customer_ref', 'create', 'owner', 'panel', 'template', 'category', 'module', ...AUTH_CALLBACK_QUERY_KEYS]) {
  assert.equal(requiresFullApplication({ ...publicRoot, search: `?${key}=1` }), true, `legacy/application query must load the full app: ${key}`);
}
for (const key of AUTH_CALLBACK_FRAGMENT_KEYS) {
  assert.equal(requiresFullApplication({ ...publicRoot, search: '', hash: `#${key}=callback` }), true, `auth fragment must load the full app: ${key}`);
  assert.equal(hasAuthCallbackFragment(`#${key}=callback`), true, `application must treat ${key} fragment as an auth entry`);
}
for (const pathname of ['/login', '/login/', '/index.html', '/template-pages/hair-salon.html', '/salon-slug']) {
  assert.equal(requiresFullApplication({ pathname, search: '', hash: '', hostname: 'www.nexora.app' }), pathname === '/index.html' ? false : true, `path routing contract: ${pathname}`);
}
for (const key of AUTH_CALLBACK_QUERY_KEYS) {
  assert.equal(hasAuthCallbackQuery(`?${key}=1`), true, `application must treat ${key} as an auth entry`);
}
assert.equal(hasAuthCallbackQuery('?ref=ABC123'), false, 'business referrals alone stay on the public signup path');
assert.equal(NEXORA_PUBLIC_ORIGIN, 'https://nexorasalon.online', 'SEO must use the production domain, never a Vercel preview host');
const homeHtml = renderToStaticMarkup(<PublicHomepage />);
const authenticatedHomeHtml = renderToStaticMarkup(<PublicHomepage authenticated />);
const homepageCss = readFileSync('src/components/publicHomepage.css', 'utf8');
const homeDocument = parseDocument(homeHtml, { decodeEntities: true });
const findNodeById = (nodes: any[], id: string): any => {
  for (const node of nodes) {
    if (node.type === 'tag' && node.attribs?.id === id) return node;
    const found = findNodeById(node.children || [], id);
    if (found) return found;
  }
  return null;
};
const exploreSection = findNodeById(homeDocument.children, 'explore-nexora');
assert.ok(exploreSection, 'the Explore NEXORA SalonOS section renders');
assert.equal(exploreSection.parent.attribs?.id, 'public-main-content', 'Explore stays inside the homepage main landmark');
const mainChildren = exploreSection.parent.children.filter((node: any) => node.type === 'tag');
assert.equal(mainChildren.at(-1), exploreSection, 'Explore is immediately before the end of main and the existing footer');
const exploreLabels = [
  'Explore NEXORA SalonOS',
  'Products', 'Salon Management Software', 'Salon Website Builder', 'Customer Booking App',
  'Templates by business type', 'Hair salon', 'Barbershop', 'Beauty parlour', 'Nail studio', 'Hair spa',
  'Help choosing a plan', 'Compare pricing', 'Request a demo', 'Customer retention and growth',
  'Company and partners', 'About Nexora', 'Growth Partner programme', 'Jaipur Salon Awards',
];
const exploreText = textContent(exploreSection).replace(/\s+/g, ' ');
for (const label of exploreLabels) assert.ok(exploreText.includes(label), `Explore section includes "${label}"`);
const exploreLinks: any[] = [];
const collectExploreLinks = (nodes: any[]) => {
  for (const node of nodes) {
    if (node.type === 'tag' && node.name === 'a') exploreLinks.push(node.attribs?.href);
    collectExploreLinks(node.children || []);
  }
};
collectExploreLinks(exploreSection.children || []);
assert.deepEqual(exploreLinks, [
  '/salon-os', '/salon-onboarding', '/salon-os#customer-app-experience',
  '/template-pages/hair-salon.html', '/template-pages/barber.html', '/template-pages/beauty-parlour.html',
  '/template-pages/nail-studio.html', '/template-pages/hair-spa.html', '/pricing', '/salon-os#product-demo',
  '/salon-growth', '/about', '/growth-partner-rewards', '/partner-rewards',
], 'Explore points to published product, template, pricing and partner destinations');
assert.match(homeHtml, /public-explore__grid[^\"]*grid-cols-1[^\"]*sm:grid-cols-2[^\"]*lg:grid-cols-4/, 'Explore stacks on mobile, uses two columns at tablet widths and four on desktop');
assert.match(homepageCss, /\.public-homepage \.public-explore__link:hover/, 'Explore links have subtle hover styling');
assert.match(homepageCss, /\.public-homepage \.public-explore__link:focus-visible/, 'Explore links have a visible keyboard focus style');
const whatsappLinks: any[] = [];
const collectWhatsappLinks = (node: any) => {
  if (node.type === 'tag' && node.name === 'a' && node.attribs?.['data-nexora-whatsapp-cta']) whatsappLinks.push(node.attribs);
  for (const child of node.children ?? []) collectWhatsappLinks(child);
};
collectWhatsappLinks(parseDocument(homeHtml, { decodeEntities: true }));
assert.deepEqual(
  whatsappLinks.map((link) => link['data-nexora-whatsapp-cta']),
  ['desktop-header', 'hero', 'footer'],
  'homepage renders only the approved tracked WhatsApp links',
);
for (const link of whatsappLinks) {
  assert.equal(link.href, NEXORA_OFFICIAL_WHATSAPP_URL, 'every tracked WhatsApp action uses the official click-to-chat destination');
  assert.equal(link.target, '_blank', 'every WhatsApp action opens a new tab');
  assert.ok(link.rel.includes('noopener') && link.rel.includes('noreferrer'), 'every new-tab WhatsApp link is isolated from its opener');
}

// Live Chat is a hosted tawk.to widget on the public NEXORA homepage only.
assert.equal(
  NEXORA_TAWK_WIDGET_URL,
  'https://embed.tawk.to/6af928650ca0f03c41f84ba9/1k7ekbjg3',
  'homepage uses the exact tawk.to widget supplied for NEXORA',
);
assert.ok(!homeHtml.includes('embed.tawk.to'), 'the external widget is loaded client-side, not duplicated into prerendered HTML');

// NEXORA support click-to-chat must use the supplied E.164 business number and
// preserve the exact prefilled text after WhatsApp decodes its URL parameter.
assert.equal(NEXORA_OFFICIAL_WHATSAPP_NUMBER, '+91 7852877721');
assert.equal(new URL(NEXORA_OFFICIAL_WHATSAPP_URL).pathname, '/917852877721');
assert.equal(new URL(NEXORA_OFFICIAL_WHATSAPP_URL).searchParams.get('text'), NEXORA_OFFICIAL_WHATSAPP_MESSAGE);
assert.equal(
  NEXORA_OFFICIAL_WHATSAPP_URL,
  'https://wa.me/917852877721?text=Hi%2C%20I%20found%20your%20website%20and%20I%27d%20like%20more%20information%20about%20NEXORA%20Salon%20OS.',
  'official URL uses the correct international number and encoded message',
);
assert.equal(
  buildWhatsAppClickToChatUrl({ phoneNumber: '+91 7852877721' }),
  'https://wa.me/917852877721',
  'the reusable URL helper supports a blank optional message',
);
assert.equal(
  buildWhatsAppClickToChatUrl({ phoneNumber: '+1 (415) 555-0199', prefilledMessage: '  Hello there  ' }),
  'https://wa.me/14155550199?text=Hello%20there',
  'the reusable URL helper trims and encodes message text',
);
assert.throws(
  () => buildWhatsAppClickToChatUrl({ phoneNumber: '7852877721' }),
  /international format/,
  'the reusable URL helper rejects a number without a country code',
);
const expectedWhatsappHref = `href="${NEXORA_OFFICIAL_WHATSAPP_URL}"`;
assert.equal(
  homeHtml.split(expectedWhatsappHref).length - 1,
  3,
  'homepage renders one WhatsApp link each in desktop header, hero and footer',
);
assert.equal(
  (homeHtml.match(/data-nexora-whatsapp-cta="/g) || []).length,
  3,
  'server-rendered WhatsApp CTA placements are deliberate and non-duplicated',
);
assert.ok(homeHtml.includes('Questions? Chat with NEXORA on WhatsApp'), 'homepage hero provides a direct WhatsApp option');
assert.ok(homeHtml.includes('WhatsApp Support'), 'homepage footer provides a WhatsApp contact link');
assert.ok(homeHtml.includes('Help Centre'), 'homepage nav links to the public knowledge base');
assert.ok(homeHtml.includes('aria-label="Chat with NEXORA on WhatsApp"'), 'icon-only WhatsApp shortcut has an accessible name');
const homepageSource = readFileSync('src/components/PublicHomepage.tsx', 'utf8');
const siteHeaderSource = readFileSync('src/components/nexora-landing/sections/SiteHeader.tsx', 'utf8');
const mainSource = readFileSync('src/main.tsx', 'utf8');
assert.ok(mainSource.includes('<AppUpdateManagerAfterHydration />') && mainSource.includes('useEffect(() => setReady(true), [])'), 'app-update polling mounts after the hydration-safe first commit, including public pages');
const supportWidgetSource = readFileSync('src/components/NexoraTawkWidget.tsx', 'utf8');
assert.ok(supportWidgetSource.includes("script.src = NEXORA_TAWK_WIDGET_URL"), 'public marketing pages inject the hosted Live Chat script');
const supportWidgetCss = readFileSync('src/components/nexoraTawkWidget.css', 'utf8');
assert.ok(supportWidgetCss.includes('position: fixed') && supportWidgetCss.includes('left: max('), 'the unified support disclosure is fixed at the bottom-left on desktop and mobile');
assert.ok(supportWidgetCss.includes('width: fit-content'), 'the support disclosure hitbox hugs its trigger instead of covering unrelated controls');
assert.ok(supportWidgetSource.includes("tawkApi.hideWidget?.()"), 'Live Chat is hidden when leaving public marketing pages');
assert.ok(supportWidgetSource.includes('script.onerror = () => {') && supportWidgetSource.includes('script.remove();'), 'a failed widget request removes its script so a later attempt can retry');
assert.ok(supportWidgetSource.includes("document.getElementById(NEXORA_TAWK_WIDGET_SCRIPT_ID)"), 'widget script is not injected more than once');
const prerenderSource = readFileSync('scripts/prerender-public.tsx', 'utf8');
assert.ok(prerenderSource.includes("vite.ssrLoadModule('/src/components/NexoraTawkWidget.tsx')"), 'public prerender loads the shared support disclosure component');
assert.ok(prerenderSource.includes('withPublicSupport('), 'all prerendered public marketing routes include the same disclosure as client hydration');
const routerSource = readFileSync('src/AppRouter.tsx', 'utf8');
assert.ok(routerSource.includes('withNexoraPublicSupport(<NexoraPricingLandingPage />)'), 'pricing page gets Tawk chat');
assert.ok(routerSource.includes('withNexoraPublicSupport(<PublicHomepage authenticated={authenticated} />)'), 'homepage gets Tawk chat');
assert.ok(!routerSource.includes('withNexoraPublicSupport(<FullApplication />)'), 'owner app is excluded from the public Tawk widget');
assert.ok(homepageSource.includes("name: 'data-nexora-whatsapp-cta'") && homepageSource.includes("compactValue: 'mobile-menu'"), 'homepage configures a tracked WhatsApp action for the compact navigation');
assert.ok(siteHeaderSource.includes('secondaryAction.dataAttribute.compactValue') && siteHeaderSource.includes('{...secondaryActionAttributes}'), 'shared header applies the compact tracking value to its action link');
assert.ok(!homepageSource.includes('footerVisible') && !homepageSource.includes('nexora-whatsapp-fab'), 'homepage no longer mounts a competing floating WhatsApp shortcut');
assert.ok(!homeHtml.includes('nexora-whatsapp-fab'), 'server-rendered homepage excludes the removed floating WhatsApp shortcut');
assert.ok(!homepageCss.includes('nexora-whatsapp-fab'), 'obsolete floating WhatsApp shortcut styles are removed');
assert.ok(supportWidgetCss.includes('env(safe-area-inset-bottom'), 'the unified support disclosure respects mobile safe-area insets');
assert.ok(supportWidgetCss.includes('.nexora-support__trigger:focus-visible'), 'support trigger retains visible keyboard focus styling');
const renderRoutedRoot = (session: string | null) => {
  const previousWindow = (globalThis as any).window;
  try {
    (globalThis as any).window = {
      location: { pathname: '/', search: '', hash: '', hostname: 'www.nexora.app' },
      sessionStorage: { getItem: (key: string) => key === 'studioflow_supabase_session' ? session : null },
      localStorage: { getItem: (_key: string) => null, removeItem: (_key: string) => undefined },
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };
    return renderToStaticMarkup(<AppRouter />);
  } finally {
    if (previousWindow === undefined) delete (globalThis as any).window;
    else (globalThis as any).window = previousWindow;
  }
};
const signedInRootHtml = renderRoutedRoot('persisted-session');
const signedOutRootHtml = renderRoutedRoot(null);
assert.ok(signedInRootHtml.includes('public-home-title'), 'authenticated visitors stay on the public root');
assert.ok(!signedInRootHtml.includes('Owner Workspace'), 'SSR does not read browser-only owner state before hydration');
assert.ok(signedInRootHtml.includes('Sign In'), 'SSR matches the signed-out prerender until the owner CTA updates after hydration');
assert.ok(signedOutRootHtml.includes('public-home-title'), 'signed-out visitors stay on the public root');
assert.ok(signedOutRootHtml.includes('Sign In'), 'the routed homepage offers sign-in when no session exists');
assert.equal((homeHtml.match(/<h1\b/g) || []).length, 1, 'homepage has exactly one H1');
assert.ok(homeHtml.includes('<h1 id="public-home-title"'), 'homepage H1 is the marketing headline');
assert.match(homeHtml, /<nav class="nx-breadcrumbs" aria-label="Breadcrumb">[\s\S]*?aria-current="page"[\s\S]*?<\/nav>/, 'homepage exposes its current breadcrumb as a labeled navigation landmark');
assert.ok(homeHtml.includes('All-in-one salon software for India'), 'homepage renders the approved website-builder and salon-management headline');
assert.ok(authenticatedHomeHtml.includes('Owner Workspace'), 'signed-in owners receive a workspace action');
assert.ok(authenticatedHomeHtml.includes('Open Workspace'), 'signed-in owners can open the full workspace');
assert.ok(!authenticatedHomeHtml.includes('Create My Salon Website'), 'signed-in owners do not see the signup CTA');

/* ------------------------------------------------------------------ *
 * The single-screen contract after the Floto/SAGE remediation.
 *
 * The audited page carried two competing category systems (six shortcut cards
 * in three buckets plus a 16-chip row), spec-sheet template cards, 9–11px
 * labels and 44 text colours. These assertions pin the merged design: one
 * filter system, cards that only carry what the choice needs, a five-radius and
 * twelve-colour scale, and the GEO/AEO sections that answer engines quote.
 * ------------------------------------------------------------------ */

// Issue 20: one primary and one supporting action per auth state, in the hero.
assert.ok(
  /class="nx-home-btn nx-home-btn--primary"[^>]*>\s*Explore 16 Templates/.test(homeHtml),
  'the signed-out hero leads with Explore 16 Templates',
);
assert.ok(
  /class="nx-home-btn nx-home-btn--secondary"[^>]*>\s*Create My Salon Website/.test(homeHtml),
  'Create My Salon Website is the supporting hero action',
);
assert.ok(
  /class="nx-home-btn nx-home-btn--primary"[^>]*>\s*Open Workspace/.test(authenticatedHomeHtml),
  'signed-in owners get the dark primary workspace action',
);
assert.ok(
  /nx-home-btn--secondary[^>]*>\s*Explore 16 Templates/.test(authenticatedHomeHtml),
  'signed-in owners see Explore 16 Templates demoted to the supporting style',
);
assert.equal((homeHtml.match(/nx-home-btn--primary/g) || []).length <= 4, true, 'primary actions stay rare: hero, FAQ and closing band only');
assert.ok(!/class="[^"]*\bbg-primary\b[^"]*"/.test(homeHtml), 'no brand-red primary button appears on the homepage');

// Issue 21: the hero breadcrumb keeps clear space above the display H1.
assert.ok(homeHtml.includes('class="public-hero-copy min-w-0"'));
assert.ok(homeHtml.indexOf('nx-breadcrumbs') < homeHtml.indexOf('id="public-home-title"'));
assert.match(
  homepageCss,
  /\.public-homepage \.public-hero-copy \.nx-breadcrumbs \{[^}]*margin-bottom: 1\.25rem;/,
  'hero breadcrumb gets 20px of separation from the headline',
);

// The duplicate category systems are gone: one labelled, scrollable chip row.
assert.equal((homeHtml.match(/data-category-filter="/g) || []).length, 16, 'All Templates plus the 15 category filters');
assert.equal((homeHtml.match(/data-category-shortcut="/g) || []).length, 0, 'the duplicate category shortcut cards are gone');
assert.ok(!homeHtml.includes('salon-category-group-'), 'no second grouping of the same categories remains');
assert.ok(!homeHtml.includes('Show all 15 categories'), 'the duplicate disclosure is gone with the shortcut grid');
assert.ok(homeHtml.includes('nx-home-filter-row'), 'library filters render as a single scrollable row');
assert.ok(
  homeHtml.includes('role="group" aria-label="Filter templates by category" tabindex="0"'),
  'the filter row is a labelled, keyboard-focusable scroll region',
);
assert.match(
  homepageCss,
  // The action height token is shared by the header, chips and icon buttons.
  /\.public-homepage \.nx-home-filter--pill \{[^}]*min-height: var\(--nx-(?:home-)?action-height\)/,
  'filter chips use the 44px action height',
);
assert.ok(!homepageCss.includes('min-height: 38px'), 'the 38px chip target is gone');
assert.match(
  homepageCss,
  /\.public-homepage \.nx-home-icon-btn \{[^}]*width: var\(--nx-(?:home-)?action-height\);[^}]*height: var\(--nx-(?:home-)?action-height\)/,
  'icon-only controls use the 44px action height',
);

// Issue 27: one source of search guidance — the field itself.
assert.ok(
  /aria-label="Search templates by name, category, salon type, service or keyword"/.test(homeHtml),
  'the input label names the search scope',
);
assert.ok(homeHtml.includes('placeholder="Name, category or keyword"'), 'the placeholder is a short prompt');
assert.ok(!homeHtml.includes('nexora-template-search-hint'), 'search guidance is not duplicated in a second block');
assert.equal((homeHtml.match(/type="search"/g) || []).length, 1, 'exactly one search field remains');
assert.ok(homeHtml.includes('role="status" aria-live="polite"'), 'the live result count announces filtering');

// Issue 19: cards stay short. Metadata lives on the template preview page.
const cardArticles = [...homeHtml.matchAll(/<article[^>]*data-template-id="[^"]+"[\s\S]*?<\/article>/g)].map((match) => match[0]);
assert.equal(cardArticles.length, 16, 'sixteen template cards render');
for (const card of cardArticles) {
  assert.ok(!card.includes('Best for'), 'template cards no longer print "best for" prose');
  assert.ok(!card.includes('From ₹'), 'template cards no longer print a price range');
  assert.ok(!card.includes('All main services:'), 'template cards no longer print the service list');
  assert.ok(!/absolute[^"]*top-3/.test(card), 'no chip is pinned over the card artwork');
  assert.match(card, /Open full preview of NEXORA/, 'each card names the preview it opens');
  assert.match(card, /Customize NEXORA/, 'each card names the template it customises');
  assert.match(card, /width="280" height="176"/, 'card artwork reserves its box, so the grid does not shift');
  assert.match(card, /href="\/template-pages\//, 'each card links its preview page for the full metadata');
  assert.match(card, /loading="lazy"/, 'card artwork below the fold loads lazily');
}
assert.ok(
  cardArticles.every((card) => (card.match(/<p /g) || []).length <= 2),
  'a card carries at most a category line and one description paragraph',
);

// Use only the shared radius scale.
const radiusUtilities = new Set(homeHtml.match(/rounded(?:-[a-z0-9]+)?/g) || []);
const allowedRadii = ['rounded-2xl', 'rounded-3xl', 'rounded-full', 'rounded-md', 'rounded-xl'];
assert.ok([...radiusUtilities].every(radius => allowedRadii.includes(radius)), 'the homepage uses the shared radius utilities');
assert.ok(!/rounded-\[(?:\d+px|\d+rem)\]/.test(homeHtml), 'no one-off raw border radii on the homepage');

// Issue 8/10/11: readable copy is never below 12px.
const arbitrarySizes = [...homeHtml.matchAll(/text-\[(\d+)px\]/g)].map((match) => Number(match[1]));
assert.deepEqual(arbitrarySizes.filter((size) => size < 12), [], 'no arbitrary font size below 12px remains');
assert.ok(!/text-\[1[01]px\]/.test(homeHtml), 'the 10–11px labels are gone');
assert.ok(homeHtml.includes('nx-t-body') && homeHtml.includes('nx-t-small'), 'body and small text use the shared type scale');
assert.ok(!/text-(?:xs|sm)\b[^"]*text-\[#/.test(homeHtml), 'type sizes and colours no longer travel together as one-offs');

// Issue 9/13: long all-caps runs became sentence case.
const ALLOWED_CAPS = new Set(['NEXORA TOP SALON JAIPUR AWARDS']);
const longCaps = new Set<string>();
const collectLongCaps = (nodes: any[]) => {
  for (const node of nodes) {
    if (node.type === 'tag') {
      const className = node.attribs?.class || '';
      if (/(?:^|\s)uppercase(?:\s|$)/.test(className)) {
        const text = (textContent(node) || '').replace(/\s+/g, ' ').trim();
        if (text.length >= 16 && !ALLOWED_CAPS.has(text)) longCaps.add(text);
      }
      collectLongCaps(node.children || []);
    } else if (node.children) {
      collectLongCaps(node.children);
    }
  }
};
collectLongCaps(parseDocument(homeHtml).children);
assert.deepEqual([...longCaps], [], 'no all-caps run of 16+ characters remains (the awards banner is the documented exception)');

// Colour discipline: the page paints text with design tokens, never raw hex.
const rawHexTextColours = new Set(
  [...homeHtml.matchAll(/text-\[#([0-9a-fA-F]{3,8})\]/g)].map((match) => `#${match[1].toLowerCase()}`),
);
assert.deepEqual([...rawHexTextColours], [], 'homepage text colours come from --nx-* tokens, not raw hex values');

// The action system has exactly three variants.
const actionClasses = new Set([...homeHtml.matchAll(/nx-home-btn(--[a-z]+)?/g)].map((match) => match[1] || 'base'));
assert.deepEqual([...actionClasses].sort(), ['--primary', '--quiet', '--secondary', 'base'], 'exactly three action variants are used');

// Issue 15/16: the hero media bar carries only the next step.
assert.ok(
  homeHtml.includes('Preview the real design before you create an account.'),
  'the hero bar carries only the next step',
);
assert.ok(homeHtml.includes('Open the interactive preview of NEXORA'), 'the hero preview action names what it opens');

// GEO/AEO: the sections answer engines quote are present, in reading order.
for (const anchor of ['straight-answers', 'salon-categories', 'how-it-works', 'features', 'home-faq', 'jaipur-awards']) {
  assert.ok(homeHtml.includes(`id="${anchor}"`), `the ${anchor} section renders`);
}
assert.ok(homeHtml.indexOf('id="straight-answers"') < homeHtml.indexOf('id="salon-categories"'));
assert.ok(homeHtml.indexOf('id="salon-categories"') < homeHtml.indexOf('id="how-it-works"'));
assert.ok(homeHtml.indexOf('id="features"') < homeHtml.indexOf('id="salon-categories"'));
assert.match(homeHtml, /Free Forever covers the basic business profile/);
assert.doesNotMatch(homeHtml, /Monthly subscription billing is not available/i);
assert.ok(homeHtml.indexOf('id="features"') < homeHtml.indexOf('id="home-faq"'));
assert.ok(homeHtml.indexOf('id="home-faq"') < homeHtml.indexOf('id="jaipur-awards"'));
assert.ok(homeHtml.indexOf('id="jaipur-awards"') < homeHtml.indexOf('<footer'));
assert.ok(homeHtml.includes('data-answer-snippet'), 'the straight-answer paragraphs are marked for answer engines');
assert.ok((homeHtml.match(/data-answer-snippet/g) || []).length >= 4, 'at least four quotable answers render');
assert.ok(homeHtml.includes('data-faq-item'), 'the visible FAQ uses disclosure items');
assert.ok((homeHtml.match(/data-faq-item/g) || []).length >= 8, 'at least eight FAQ answers render');
assert.ok(homeHtml.includes('data-howto-step'), 'the three-step HowTo is marked up for structured data');

// The awards band links the partner programme and shows the poster.
assert.ok(homeHtml.includes('NEXORA TOP SALON JAIPUR AWARDS'), 'the Jaipur awards band names the awards');
assert.ok(homeHtml.includes('href="/partner-rewards"'), 'the awards band links the partner programme');
assert.ok(homeHtml.includes('top-salon-jaipur-awards.svg'), 'the awards poster is part of the page');

// Feature and category coverage survives the redesign.
for (const meta of NEXORA_TEMPLATE_META) {
  assert.ok(homeHtml.includes(`data-template-id="${meta.templateId}"`), `${meta.templateId} card exists`);
  assert.ok(homeHtml.includes(esc(meta.displayName)), `${meta.templateId} keeps its existing name`);
  assert.ok(homeHtml.includes(esc(meta.categoryName)), `${meta.templateId} keeps its existing category`);
  assert.ok(homeHtml.includes(esc(nexoraPreviewImage(CATEGORY_TEMPLATES[meta.templateId]))), `${meta.templateId} has reliable preview artwork`);
}
for (const text of ['Categories', '16 Templates', 'How It Works', 'FAQ', 'Pricing', 'Sign In', 'Create My Salon Website', 'Explore 16 Templates', 'Choose a template', 'Add your salon details', 'Publish and manage']) {
  assert.ok(homeHtml.includes(text), `homepage includes ${text}`);
}
for (const feature of ['16 salon website templates', 'No-code customisation', 'Services and INR pricing', 'Staff profiles', 'Online appointment booking', 'Customers and recall', 'Billing and inventory', 'WhatsApp updates']) {
  assert.ok(homeHtml.includes(feature), `supported feature: ${feature}`);
}

assert.equal(PUBLIC_SIGNUP_PATH, '/login?auth=signup');
for (const id of Object.keys(CATEGORY_TEMPLATES) as BusinessTypeId[]) {
  const path = templateSignupPath(id);
  assert.ok(path.startsWith('/login?auth=signup&template='));
  assert.ok(path.endsWith('&create=1'));
  assert.ok(path.includes(encodeURIComponent(id)));
}
assert.equal(resolveSiteSlug('/login'), null, '/login is never interpreted as a published salon slug');
assert.equal(resolveSiteSlug('/'), null);

// AuthPage reads the current query for mode and selected-template redirect state.
(globalThis as any).location = { search: '', hash: '', pathname: '/login', href: 'https://owner.test/login', origin: 'https://owner.test' };
const loginHtml = renderToStaticMarkup(<AuthPage />);
assert.equal((loginHtml.match(/<h1\b/g) || []).length, 1, 'login has exactly one H1');
assert.ok(loginHtml.includes('Sign in to NEXORA Salon OS.'), 'exact login H1');
assert.ok(loginHtml.includes('existing salon website, team and business information'));
assert.ok(!loginHtml.includes('Launch Your NEXORA Salon Website in 30 Minutes'), 'marketing headline never appears on login');
(globalThis as any).location = { search: '?passwordUpdated=1', hash: '', pathname: '/', href: 'https://owner.test/?passwordUpdated=1', origin: 'https://owner.test' };
const passwordUpdatedHtml = renderToStaticMarkup(<AuthPage />);
assert.ok(passwordUpdatedHtml.includes('Password updated successfully. Sign in with your new password.'), 'legacy post-recovery redirect keeps its success state');

// Lightweight DOM harness verifies route-owned metadata, SPA transitions,
// deduplication and preview-host-independent canonicals.
class MetaElement {
  attributes = new Map<string, string>();
  id = '';
  type = '';
  textContent = '';
  constructor(public tagName: string) {}
  setAttribute(key: string, value: string) {
    this.attributes.set(key, value);
    if (key === 'id') this.id = value;
  }
  getAttribute(key: string) { return this.attributes.get(key) || null; }
  remove() {
    const idx = headChildren.indexOf(this);
    if (idx >= 0) headChildren.splice(idx, 1);
  }
}
const headChildren: MetaElement[] = [];
const documentHarness = {
  title: '',
  head: {
    appendChild: (element: MetaElement) => { headChildren.push(element); },
    querySelectorAll: (selector: string) => {
      if (selector === 'script[type="application/ld+json"]') {
        return headChildren.filter(
          (element) => element.tagName === 'script' && (element.type === 'application/ld+json' || element.getAttribute('type') === 'application/ld+json'),
        );
      }
      return [];
    },
  },
  createElement: (tag: string) => new MetaElement(tag),
  querySelector: (selector: string) => {
    const meta = selector.match(/^meta\[(name|property)="([^"]+)"\]$/);
    if (meta) return headChildren.find(element => element.tagName === 'meta' && element.getAttribute(meta[1]) === meta[2]) || null;
    if (selector === 'link[rel="canonical"]') return headChildren.find(element => element.tagName === 'link' && element.getAttribute('rel') === 'canonical') || null;
    return null;
  },
  querySelectorAll: (selector: string) => {
    if (selector === 'meta[name]') return headChildren.filter(element => element.tagName === 'meta' && element.getAttribute('name') !== null);
    if (selector === 'link[rel]') return headChildren.filter(element => element.tagName === 'link' && element.getAttribute('rel') !== null);
    return [];
  },
  getElementById: (id: string) => headChildren.find(element => element.id === id) || null,
};
(globalThis as any).document = documentHarness;
const value = (attribute: 'name' | 'property', key: string) => documentHarness.querySelector(`meta[${attribute}="${key}"]`)?.getAttribute('content');
const robotsTags = () => headChildren.filter(element => element.tagName === 'meta' && element.getAttribute('name')?.toLowerCase() === 'robots');
const canonicalTags = () => headChildren.filter(element => element.tagName === 'link' && element.getAttribute('rel')?.toLowerCase() === 'canonical');

applyPublicSeoMetadata(NEXORA_HOME_SEO);
assert.equal(documentHarness.title, NEXORA_HOME_SEO.title);
assert.equal(value('name', 'description'), NEXORA_HOME_SEO.description);
assert.equal(value('name', 'description'), NEXORA_HOME_SEO.description);
assert.equal(value('property', 'og:title'), NEXORA_HOME_SEO.ogTitle);
assert.equal(value('property', 'og:description'), NEXORA_HOME_SEO.ogDescription);
assert.equal(value('name', 'twitter:title'), NEXORA_HOME_SEO.twitterTitle);
assert.equal(value('name', 'twitter:description'), NEXORA_HOME_SEO.twitterDescription);
assert.equal(value('name', 'twitter:card'), 'summary_large_image');
assert.equal(value('property', 'og:image'), NEXORA_HOME_OG_IMAGE);
assert.equal(value('name', 'twitter:image'), NEXORA_HOME_OG_IMAGE);
assert.equal(documentHarness.querySelector('link[rel="canonical"]')?.getAttribute('href'), `${NEXORA_PUBLIC_ORIGIN}/`);

applyPublicSeoMetadata(NEXORA_LOGIN_SEO);
assert.equal(documentHarness.title, 'NEXORA Salon OS — Sign in');
assert.equal(value('name', 'robots'), 'noindex,follow');
assert.equal(value('name', 'description'), 'Sign in to NEXORA to keep your website, team and business data with your account across devices.');
assert.equal(value('property', 'og:title'), NEXORA_LOGIN_SEO.ogTitle);
assert.equal(value('property', 'og:description'), NEXORA_LOGIN_SEO.ogDescription);
assert.equal(value('name', 'twitter:title'), NEXORA_LOGIN_SEO.twitterTitle);
assert.equal(value('name', 'twitter:description'), NEXORA_LOGIN_SEO.twitterDescription);
assert.equal(documentHarness.querySelector('link[rel="canonical"]')?.getAttribute('href'), `${NEXORA_PUBLIC_ORIGIN}/login`);

// Simulate stale duplicate robots, canonical and un-ID'd prerendered JSON-LD tags before navigating into an app view.
const extraRobots = documentHarness.createElement('meta');
extraRobots.setAttribute('name', 'ROBOTS');
extraRobots.setAttribute('content', 'index,follow');
documentHarness.head.appendChild(extraRobots);
const extraCanonical = documentHarness.createElement('link');
extraCanonical.setAttribute('rel', 'canonical');
extraCanonical.setAttribute('href', `${NEXORA_PUBLIC_ORIGIN}/stale`);
documentHarness.head.appendChild(extraCanonical);
const staticJsonLd = documentHarness.createElement('script');
staticJsonLd.type = 'application/ld+json';
staticJsonLd.textContent = '{"@context":"https://schema.org"}';
documentHarness.head.appendChild(staticJsonLd);

applyNoIndexMetadata('Owner Workspace — NEXORA Salon OS');
assert.equal(documentHarness.title, 'Owner Workspace — NEXORA Salon OS');
assert.equal(robotsTags().length, 1, 'applyNoIndexMetadata collapses duplicate robots tags into one');
assert.equal(robotsTags()[0].getAttribute('content'), NOINDEX_ROBOTS, 'private/app routes mark robots as noindex, nofollow');
assert.equal(canonicalTags().length, 0, 'noindex app routes strip all public canonical links');
assert.equal(documentHarness.getElementById('studioflow-seo-jsonld'), null, 'noindex app routes strip storefront JSON-LD');
assert.equal(documentHarness.head.querySelectorAll('script[type="application/ld+json"]').length, 0, 'noindex app routes strip un-IDd prerendered head JSON-LD');

// Private path prefixes (/owner, /admin, /staff, /api) enforce noindex on client too.
assert.equal(hasNoIndexPathPrefix('/owner'), true);
assert.equal(hasNoIndexPathPrefix('/ADMIN/demo-leads/'), true);
assert.equal(hasNoIndexPathPrefix('/partner-rewards'), false);
for (const privatePath of ['/owner', '/admin']) {
  (globalThis as any).window = {
    location: { origin: NEXORA_PUBLIC_ORIGIN, pathname: privatePath, search: '', href: `${NEXORA_PUBLIC_ORIGIN}${privatePath}` },
  };
  applySeoMetadata({ businessName: 'Leaked', businessType: 'unisex_salon', seo: {} } as SalonProfile);
  assert.equal(robotsTags().length, 1);
  assert.equal(robotsTags()[0].getAttribute('content'), NOINDEX_ROBOTS, `${privatePath} enforces client noindex, nofollow`);
  assert.equal(canonicalTags().length, 0, `${privatePath} strips canonical link`);
}

// SPA transition: NoIndex app view -> published ?site=glow storefront restores robots, canonical & JSON-LD.
(globalThis as any).window = {
  location: { origin: NEXORA_PUBLIC_ORIGIN, pathname: '/', search: '?site=glow', href: `${NEXORA_PUBLIC_ORIGIN}/?site=glow` },
};
const sampleSalonProfile = {
  businessName: 'Glow Studio',
  businessType: 'unisex_salon',
  city: 'Jaipur',
  subdomain: 'glow',
  tagline: 'Modern hair and skin studio in Jaipur',
  phone: '+91 98765 43210',
  address: 'MI Road, Jaipur',
  seo: {},
} as SalonProfile;
applySeoMetadata(sampleSalonProfile);
assert.equal(robotsTags().length, 1, 'published storefront keeps exactly one robots meta tag');
assert.equal(robotsTags()[0].getAttribute('content'), 'index,follow', 'navigating from app view to ?site= storefront restores index,follow');
assert.equal(canonicalTags().length, 1, 'published storefront restores a single canonical link');
assert.equal(canonicalTags()[0].getAttribute('href'), `${NEXORA_PUBLIC_ORIGIN}/?site=glow`, 'published ?site= storefront canonicalises to its own ?site= URL');
assert.ok(documentHarness.getElementById('studioflow-seo-jsonld')?.textContent.includes('Glow Studio'), 'published storefront restores #studioflow-seo-jsonld');

// Combined ?site=<slug> + any app/session query key must enforce noindex on the client too.
for (const key of [...NOINDEX_QUERY_KEYS, 'APP']) {
  (globalThis as any).window = {
    location: { origin: NEXORA_PUBLIC_ORIGIN, pathname: '/', search: `?site=glow&${key}=1`, href: `${NEXORA_PUBLIC_ORIGIN}/?site=glow&${key}=1` },
  };
  applySeoMetadata(sampleSalonProfile);
  assert.equal(robotsTags().length, 1, `?site=glow&${key}=1 keeps a single robots tag`);
  assert.equal(robotsTags()[0].getAttribute('content'), NOINDEX_ROBOTS, `?site=glow&${key}=1 forces noindex, nofollow`);
  assert.equal(canonicalTags().length, 0, `?site=glow&${key}=1 clears canonical link`);
  assert.equal(documentHarness.getElementById('studioflow-seo-jsonld'), null, `?site=glow&${key}=1 clears storefront JSON-LD`);
}

// SPA transition: NoIndex app view -> Public homepage restores index,follow, canonical, strips storefront JSON-LD and restores homepage JSON-LD.
applyPublicSeoMetadata(NEXORA_HOME_SEO);
assert.equal(robotsTags().length, 1, 'returning to public homepage keeps exactly one robots tag');
assert.equal(value('name', 'robots'), 'index,follow', 'returning to a public route restores index,follow');
assert.equal(canonicalTags().length, 1, 'returning to public homepage restores a single canonical link');
assert.equal(documentHarness.querySelector('link[rel="canonical"]')?.getAttribute('href'), `${NEXORA_PUBLIC_ORIGIN}/`, 'returning to a public route restores its canonical link');
assert.equal(documentHarness.getElementById('studioflow-seo-jsonld'), null, 'returning to public homepage removes storefront JSON-LD');
assert.equal(documentHarness.head.querySelectorAll('script[type="application/ld+json"]').length, 1, 'returning to public homepage maintains exactly one homepage JSON-LD block');
assert.ok(documentHarness.getElementById('nexora-home-jsonld')?.textContent.includes('SoftwareApplication'), 'homepage JSON-LD schema is restored');

for (const [reqPath, reqSearch, expected] of [
  ['/api', '', 'noindex, nofollow'],
  ['/api/health', '', 'noindex, nofollow'],
  ['/API/health', '', 'noindex, nofollow'],
  ['/admin', '', 'noindex, nofollow'],
  ['/admin/', '', 'noindex, nofollow'],
  ['/ADMIN', '', 'noindex, nofollow'],
  ['/admin/demo-leads', '', 'noindex, nofollow'],
  ['/Admin/Demo-Leads/', '', 'noindex, nofollow'],
  ['/owner', '', 'noindex, nofollow'],
  ['/owner/', '', 'noindex, nofollow'],
  ['//owner//settings/', '', 'noindex, nofollow'],
  ['/staff', '', 'noindex, nofollow'],
  ['/staff/', '', 'noindex, nofollow'],
  ['/staff/login', '', 'noindex, nofollow'],
  ['/Staff/Login/', '', 'noindex, nofollow'],
  ['/staff/accept', '?token=abc', 'noindex, nofollow'],
  ['/', '?app=1', 'noindex, nofollow'],
  ['/', '?APP=1', 'noindex, nofollow'],
  ['/', '?app=1&site=glow', 'noindex, nofollow'],
  ['/', '?site=glow&app=1', 'noindex, nofollow'],
  ['/', '?site=glow&customer=1', 'noindex, nofollow'],
  ['/', '?site=glow&owner=glow', 'noindex, nofollow'],
  ['/', '?Site=glow&Owner=glow', 'noindex, nofollow'],
  ['/', '?site=glow&panel=demo', 'noindex, nofollow'],
  ['/', '?site=glow&create=1', 'noindex, nofollow'],
  ['/', '?site=glow&module=4', 'noindex, nofollow'],
  ['/', '?site=glow&invite=1', 'noindex, nofollow'],
  ['/', '?site=glow&recovery=1', 'noindex, nofollow'],
  ['/login', '?app=1', 'noindex, nofollow'],
  ['/login', '?auth=signup&template=hair_salon&create=1', 'noindex, nofollow'],
  ['/login', '', 'noindex, follow'],
  ['/login/', '', 'noindex, follow'],
  ['/LOGIN/', '', 'noindex, follow'],
  ['/login.html', '', 'noindex, follow'],
  ['/login', '?auth=signup', 'noindex, follow'],
  ['/sign-in', '', 'noindex, follow'],
  ['/sign-in/', '', 'noindex, follow'],
  ['/sign-up', '', 'noindex, follow'],
  ['/sign-up/', '', 'noindex, follow'],
  ['/', '', null],
  ['/pricing', '', null],
  ['/salon-os', '', null],
  ['/privacy', '', null],
  ['/salon-onboarding', '', null],
  ['/salon-growth', '', null],
  ['/growth-partner-rewards', '', null],
  ['/partner-rewards', '', null],
  ['/partner-rewards/', '', null],
  ['/template-pages/hair-salon.html', '', null],
  ['/sitemap.xml', '', null],
  ['/', '?site=glow', null],
] as const) {
  assert.equal(robotsTagForRequest(reqPath, reqSearch), expected, `X-Robots-Tag for ${reqPath}${reqSearch}`);
}

const indexHtml = readFileSync('index.html', 'utf8');
assert.ok(indexHtml.includes(`<title>${esc(NEXORA_HOME_SEO.title)}</title>`));
assert.equal((indexHtml.match(/<title>/g) || []).length, 1, 'homepage document has exactly one title');
assert.ok(indexHtml.includes(NEXORA_HOME_SEO.description));
assert.equal((indexHtml.match(/<meta name="description"/g) || []).length, 1, 'homepage document has exactly one meta description');
assert.ok(indexHtml.includes(NEXORA_HOME_SEO.twitterDescription));
assert.ok(indexHtml.includes(NEXORA_HOME_OG_IMAGE));
assert.ok(indexHtml.includes(`<link rel="canonical" href="${NEXORA_PUBLIC_ORIGIN}/" />`));
assert.ok(indexHtml.includes('type="application/ld+json"'), 'homepage exposes static structured data');
// The homepage graph carries the id the client SEO updater reuses (#nexora-home-jsonld), so
// the match allows attributes on the script tag.
const jsonLdMatch = indexHtml.match(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/);
assert.ok(jsonLdMatch, 'homepage JSON-LD script is present');
const homepageSchema = JSON.parse(jsonLdMatch[1]) as {
  '@graph'?: Array<Record<string, unknown>>;
  '@type'?: string;
  url?: string;
};
// The committed shell carries only the graph's anchor node; the build replaces
// it with the generated graph (see scripts/prerender-public.tsx). Validate the
// generated graph itself, so the shell cannot drift from what is served.
assert.ok(indexHtml.includes(`id="${NEXORA_HOME_JSONLD_ID}"`), 'the homepage shell owns the graph id the client reuses');
const homepageGraph = (nexoraHomeSchema(NEXORA_PUBLIC_ORIGIN) as { '@graph': Array<Record<string, unknown>> })['@graph']
  ?? [homepageSchema];
const homepageApplication = homepageGraph.find((node) => node['@type'] === 'SoftwareApplication');
const homepageBreadcrumb = homepageGraph.find((node) => node['@type'] === 'BreadcrumbList');
assert.equal(homepageApplication?.url, `${NEXORA_PUBLIC_ORIGIN}/`, 'homepage structured data uses the production origin');
assert.equal(homepageApplication?.applicationCategory, 'BusinessApplication');
assert.equal(homepageApplication?.applicationSubCategory, 'Salon Management Software');
assert.ok((homepageApplication?.featureList as string[]).includes('Online appointment booking and customer web app'));
assert.ok(!homepageGraph.some(node => node['@type'] === 'QAPage'), 'the editorial FAQ is not a public question-and-answer forum');

assert.ok(homepageBreadcrumb, 'the homepage retains its existing structured-data publishing and adds the root breadcrumb');
assert.deepEqual(homepageBreadcrumb.itemListElement, [
  { '@type': 'ListItem', position: 1, name: 'Home', item: `${NEXORA_PUBLIC_ORIGIN}/` },
]);
assert.ok(indexHtml.includes('/fonts/hanken-grotesk-latin-wght-normal.woff2'), 'homepage preloads its local font');
assert.ok(!indexHtml.includes('window.fetch'), 'fetch is not monkey-patched');
assert.ok(!indexHtml.includes('fonts.googleapis.com/css'), 'marketing HTML has no render-blocking third-party font stylesheet');
assert.ok(!indexHtml.includes('15 template categories'), 'outdated homepage SEO copy removed');
const loginDocument = readFileSync('login.html', 'utf8');
assert.ok(loginDocument.includes(`<title>${NEXORA_LOGIN_SEO.title}</title>`), 'raw login HTML owns the sign-in title');
assert.ok(loginDocument.includes(NEXORA_LOGIN_SEO.description), 'raw login HTML owns the sign-in description');
assert.ok(loginDocument.includes(`<link rel="canonical" href="${NEXORA_PUBLIC_ORIGIN}/login" />`));
assert.ok(loginDocument.includes('<meta name="robots" content="noindex,follow" />'));
assert.ok(!loginDocument.includes('window.fetch'), 'login does not monkey-patch fetch');
assert.ok(loginDocument.includes(`<meta name="twitter:title" content="${NEXORA_LOGIN_SEO.twitterTitle}" />`));
assert.ok(!loginDocument.includes(NEXORA_HOME_SEO.description), 'login never reuses homepage metadata');
assert.ok(readFileSync('server/sitemap.ts', 'utf8').includes('origin + "/",'), 'public root is included in sitemap');
const robotsTxt = readFileSync('public/robots.txt', 'utf8');
const robotsLines = robotsTxt.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
const defaultAgentIndex = robotsLines.lastIndexOf('User-agent: *');
const defaultAgentRules = robotsLines.slice(defaultAgentIndex + 1);
const defaultDisallowRules = defaultAgentRules.filter((line) => line.startsWith('Disallow:')).map((line) => line.slice('Disallow:'.length).trim());
assert.ok(robotsLines.includes('User-agent: *'), 'robots.txt applies to all crawlers');
assert.ok(robotsLines.includes('Allow: /'), 'robots.txt allows public routes');
assert.deepEqual(defaultDisallowRules, ['/api/'], 'the default crawler group disallows only /api/ so crawlers can fetch noindex HTML/app routes to read X-Robots-Tag/meta noindex and crawl published ?site= storefronts');
assert.ok(robotsLines.includes(`Sitemap: ${NEXORA_PUBLIC_ORIGIN}/sitemap.xml`), 'robots.txt sitemap URL uses the canonical production origin');
assert.ok(!robotsTxt.includes('www.nexorasalon.online'), 'robots.txt avoids redirecting www host in Sitemap');
const generatedSitemap = await generateSitemap({
  SITE_URL: 'https://studioflow-ashen-pi.vercel.app',
  SUPABASE_URL: 'https://supabase.example',
  SUPABASE_ANON_KEY: 'test-key',
}, async () => new Response('[]', { status: 200 }));
assert.ok(generatedSitemap.includes(`<loc>${NEXORA_PUBLIC_ORIGIN}/</loc>`), 'generated sitemap uses the production origin');
assert.ok(!generatedSitemap.includes('vercel.app'), 'generated sitemap ignores preview-host environment overrides');
const fallbackSitemap = await generateSitemap({
  SITE_URL: NEXORA_PUBLIC_ORIGIN,
  SUPABASE_URL: 'https://supabase.example',
  SUPABASE_ANON_KEY: 'test-key',
}, async () => { throw new Error('catalogue offline'); });
assert.ok(fallbackSitemap.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'));
assert.ok(fallbackSitemap.endsWith('</urlset>'), 'catalogue outage still returns valid sitemap XML');
const fallbackLocations = [...fallbackSitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
const expectedPublicLocations = [
  `${NEXORA_PUBLIC_ORIGIN}/`,
  `${NEXORA_PUBLIC_ORIGIN}/salon-os`,
  `${NEXORA_PUBLIC_ORIGIN}/pricing`,
  `${NEXORA_PUBLIC_ORIGIN}/why-nexora`,
  `${NEXORA_PUBLIC_ORIGIN}/privacy`,
  ...NEXORA_ECOSYSTEM_ROUTES.map((path) => `${NEXORA_PUBLIC_ORIGIN}${path}`),
  ...NEXORA_TEMPLATE_META.map((meta) => `${NEXORA_PUBLIC_ORIGIN}${nexoraTemplatePagePath(meta.templateId)}`),
];
assert.deepEqual(fallbackLocations, expectedPublicLocations, 'fallback lists every public marketing/template page exactly once');
assert.equal(new Set(fallbackLocations).size, fallbackLocations.length, 'sitemap contains no duplicate public page URLs');
assert.ok(fallbackLocations.every((location) => new URL(location).protocol === 'https:'), 'every sitemap location is an absolute HTTPS URL');
// Both halves of the sitemap origin contract must hold at once: preview hosts are
// rejected, but a real custom domain is still honoured (verify-gap-completion asserts
// the custom-domain half, so hardcoding the canonical here regresses that suite).
for (const preview of ['https://studioflow-ashen-pi.vercel.app', 'https://x.preview.vercel.app', 'https://3000-sandbox.e2b.app', 'https://site.netlify.app', 'https://site.pages.dev', 'http://localhost:3000']) {
  if (preview.startsWith('http://')) continue; // canonicalOrigin already rejects non-HTTPS
  assert.equal(isEphemeralOrigin(preview), true, `preview host must be rejected: ${preview}`);
  assert.equal(sitemapOrigin({ SITE_URL: preview }), NEXORA_PUBLIC_ORIGIN, `preview host must fall back to the canonical: ${preview}`);
}
assert.equal(sitemapOrigin({ SITE_URL: 'https://www.nexorasalon.online' }), NEXORA_PUBLIC_ORIGIN, 'www redirect alias normalises to non-www canonical');
assert.equal(sitemapOrigin({ VITE_SITE_URL: 'https://www.nexorasalon.online/' }), NEXORA_PUBLIC_ORIGIN, 'Vite www redirect alias normalises to non-www canonical');
const filteredSitemap = sitemapXml('https://www.nexorasalon.online', [
  'glow-studio',
  'studioflow-qa-12345',
  'admin',
  'owner',
  'staff',
  'login',
  'sign-in',
  'sign-up',
  'api',
]);
assert.ok(!filteredSitemap.includes('www.nexorasalon.online'), 'sitemapXml never emits redirecting www URLs');
assert.ok(filteredSitemap.includes(`<loc>${NEXORA_PUBLIC_ORIGIN}/partner-rewards</loc>`), 'sitemap includes /partner-rewards');
assert.ok(filteredSitemap.includes(`<loc>${NEXORA_PUBLIC_ORIGIN}/?site=glow-studio</loc>`), 'sitemap includes published salon ?site= URLs');
for (const excluded of ['studioflow-qa-12345', '?site=admin', '?site=owner', '?site=staff', '?site=login', '?site=sign-in', '?site=sign-up', '?site=api']) {
  assert.ok(!filteredSitemap.includes(excluded), `sitemap excludes QA/reserved slug: ${excluded}`);
}
const filteredLocations = [...filteredSitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
for (const loc of filteredLocations) {
  const parsed = new URL(loc);
  assert.equal(robotsTagForRequest(parsed.pathname, parsed.search), null, `every sitemap URL must stay indexable: ${loc}`);
  assert.ok(!parsed.pathname.startsWith('/api/'), `sitemap must never emit /api/ paths: ${loc}`);
}
assert.equal(isEphemeralOrigin('https://nexorasalon.online'), false);
assert.equal(isEphemeralOrigin('https://clinic.example'), false);
assert.equal(sitemapOrigin({ SITE_URL: 'https://clinic.example' }), 'https://clinic.example', 'a real custom domain stays configurable');
assert.equal(sitemapOrigin({ VITE_SITE_URL: 'https://clinic.example' }), 'https://clinic.example', 'the Vite fallback stays configurable');
assert.equal(sitemapOrigin({ SITE_URL: 'https://x.vercel.app', VITE_SITE_URL: 'https://clinic.example' }), 'https://clinic.example', 'a preview SITE_URL falls through to a real custom domain');
assert.equal(sitemapOrigin({}), NEXORA_PUBLIC_ORIGIN, 'with no configuration the production canonical is used');
assert.throws(() => sitemapOrigin({ SITE_URL: 'https://clinic.example/path' }), 'a malformed origin still fails loudly');
const customDomainSitemap = await generateSitemap({
  SITE_URL: 'https://clinic.example',
  SUPABASE_URL: 'https://supabase.example',
  SUPABASE_ANON_KEY: 'test-key',
}, async () => new Response('[{"slug":"real-clinic"}]', { status: 200 }));
assert.ok(customDomainSitemap.includes('<loc>https://clinic.example/?site=real-clinic</loc>'), 'published salons keep their own domain in the sitemap');
assert.ok(!customDomainSitemap.includes(NEXORA_PUBLIC_ORIGIN), 'a custom-domain sitemap does not mix in the platform canonical');
const llmsTxt = readFileSync('public/llms.txt', 'utf8');
assert.ok(llmsTxt.includes(`${NEXORA_PUBLIC_ORIGIN}/`), 'llms.txt uses the canonical production origin');
assert.ok(!/https?:\/\/[^\s)]+\.vercel\.app/i.test(llmsTxt), 'llms.txt contains zero vercel.app URLs');
assert.ok(!/https?:\/\/[^\s)]*\/(?:login|sign-in|sign-up|admin|owner|staff|api)(?:[/?#)\s]|$)/i.test(llmsTxt), 'llms.txt links no private/auth/admin/staff/api URLs');
assert.ok(!/[?&]app=/i.test(llmsTxt), 'llms.txt contains no ?app= session links');
assert.equal(existsSync('public/sitemap.xml'), false, 'no static public/sitemap.xml overrides the dynamic /api/sitemap rewrite');
assert.ok(![indexHtml, loginDocument, robotsTxt, llmsTxt].some(source => source.includes('studioflow-ashen-pi.vercel.app')), 'static SEO files contain no preview-domain URLs');

console.log('PASS: public homepage hierarchy/content, 16 templates/15 categories, signup template handoff, exact login H1, distinct home/login SEO, social images, canonical URLs and sitemap.');
