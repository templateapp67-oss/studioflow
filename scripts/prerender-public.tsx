import React from 'react';
import { renderToString } from 'react-dom/server';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer } from 'vite';
import { NEXORA_CATEGORIES, NEXORA_TEMPLATE_META, nexoraTemplatePagePath } from '../src/lib/nexoraTemplateCatalogue';
import { NEXORA_HOME_SEO, NEXORA_PUBLIC_ORIGIN } from '../src/lib/publicSeo';
import { NEXORA_WEBSITE_FAQ_SEO, NEXORA_WEBSITE_FAQ_ROUTE } from '../src/lib/nexoraWebsiteFaqs';
import { NEXORA_ABOUT_ARTWORK } from '../src/lib/nexoraAboutArtwork';
import { normalizeSeoDescription, normalizeSeoTitle } from '../src/lib/seoText';
import { NEXORA_PUBLIC_TEMPLATES_BY_ID } from '../src/lib/nexoraPublicTemplates';
import { NEXORA_LANDING_SEO, nexoraSalonLandingSchema } from '../src/lib/nexoraLandingContent';
import { WHY_DESCRIPTION, WHY_PATH, WHY_TITLE, whySchema } from '../src/lib/nexoraWhy';
import { NEXORA_PRICING_SEO, nexoraPricingSchema } from '../src/lib/nexoraPricingSeo';
import {
  NEXORA_ECOSYSTEM_ROUTES,
  NEXORA_ECOSYSTEM_SEO,
  nexoraEcosystemCanonicalUrl,
  nexoraEcosystemSchema,
} from '../src/lib/nexoraEcosystemSeo';
import { NEXORA_HOME_JSONLD_ID, nexoraHomeSchema } from '../src/lib/nexoraHomeSchema';
import { getAppBuildId } from './buildId';
import { nexoraBreadcrumbListSchema, nexoraTemplateBreadcrumbs, type NexoraBreadcrumbItem } from '../src/lib/nexoraBreadcrumbs';

/**
 * Node v20 has no global `WebSocket` (it landed in Node 22). `@supabase/realtime-js`
 * resolves its transport when a Supabase client is constructed and throws
 * "Node.js detected but native WebSocket not found", which killed the prerender
 * as soon as any public component reached the client module graph.
 *
 * These documents are static: nothing connects to Realtime while prerendering.
 * A no-op stand-in keeps module initialisation side-effect free so the
 * prerenderer only depends on the React tree, not on the Node version. The
 * browser bundle is untouched — this file never ships to clients.
 */
if (typeof (globalThis as { WebSocket?: unknown }).WebSocket === 'undefined') {
  class PrerenderWebSocketStub extends EventTarget {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSING = 2;
    static readonly CLOSED = 3;
    readonly CONNECTING = 0;
    readonly OPEN = 1;
    readonly CLOSING = 2;
    readonly CLOSED = 3;
    readyState: number = PrerenderWebSocketStub.CLOSED;
    url: string;
    protocol = '';
    onopen: ((event: Event) => void) | null = null;
    onclose: ((event: Event) => void) | null = null;
    onerror: ((event: Event) => void) | null = null;
    onmessage: ((event: Event) => void) | null = null;
    constructor(url: string) {
      super();
      this.url = String(url);
    }
    send(): void { /* no transport during prerender */ }
    close(): void { this.readyState = PrerenderWebSocketStub.CLOSED; }
  }
  (globalThis as { WebSocket?: unknown }).WebSocket = PrerenderWebSocketStub;
}

const dist = join(process.cwd(), 'dist');
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]!));
const safeJson = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c');
const NO_SCRIPT_HEADER_FALLBACK = `<noscript><style>
@media (max-width: 1399px) {
  .nexora-site-header:not(.has-measured-layout) .nexora-site-header__inner {
    align-items: stretch !important;
    flex-direction: column !important;
    flex-wrap: wrap !important;
    gap: var(--nx-space-2) !important;
  }
  .nexora-site-header:not(.has-measured-layout) .nexora-site-header__brand {
    align-self: flex-start !important;
  }
  .nexora-site-header:not(.has-measured-layout) .nexora-site-header__toggle {
    display: none !important;
  }
  .nexora-site-header:not(.has-measured-layout) .nexora-site-header__menu {
    position: static !important;
    top: auto;
    right: auto;
    left: auto;
    z-index: auto;
    display: flex !important;
    align-items: stretch;
    flex-direction: column;
    gap: var(--nx-space-2);
    width: 100%;
    max-height: none;
    overflow: visible;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
  }
  .nexora-site-header:not(.has-measured-layout) .nexora-site-header__nav,
  .nexora-site-header:not(.has-measured-layout) .nexora-site-header__actions {
    width: 100%;
  }
  .nexora-site-header:not(.has-measured-layout) .nexora-site-header__nav-list,
  .nexora-site-header:not(.has-measured-layout) .nexora-site-header__actions {
    flex-wrap: wrap;
  }
}
</style></noscript>`;
const renderBreadcrumbHtml = (items: readonly NexoraBreadcrumbItem[]) => {
  const listItems = items.map((item, index) => {
    const current = index === items.length - 1;
    const immediateParent = items.length > 3 && index === items.length - 2;
    const collapsedMiddle = items.length > 3 && index > 0 && index < items.length - 2;
    const hiddenAncestors = immediateParent ? items.slice(1, -2) : [];
    if (!current && !item.href) throw new Error(`Breadcrumb ancestor "${item.label}" must have a destination.`);
    const disclosure = immediateParent
      ? `<details class="nx-breadcrumbs__collapsed"><summary aria-label="Show ${hiddenAncestors.length} hidden breadcrumb ${hiddenAncestors.length === 1 ? 'page' : 'pages'}"><span class="nx-breadcrumbs__separator" aria-hidden="true">›</span><span class="nx-breadcrumbs__ellipsis" aria-hidden="true">…</span></summary><ol class="nx-breadcrumbs__collapsed-list">${hiddenAncestors.map((hidden) => `<li><a href="${escapeHtml(hidden.href!)}">${escapeHtml(hidden.label)}</a></li>`).join('')}</ol></details>`
      : '';
    return `<li class="nx-breadcrumbs__item${collapsedMiddle ? ' nx-breadcrumbs__item--middle' : ''}">${disclosure}${index > 0 ? '<span class="nx-breadcrumbs__separator" aria-hidden="true">›</span>' : ''}${current ? `<span class="nx-breadcrumbs__label" aria-current="page">${escapeHtml(item.label)}</span>` : `<a class="nx-breadcrumbs__label" href="${escapeHtml(item.href!)}">${escapeHtml(item.label)}</a>`}</li>`;
  }).join('');
  return `<nav class="nx-breadcrumbs" aria-label="Breadcrumb"><ol class="nx-breadcrumbs__list">${listItems}</ol></nav>`;
};

const indexPath = join(dist, 'index.html');
const indexHtml = await readFile(indexPath, 'utf8');
if (!indexHtml.includes(`<title>${escapeHtml(NEXORA_HOME_SEO.title)}</title>`) ||
    !indexHtml.includes(`<meta name="description" content="${escapeHtml(NEXORA_HOME_SEO.description)}"`)) {
  throw new Error('Homepage document metadata must match the shared NEXORA_HOME_SEO constants.');
}
const vite = await createServer({
  server: { middlewareMode: true, watch: null },
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
});
let renderedHomepage: string;
let renderedLanding: string;
let renderedPricing: string;
let renderedWhy: string;
let renderedPrivacy: string;
let renderedFaq: string;
const renderedEcosystem: Record<string, string> = {};
try {
  // The browser hydrates AppRouter, which appends the shared support disclosure
  // to every public marketing page. Emit that exact component in each prerendered
  // document as well, otherwise React sees a server/client tree mismatch.
  const supportWidget = await vite.ssrLoadModule('/src/components/NexoraTawkWidget.tsx');
  const privacyControls = await vite.ssrLoadModule('/src/components/NexoraPrivacyControls.tsx');
  const withPublicSupport = (content: React.ReactNode) => React.createElement(
    React.Fragment,
    null,
    content,
    React.createElement(privacyControls.NexoraPrivacyControls),
    React.createElement(supportWidget.NexoraTawkWidget),
  );
  const homepage = await vite.ssrLoadModule('/src/components/PublicHomepage.tsx');
  renderedHomepage = renderToString(withPublicSupport(React.createElement(homepage.PublicHomepage)));
  const landing = await vite.ssrLoadModule('/src/components/nexora-landing/NexoraSalonLandingPage.tsx');
  renderedLanding = renderToString(withPublicSupport(React.createElement(landing.NexoraSalonLandingPage)));
  const pricing = await vite.ssrLoadModule('/src/components/nexora-landing/NexoraPricingLandingPage.tsx');
  renderedPricing = renderToString(withPublicSupport(React.createElement(pricing.NexoraPricingLandingPage)));
  const why = await vite.ssrLoadModule('/src/components/nexora-landing/NexoraWhyPage.tsx');
  renderedWhy = renderToString(withPublicSupport(React.createElement(why.NexoraWhyPage)));
  const privacy = await vite.ssrLoadModule('/src/components/nexora-landing/NexoraPrivacyNoticePage.tsx');
  renderedPrivacy = renderToString(withPublicSupport(React.createElement(privacy.NexoraPrivacyNoticePage)));
  const faq = await vite.ssrLoadModule('/src/components/nexora-landing/NexoraWebsiteFaqPage.tsx');
  renderedFaq = renderToString(withPublicSupport(React.createElement(faq.NexoraWebsiteFaqPage)));
  const ecosystem = await vite.ssrLoadModule('/src/components/nexora-landing/NexoraEcosystemPage.tsx');
  const partnerRewards = await vite.ssrLoadModule('/src/components/nexora-landing/NexoraPartnerRewardsPage.tsx');
  for (const path of NEXORA_ECOSYSTEM_ROUTES) {
    renderedEcosystem[path] = path === '/partner-rewards'
      ? renderToString(withPublicSupport(React.createElement(partnerRewards.NexoraPartnerRewardsPage)))
      : renderToString(withPublicSupport(React.createElement(ecosystem.NexoraEcosystemPage, { path })));
  }
} finally {
  await vite.close();
}
const rootMarker = '<div id="root"></div>';
if (!indexHtml.includes(rootMarker)) throw new Error('Expected an empty #root in Vite index.html before prerendering.');

// The homepage graph is generated from the same module the client head writer
// uses (Organization, WebSite, WebPage+speakable, SoftwareApplication,
// HowTo and FAQPage). Replacing the shell's placeholder
// keeps the served document and the runtime head identical by construction.
const homepageJsonLd = `<script id="${NEXORA_HOME_JSONLD_ID}" type="application/ld+json">${safeJson(nexoraHomeSchema(NEXORA_PUBLIC_ORIGIN))}</script>`;
const placeholderMarker = `id="${NEXORA_HOME_JSONLD_ID}"`;
const placeholderIdAt = indexHtml.indexOf(placeholderMarker);
if (placeholderIdAt === -1) throw new Error('Expected the #nexora-home-jsonld placeholder in index.html.');
const placeholderStart = indexHtml.lastIndexOf('<', placeholderIdAt);
const placeholderEnd = indexHtml.indexOf('</script>', placeholderIdAt);
if (placeholderStart === -1 || placeholderEnd === -1) throw new Error('The #nexora-home-jsonld placeholder is malformed.');
const indexHtmlWithSchema =
  indexHtml.slice(0, placeholderStart) + homepageJsonLd + indexHtml.slice(placeholderEnd + '</script>'.length);
if (!indexHtmlWithSchema.includes(homepageJsonLd)) throw new Error('Expected the homepage JSON-LD placeholder to be replaced.');
const indexHtmlWithNoScriptFallback = indexHtmlWithSchema.replace("</head>", `${NO_SCRIPT_HEADER_FALLBACK}\n</head>`);
await writeFile(indexPath, indexHtmlWithNoScriptFallback.replace(rootMarker, `<div id="root">${renderedHomepage}</div>`));

// The SalonOS landing page is prerendered into its own document so crawlers
// receive the full page content instead of an empty client-only shell.
// Vite emits the entry plus its static imports as separate module scripts, and the
// first one is not guaranteed to be the app entry. Keep all of them, exactly as the
// prerendered homepage does, or marketing routes never hydrate.
const moduleScript = (indexHtml.match(/<script type="module"[^>]*><\/script>/g) ?? []).join('\n');
const voiceScripts = (indexHtml.match(/<script\b[^>]*src="\/(?:dograh-widget-loader|nexora-voice-ui)\.js(?:\?[^"]*)?"[^>]*><\/script>/g) ?? []).join('\n');
if (!voiceScripts.includes('/dograh-widget-loader.js') || !voiceScripts.includes('/nexora-voice-ui.js')) throw new Error('Expected both same-origin public voice scripts in the built shell.');
// The HTML entry has multiple stylesheet links. In particular, the shared
// app chunk owns privacy controls. Dropping all but the first can leave the
// fresh consent panel unstyled while the separately linked support widget
// covers it, especially on preview origins and small screens.
const stylesheet = (indexHtml.match(/<link rel="stylesheet"[^>]*>/g) ?? []).join('\n');
if (!moduleScript || !stylesheet) throw new Error('Expected the built entry script and stylesheet in dist/index.html.');

// The customer app has its own Vite HTML entry; never overwrite its built module graph.

/**
 * Extra stylesheets a prerendered page needs before JavaScript runs.
 *
 * Marketing routes are code-split, so their component CSS is emitted into its
 * own chunk instead of the entry stylesheet. A prerendered document that linked
 * only the entry stylesheet therefore painted unstyled (white text on a white
 * page) until the route chunk arrived. The Vite manifest maps a component's
 * source file to its chunk, so each document links exactly the CSS it renders —
 * the entry stylesheet plus that route's chunk CSS, and nothing else.
 */
const manifestFile = join(dist, '.vite', 'manifest.json');
type ManifestChunk = { file: string; css?: string[]; imports?: string[] };
const manifest: Record<string, ManifestChunk> = JSON.parse(await readFile(manifestFile, 'utf8'));
const routeModule = (sourceFile: string): string => {
  const key = Object.keys(manifest).find((entry) => entry === sourceFile || entry.endsWith(`/${sourceFile}`));
  if (!key || !manifest[key].file.endsWith('.js')) throw new Error(`Missing built browser module for ${sourceFile}`);
  return '/' + manifest[key].file;
};
const routeStylesheets = (sourceFile: string): string => {
  const key = Object.keys(manifest).find((entry) => entry === sourceFile || entry.endsWith(`/${sourceFile}`));
  if (!key) throw new Error(`The Vite manifest has no chunk for ${sourceFile}; run \`vite build\` before prerendering.`);
  const css = new Set<string>();
  const visited = new Set<string>();
  const walk = (manifestKey: string) => {
    if (visited.has(manifestKey)) return;
    visited.add(manifestKey);
    const chunk = manifest[manifestKey];
    if (!chunk) throw new Error(`The Vite manifest references a missing chunk: ${manifestKey}`);
    for (const file of chunk.css ?? []) css.add(file);
    for (const imported of chunk.imports ?? []) walk(imported);
  };
  walk(key);
  return [...css]
    .filter((file) => !indexHtml.includes(`/assets/${file}`))
    .map((file) => `<link rel="stylesheet" href="/${file}" />`)
    .join('\n');
};
const LANDING_CSS = routeStylesheets('src/components/nexora-landing/NexoraSalonLandingPage.tsx');
const PRICING_CSS = routeStylesheets('src/components/nexora-landing/NexoraPricingLandingPage.tsx');
const PRIVACY_CSS = routeStylesheets('src/components/nexora-landing/NexoraPrivacyNoticePage.tsx');
const FAQ_CSS = routeStylesheets('src/components/nexora-landing/NexoraWebsiteFaqPage.tsx');
const ECOSYSTEM_CSS = routeStylesheets('src/components/nexora-landing/NexoraEcosystemPage.tsx');
/**
 * Partner Rewards renders the shared ecosystem hero as well as its own stylesheet,
 * so it links the union of both route chunks (a link appears once).
 */
const uniqueLinks = (...blocks: string[]): string => {
  const hrefs = new Set(blocks.flatMap((block) => block.split('\n')).filter(Boolean));
  return [...hrefs].join('\n');
};
const PARTNER_REWARDS_CSS = uniqueLinks(
  routeStylesheets('src/components/nexora-landing/NexoraPartnerRewardsPage.tsx'),
  ECOSYSTEM_CSS,
);

// Pricing is a critical above-the-fold document. Let the browser discover both
// its entry stylesheet and route-specific stylesheet before it starts fetching
// the module graph; the matching stylesheet links below reuse these preloads.
const PRICING_STYLE_PRELOADS = uniqueLinks(stylesheet, PRICING_CSS)
  .replace(/<link rel="stylesheet"/g, '<link rel="preload" as="style"');
const landingCanonical = `${NEXORA_PUBLIC_ORIGIN}${NEXORA_LANDING_SEO.canonicalPath}`;
const landingHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(NEXORA_LANDING_SEO.title)}</title>
<meta name="description" content="${escapeHtml(NEXORA_LANDING_SEO.description)}" />
<meta name="robots" content="index,follow" />
<link rel="canonical" href="${escapeHtml(landingCanonical)}" />
<link rel="icon" type="image/svg+xml" href="/favicon.svg?v=2" />
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png?v=2" />
<link rel="shortcut icon" href="/favicon.ico?v=2" />
<link rel="apple-touch-icon" href="/customer-icon-192.png" />
<meta name="theme-color" content="${escapeHtml(NEXORA_LANDING_SEO.themeColor)}" />
<link rel="preload" href="/fonts/poppins/poppins-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin />
<link rel="preload" href="/fonts/poppins/poppins-latin-600-normal.woff2" as="font" type="font/woff2" crossorigin />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="NEXORA SALONOS" />
<meta property="og:title" content="${escapeHtml(NEXORA_LANDING_SEO.title)}" />
<meta property="og:description" content="${escapeHtml(NEXORA_LANDING_SEO.description)}" />
<meta property="og:url" content="${escapeHtml(landingCanonical)}" />
<meta property="og:image" content="${escapeHtml(`${NEXORA_PUBLIC_ORIGIN}${NEXORA_LANDING_SEO.ogImagePath}`)}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="NEXORA SALONOS salon management software" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${escapeHtml(NEXORA_LANDING_SEO.title)}" />
<meta name="twitter:description" content="${escapeHtml(NEXORA_LANDING_SEO.description)}" />
<meta name="twitter:image" content="${escapeHtml(`${NEXORA_PUBLIC_ORIGIN}${NEXORA_LANDING_SEO.ogImagePath}`)}" />
<script type="application/ld+json">${safeJson(nexoraSalonLandingSchema(NEXORA_PUBLIC_ORIGIN))}</script>
${moduleScript}
${stylesheet}
${LANDING_CSS}
${NO_SCRIPT_HEADER_FALLBACK}
<meta name="nexora-route-module" content="${escapeHtml(routeModule('src/components/nexora-landing/NexoraSalonLandingPage.tsx'))}" />
</head>
<body>
<div id="root">${renderedLanding}</div>
${voiceScripts}
</body>
</html>`;
await mkdir(join(dist, 'salon-os'), { recursive: true });
await writeFile(join(dist, 'salon-os', 'index.html'), landingHtml);

// The complete NEXORA SALONOS landing page is published at /pricing. It is
// prerendered into its own document so crawlers receive the full page
// content (hero, plans, comparison matrix, FAQs) instead of a client shell.
const pricingCanonical = `${NEXORA_PUBLIC_ORIGIN}/pricing`;
const pricingHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(NEXORA_PRICING_SEO.title)}</title>
<meta name="description" content="${escapeHtml(NEXORA_PRICING_SEO.description)}" />
<meta name="robots" content="index,follow" />
<link rel="canonical" href="${escapeHtml(pricingCanonical)}" />
<link rel="icon" type="image/svg+xml" href="/favicon.svg?v=2" />
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png?v=2" />
<link rel="shortcut icon" href="/favicon.ico?v=2" />
<link rel="apple-touch-icon" href="/customer-icon-192.png" />
<meta name="theme-color" content="${NEXORA_PRICING_SEO.themeColor}" />
<link rel="preload" href="/fonts/poppins/poppins-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin />
<link rel="preload" href="/fonts/poppins/poppins-latin-600-normal.woff2" as="font" type="font/woff2" crossorigin />
<link rel="preload" href="/fonts/poppins/poppins-latin-800-normal.woff2" as="font" type="font/woff2" crossorigin />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="NEXORA SALONOS" />
<meta property="og:title" content="${escapeHtml(NEXORA_PRICING_SEO.title)}" />
<meta property="og:description" content="${escapeHtml(NEXORA_PRICING_SEO.description)}" />
<meta property="og:url" content="${escapeHtml(pricingCanonical)}" />
<meta property="og:image" content="${escapeHtml(`${NEXORA_PUBLIC_ORIGIN}${NEXORA_PRICING_SEO.ogImagePath}`)}" />
<meta property="og:image:width" content="${NEXORA_PRICING_SEO.ogImageWidth}" />
<meta property="og:image:height" content="${NEXORA_PRICING_SEO.ogImageHeight}" />
<meta property="og:image:alt" content="${escapeHtml(NEXORA_PRICING_SEO.ogImageAlt)}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${escapeHtml(NEXORA_PRICING_SEO.title)}" />
<meta name="twitter:description" content="${escapeHtml(NEXORA_PRICING_SEO.description)}" />
<meta name="twitter:image" content="${escapeHtml(`${NEXORA_PUBLIC_ORIGIN}${NEXORA_PRICING_SEO.ogImagePath}`)}" />
<meta name="twitter:image:alt" content="${escapeHtml(NEXORA_PRICING_SEO.ogImageAlt)}" />
<script type="application/ld+json">${safeJson(nexoraPricingSchema(NEXORA_PUBLIC_ORIGIN))}</script>
${PRICING_STYLE_PRELOADS}
${stylesheet}
${PRICING_CSS}
${moduleScript}
${NO_SCRIPT_HEADER_FALLBACK}
<meta name="nexora-route-module" content="${escapeHtml(routeModule('src/components/nexora-landing/NexoraPricingLandingPage.tsx'))}" />
</head>
<body>
<div id="root">${renderedPricing}</div>
${voiceScripts}
</body>
</html>`;
await mkdir(join(dist, 'pricing'), { recursive: true });
await writeFile(join(dist, 'pricing', 'index.html'), pricingHtml);

const whyCanonical = `${NEXORA_PUBLIC_ORIGIN}${WHY_PATH}`;
const whyHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(WHY_TITLE)}</title>
<meta name="description" content="${escapeHtml(WHY_DESCRIPTION)}" />
<meta name="robots" content="index,follow" />
<link rel="canonical" href="${escapeHtml(whyCanonical)}" />
<link rel="icon" type="image/svg+xml" href="/favicon.svg?v=2" />
<meta name="theme-color" content="#B90058" />
<meta property="og:type" content="website" />
<meta property="og:title" content="${escapeHtml(WHY_TITLE)}" />
<meta property="og:description" content="${escapeHtml(WHY_DESCRIPTION)}" />
<meta property="og:url" content="${escapeHtml(whyCanonical)}" />
<meta property="og:image" content="${NEXORA_PUBLIC_ORIGIN}/nexora-homepage-og.jpg" />
<meta name="twitter:card" content="summary_large_image" />
<script type="application/ld+json">${safeJson(whySchema(whyCanonical))}</script>
${moduleScript}
${stylesheet}
${routeStylesheets('src/components/nexora-landing/NexoraWhyPage.tsx')}
${NO_SCRIPT_HEADER_FALLBACK}
<meta name="nexora-route-module" content="${escapeHtml(routeModule('src/components/nexora-landing/NexoraWhyPage.tsx'))}" />
</head>
<body>
<div id="root">${renderedWhy}</div>
</body>
</html>`;
await mkdir(join(dist, WHY_PATH.slice(1)), { recursive: true });
await writeFile(join(dist, WHY_PATH.slice(1), 'index.html'), whyHtml);

// The public privacy notice is prerendered as well, so the demo form can
// link to a real policy document instead of a dead anchor.
const privacyCanonical = `${NEXORA_PUBLIC_ORIGIN}/privacy`;
const privacyTitle = normalizeSeoTitle('Privacy notice | NEXORA SalonOS');
const privacyDescription = normalizeSeoDescription(
  'How NEXORA SalonOS collects, stores and deletes demo request details and Partner Rewards competition entries.',
);
const privacyHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(privacyTitle)}</title>
<meta name="description" content="${escapeHtml(privacyDescription)}" />
<meta name="robots" content="index,follow" />
<link rel="canonical" href="${escapeHtml(privacyCanonical)}" />
<link rel="icon" type="image/svg+xml" href="/favicon.svg?v=2" />
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png?v=2" />
<link rel="shortcut icon" href="/favicon.ico?v=2" />
<link rel="apple-touch-icon" href="/customer-icon-192.png" />
<meta name="theme-color" content="#CC1C1C" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="NEXORA SALONOS" />
<meta property="og:title" content="${escapeHtml(privacyTitle)}" />
<meta property="og:description" content="${escapeHtml(privacyDescription)}" />
<meta property="og:url" content="${escapeHtml(privacyCanonical)}" />
<meta property="og:image" content="${escapeHtml(`${NEXORA_PUBLIC_ORIGIN}/nexora-homepage-og.jpg`)}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="NEXORA SALONOS salon management software" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${escapeHtml(privacyTitle)}" />
<meta name="twitter:description" content="${escapeHtml(privacyDescription)}" />
<meta name="twitter:image" content="${escapeHtml(`${NEXORA_PUBLIC_ORIGIN}/nexora-homepage-og.jpg`)}" />
<meta name="twitter:image:alt" content="NEXORA SALONOS salon management software" />
${moduleScript}
${stylesheet}
${PRIVACY_CSS}
${NO_SCRIPT_HEADER_FALLBACK}
<meta name="nexora-route-module" content="${escapeHtml(routeModule('src/components/nexora-landing/NexoraPrivacyNoticePage.tsx'))}" />
</head>
<body>
<div id="root">${renderedPrivacy}</div>
${voiceScripts}
</body>
</html>`;
await mkdir(join(dist, 'privacy'), { recursive: true });
await writeFile(join(dist, 'privacy', 'index.html'), privacyHtml);

// The consolidated FAQ page is a separately prerendered public document.
const faqCanonical = NEXORA_PUBLIC_ORIGIN + NEXORA_WEBSITE_FAQ_ROUTE;
const faqTitle = NEXORA_WEBSITE_FAQ_SEO.title;
const faqDescription = NEXORA_WEBSITE_FAQ_SEO.description;
const faqHtml = [
  '<!doctype html>',
  '<html lang="en">',
  '<head>',
  '<meta charset="UTF-8" />',
  '<meta name="viewport" content="width=device-width, initial-scale=1" />',
  '<title>' + escapeHtml(faqTitle) + '</title>',
  '<meta name="description" content="' + escapeHtml(faqDescription) + '" />',
  '<meta name="robots" content="index,follow" />',
  '<link rel="canonical" href="' + escapeHtml(faqCanonical) + '" />',
  '<link rel="icon" type="image/svg+xml" href="/favicon.svg?v=2" />',
  '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png?v=2" />',
  '<link rel="shortcut icon" href="/favicon.ico?v=2" />',
  '<link rel="apple-touch-icon" href="/customer-icon-192.png" />',
  '<meta name="theme-color" content="' + escapeHtml(NEXORA_WEBSITE_FAQ_SEO.themeColor) + '" />',
  '<meta property="og:type" content="website" />',
  '<meta property="og:site_name" content="NEXORA SALONOS" />',
  '<meta property="og:title" content="' + escapeHtml(faqTitle) + '" />',
  '<meta property="og:description" content="' + escapeHtml(faqDescription) + '" />',
  '<meta property="og:url" content="' + escapeHtml(faqCanonical) + '" />',
  '<meta property="og:image" content="' + escapeHtml(NEXORA_PUBLIC_ORIGIN + "/nexora-homepage-og.jpg") + '" />',
  '<meta name="twitter:card" content="summary_large_image" />',
  '<meta name="twitter:title" content="' + escapeHtml(faqTitle) + '" />',
  '<meta name="twitter:description" content="' + escapeHtml(faqDescription) + '" />',
  '<meta name="twitter:image" content="' + escapeHtml(NEXORA_PUBLIC_ORIGIN + "/nexora-homepage-og.jpg") + '" />',
  moduleScript,
  stylesheet,
  FAQ_CSS,
  NO_SCRIPT_HEADER_FALLBACK,
  '<meta name="nexora-route-module" content="' + escapeHtml(routeModule("src/components/nexora-landing/NexoraWebsiteFaqPage.tsx")) + '" />',
  '</head>',
  '<body>',
  '<div id="root">' + renderedFaq + '</div>',
  voiceScripts,
  '</body>',
  '</html>',
].filter(Boolean).join('\n');
await mkdir(join(dist, 'faq'), { recursive: true });
await writeFile(join(dist, 'faq', 'index.html'), faqHtml);

// The three NEXORA marketing routes (/salon-onboarding, /salon-growth and
// /growth-partner-rewards) share one component but must not share a document:
// served from the SPA shell they would all carry the homepage's title,
// description and canonical, so the two growth routes would compete with the
// homepage instead of being indexable pages of their own. Each route is
// prerendered with the head metadata owned by `nexoraEcosystemSeo.ts`.
for (const path of NEXORA_ECOSYSTEM_ROUTES) {
  const seo = NEXORA_ECOSYSTEM_SEO[path];
  const rendered = renderedEcosystem[path];
  if (!rendered?.includes(seo.contentMarker)) {
    throw new Error(`Prerender produced the wrong document for ${path}`);
  }
  const canonical = nexoraEcosystemCanonicalUrl(path);
  const ogImage = `${NEXORA_PUBLIC_ORIGIN}${seo.ogImagePath}`;
  const heroPreload = path === '/about'
    ? `<link rel="preload" as="image" href="${NEXORA_ABOUT_ARTWORK.mobile}" type="image/avif" media="${escapeHtml(NEXORA_ABOUT_ARTWORK.mobileMedia)}" fetchpriority="high" />
<link rel="preload" as="image" href="${NEXORA_ABOUT_ARTWORK.desktop}" type="image/webp" media="${escapeHtml(NEXORA_ABOUT_ARTWORK.desktopMedia)}" fetchpriority="high" />`
    : '';
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
${heroPreload}
<title>${escapeHtml(seo.title)}</title>
<meta name="description" content="${escapeHtml(seo.description)}" />
<meta name="robots" content="index,follow" />
<link rel="canonical" href="${escapeHtml(canonical)}" />
<link rel="icon" type="image/svg+xml" href="/favicon.svg?v=2" />
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png?v=2" />
<link rel="shortcut icon" href="/favicon.ico?v=2" />
<link rel="apple-touch-icon" href="/customer-icon-192.png" />
<meta name="theme-color" content="${escapeHtml(seo.themeColor)}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="NEXORA SALONOS" />
<meta property="og:title" content="${escapeHtml(seo.title)}" />
<meta property="og:description" content="${escapeHtml(seo.description)}" />
<meta property="og:url" content="${escapeHtml(canonical)}" />
<meta property="og:image" content="${escapeHtml(ogImage)}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="${escapeHtml(seo.ogImageAlt)}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${escapeHtml(seo.title)}" />
<meta name="twitter:description" content="${escapeHtml(seo.description)}" />
<meta name="twitter:image" content="${escapeHtml(ogImage)}" />
<meta name="twitter:image:alt" content="${escapeHtml(seo.ogImageAlt)}" />
<script type="application/ld+json">${safeJson(nexoraEcosystemSchema(path))}</script>
${moduleScript}
${stylesheet}
${path === '/partner-rewards' ? PARTNER_REWARDS_CSS : ECOSYSTEM_CSS}
${NO_SCRIPT_HEADER_FALLBACK}
<meta name="nexora-route-module" content="${escapeHtml(routeModule(path === '/partner-rewards' ? 'src/components/nexora-landing/NexoraPartnerRewardsPage.tsx' : 'src/components/nexora-landing/NexoraEcosystemPage.tsx'))}" />
</head>
<body>
<div id="root">${rendered}</div>
${voiceScripts}
</body>
</html>`;
  const directory = join(dist, path.slice(1));
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'index.html'), html);
}

const pagesDirectory = join(dist, 'template-pages');
await mkdir(pagesDirectory, { recursive: true });
for (const meta of NEXORA_TEMPLATE_META) {
  const template = NEXORA_PUBLIC_TEMPLATES_BY_ID[meta.templateId];
  if (!template) throw new Error(`Missing public card metadata for ${meta.templateId}`);
  const image = template.coverImageUrl;
  const imageType = image.toLowerCase().endsWith('.webp') ? 'image/webp' : image.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
  const templatePath = nexoraTemplatePagePath(meta.templateId);
  const canonical = `${NEXORA_PUBLIC_ORIGIN}${templatePath}`;
  const title = normalizeSeoTitle(`${meta.displayName} Website Template | NEXORA`);
  const description = normalizeSeoDescription(`${meta.shortDescription} Explore the ${meta.categoryName.toLowerCase()} design and start with this editable NEXORA website template.`);
  const category = NEXORA_CATEGORIES.find((entry) => entry.categoryId === meta.categoryId);
  const signupUrl = `/login?auth=signup&template=${encodeURIComponent(meta.templateId)}&create=1`;
  const breadcrumbs = nexoraTemplateBreadcrumbs(meta.categoryName, meta.displayName);
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: meta.displayName,
    author: { '@id': `${NEXORA_PUBLIC_ORIGIN}/about#editorial-team` },
    publisher: { '@id': `${NEXORA_PUBLIC_ORIGIN}/#organization` },
    description,
    url: canonical,
    isPartOf: { '@type': 'WebSite', name: 'NEXORA Salon OS', url: `${NEXORA_PUBLIC_ORIGIN}/` },
    about: { '@type': 'SoftwareApplication', name: 'NEXORA Salon OS', applicationCategory: 'BusinessApplication', operatingSystem: 'Web' },
    primaryImageOfPage: { '@type': 'ImageObject', contentUrl: `${NEXORA_PUBLIC_ORIGIN}${image}` },
    breadcrumb: nexoraBreadcrumbListSchema(NEXORA_PUBLIC_ORIGIN, templatePath, breadcrumbs),
  };
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#2A1E4A">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta name="robots" content="index,follow">
<link rel="canonical" href="${escapeHtml(canonical)}">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="stylesheet" href="/template-pages.css">
<link rel="preload" href="${escapeHtml(image)}" as="image" type="${imageType}" fetchpriority="high">
<meta property="og:type" content="website">
<meta property="og:site_name" content="NEXORA Salon OS">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${escapeHtml(canonical)}">
<meta property="og:image" content="${escapeHtml(`${NEXORA_PUBLIC_ORIGIN}${image}`)}">
<meta property="og:image:alt" content="${escapeHtml(`${meta.shortName} salon website template preview`)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(title)}">
<meta name="twitter:description" content="${escapeHtml(description)}">
<meta name="twitter:image" content="${escapeHtml(`${NEXORA_PUBLIC_ORIGIN}${image}`)}">
<script type="application/ld+json">${safeJson(schema)}</script>
</head>
<body>
<a class="skip-link" href="#main-content">Skip to main content</a>
<header class="template-page-header"><a class="template-page-brand" href="/" aria-label="NEXORA Salon OS home">NEXORA <span>Salon OS</span></a><nav aria-label="Main navigation"><a href="/">All templates</a><a href="/login">Sign in</a></nav></header>
<main id="main-content" class="template-page" data-template-id="${escapeHtml(meta.templateId)}">
<section class="template-hero" aria-labelledby="template-title">
<div class="template-copy">${renderBreadcrumbHtml(breadcrumbs)}<p class="template-eyebrow" style="color:${escapeHtml(category?.color || '#6d4b7e')}">${escapeHtml(meta.categoryName)} · Template ${escapeHtml(meta.templateNumber)}</p><h1 id="template-title">${escapeHtml(meta.displayName)}</h1><p class="template-lede">${escapeHtml(meta.shortDescription)}</p><p>${escapeHtml(meta.bestFor)} Preview the design, then customise the content, imagery and services for your own business before publishing.</p><div class="template-actions"><a class="template-button" href="${escapeHtml(signupUrl)}">Start with this template</a><a class="template-button secondary" href="/">Browse all 16 templates</a></div></div>
<div class="template-preview"><img src="${escapeHtml(image)}" alt="${escapeHtml(`${meta.shortName} salon website template preview`)}" fetchpriority="high" decoding="async"></div>
</section>
<section class="template-details" aria-labelledby="sample-services"><h2 id="sample-services">Example services in this ${escapeHtml(meta.categoryName.toLowerCase())} design</h2><p>These are sample service categories to help you explore the layout. Add your own menu, timings and prices in the owner workspace.</p><ul class="template-services">${meta.services.map((service) => `<li>${escapeHtml(service)}</li>`).join('')}</ul><p class="template-note">NEXORA is a salon website and business-management platform. Every template can be customised before you publish.</p></section>
<section class="template-metadata" aria-labelledby="template-metadata-title"><h2 id="template-metadata-title">Template details</h2><p>The template cards on the NEXORA homepage stay short on purpose; the full description of this design lives here.</p><dl class="template-facts"><div><dt>Salon category</dt><dd>${escapeHtml(meta.categoryName)}</dd></div><div><dt>Layout style</dt><dd>${escapeHtml(meta.badge)}</dd></div><div><dt>Best for</dt><dd>${escapeHtml(meta.bestFor)}</dd></div><div><dt>Example services</dt><dd>${meta.services.length} sample services — replace them with your own menu, durations and INR prices</dd></div><div><dt>What you can change</dt><dd>Branding, colours, images, services, prices, staff, gallery, reviews, contact details and opening hours</dd></div><div><dt>Where you edit it</dt><dd>Your NEXORA owner workspace, after signing in with this template selected — no code required</dd></div></dl></section>
</main>
<footer class="template-page-footer"><p><strong>NEXORA Salon OS</strong> · Salon websites and business tools</p><p><a href="/">Explore all templates</a> · <a href="/login?auth=signup">Create an account</a></p></footer>
</body>
</html>`;
  const slug = meta.templateId.replace(/_/g, '-');
  await writeFile(join(pagesDirectory, `${slug}.html`), html);
}

const buildId = getAppBuildId();
await writeFile(join(dist, 'app-version.json'), `${JSON.stringify({ version: buildId })}\n`);
console.log(`Prerendered the public homepage, the SalonOS landing page, the pricing landing page, the privacy notice, ${NEXORA_ECOSYSTEM_ROUTES.length} NEXORA marketing route documents (${NEXORA_ECOSYSTEM_ROUTES.join(', ')}), ${NEXORA_TEMPLATE_META.length} template landing pages, and build ${buildId}.`);
