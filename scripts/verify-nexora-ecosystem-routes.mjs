import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { build } from 'esbuild';

/**
 * NEXORA marketing route wiring (release gate).
 *
 * `/salon-onboarding`, `/salon-growth` and `/growth-partner-rewards` are three
 * different pages rendered by one shared component. Before this suite existed
 * they were routed in `AppRouter.tsx` but had no document of their own, so every
 * URL answered with the homepage shell: one title, one description and one
 * canonical shared by three pages, none of them in the sitemap.
 *
 * The suite asserts the emitted artefacts — not the source — so it fails if the
 * prerenderer, the Cloudflare/Express document handlers or the sitemap ever stop agreeing:
 *   1. each route ships its own document with a unique head;
 *   2. the document contains that route's copy and no sibling's copy;
 *   3. the structured data describes the same URL as the canonical;
 *   4. the Cloudflare Worker/Express server routes each path to its prerendered document;
 *   5. the sitemap lists each route exactly once, next to the old ones.
 */

/** Bundles a TypeScript module to a self-contained ESM data URL. */
async function loadModule(options) {
  const result = await build({
    bundle: true,
    platform: 'node',
    format: 'esm',
    packages: 'external',
    write: false,
    logLevel: 'silent',
    ...options,
  });
  const source = result.outputFiles[0].text;
  return import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
}

const seo = await loadModule({
  stdin: {
    contents: [
      "export * from './src/lib/nexoraEcosystemSeo.ts';",
      "export { NEXORA_PUBLIC_ORIGIN, NEXORA_HOME_SEO } from './src/lib/publicSeo.ts';",
      "export { NEXORA_BREADCRUMB_TRAILS } from './src/lib/nexoraBreadcrumbs.ts';",
    ].join('\n'),
    resolveDir: process.cwd(),
    loader: 'ts',
  },
});
const { sitemapXml } = await loadModule({ entryPoints: ['server/sitemap.ts'] });
const faqContract = await loadModule({
  stdin: {
    contents: "export * from './src/lib/nexoraWebsiteFaqs.ts';",
    resolveDir: process.cwd(),
    loader: 'ts',
  },
});
const comparisonContract = await loadModule({
  stdin: {
    contents: "export { NEXORA_STAFF_SEAT_LIMITS } from './src/lib/nexoraComparisonMatrix.ts';",
    resolveDir: process.cwd(),
    loader: 'ts',
  },
});
const templateCatalogueContract = await loadModule({
  stdin: {
    contents: "export { NEXORA_CATEGORIES, NEXORA_TEMPLATE_META } from './src/lib/nexoraTemplateCatalogue.ts';",
    resolveDir: process.cwd(),
    loader: 'ts',
  },
});
const appOfferContract = await loadModule({
  stdin: {
    contents: "export { NEXORA_ANDROID_APP_OFFERS } from './src/lib/nexoraAppOffers.ts';",
    resolveDir: process.cwd(),
    loader: 'ts',
  },
});
const growthPartnerContract = await loadModule({
  stdin: {
    contents: "export { GROWTH_PARTNER_QUALIFICATION_RULES, GROWTH_PARTNER_SHARE_RATES } from './src/lib/nexoraGrowthPartnerFaqs.ts';",
    resolveDir: process.cwd(),
    loader: 'ts',
  },
});

const {
  NEXORA_ECOSYSTEM_ROUTES,
  NEXORA_ECOSYSTEM_SEO,
  NEXORA_PUBLIC_ORIGIN,
  NEXORA_HOME_SEO,
  NEXORA_BREADCRUMB_TRAILS,
} = seo;
const { NEXORA_WEBSITE_FAQ_ROUTE, NEXORA_WEBSITE_FAQ_COUNT, NEXORA_WEBSITE_FAQ_CATEGORIES, NEXORA_WEBSITE_FAQ_ENTRIES, NEXORA_WEBSITE_FAQ_SEO } = faqContract;
const { NEXORA_STAFF_SEAT_LIMITS } = comparisonContract;
const { NEXORA_CATEGORIES, NEXORA_TEMPLATE_META } = templateCatalogueContract;
const { NEXORA_ANDROID_APP_OFFERS } = appOfferContract;
const { GROWTH_PARTNER_QUALIFICATION_RULES, GROWTH_PARTNER_SHARE_RATES } = growthPartnerContract;

assert.deepEqual(
  [...NEXORA_ECOSYSTEM_ROUTES],
  ['/about', '/salon-onboarding', '/salon-growth', '/growth-partner-rewards', '/partner-rewards', '/b2b-beauty-marketplace', '/salon-job-portal', '/growth-partner-network', '/reviews'],
  'All routed NEXORA marketing pages are covered by the metadata source',
);
assert.equal(new URL(NEXORA_HOME_SEO.canonicalUrl).origin, NEXORA_PUBLIC_ORIGIN);

/* The head is HTML-escaped when written, so compare decoded values. */
const decode = (value) =>
  value?.replace(/&(amp|lt|gt|quot|#39);/g, (_, entity) => ({
    amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'",
  })[entity]);

const attribute = (html, name) =>
  decode(html.match(new RegExp(`<meta name="${name}" content="([^"]*)"`))?.[1]);
const property = (html, name) =>
  decode(html.match(new RegExp(`<meta property="${name}" content="([^"]*)"`))?.[1]);
const escapeRenderedText = (value) => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#x27;');
const titleOf = (html) => decode(html.match(/<title>([^<]*)<\/title>/)?.[1]);
const canonicalOf = (html) => decode(html.match(/<link rel="canonical" href="([^"]*)"/)?.[1]);
const jsonLdOf = (html) =>
  Array.from(html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)).map((match) => match[1]);

const seenTitles = new Map();
const seenDescriptions = new Map();
const seenCanonicals = new Map();

for (const path of NEXORA_ECOSYSTEM_ROUTES) {
  const meta = NEXORA_ECOSYSTEM_SEO[path];
  const file = `dist${path}/index.html`;

  assert.ok(existsSync(file), `${path} must ship its own prerendered document at ${file}`);
  const html = readFileSync(file, 'utf8');

  /* 1. The head is owned by this route, not by the homepage shell. */
  assert.equal(titleOf(html), meta.title, `${path} serves its own <title>`);
  assert.equal(attribute(html, 'description'), meta.description, `${path} serves its own description`);
  assert.equal(attribute(html, 'robots'), 'index,follow', `${path} is indexable`);
  assert.equal(canonicalOf(html), `${NEXORA_PUBLIC_ORIGIN}${path}`, `${path} canonicalises to itself`);
  assert.equal(property(html, 'og:url'), `${NEXORA_PUBLIC_ORIGIN}${path}`, `${path} shares its own URL`);
  assert.equal(property(html, 'og:title'), meta.title, `${path} shares its own title`);
  assert.equal(property(html, 'og:description'), meta.description, `${path} shares its own description`);
  assert.equal(property(html, 'og:image'), `${NEXORA_PUBLIC_ORIGIN}${meta.ogImagePath}`, `${path} shares the approved card`);
  assert.equal(attribute(html, 'twitter:card'), 'summary_large_image', `${path} declares a Twitter card`);
  assert.equal(attribute(html, 'twitter:title'), meta.title, `${path} declares its own Twitter title`);
  assert.equal(attribute(html, 'theme-color'), meta.themeColor, `${path} mirrors the page brand colour`);
  assert.notEqual(titleOf(html), NEXORA_HOME_SEO.title, `${path} must not inherit the homepage title`);
  assert.notEqual(canonicalOf(html), NEXORA_HOME_SEO.canonicalUrl, `${path} must not canonicalise to the homepage`);

  /* 2. Keyboard users can bypass the shared header and land at route content. */
  const skipLink = html.match(/<a class="(?:ngr-skip|nexora-site-skip)" href="([^"]+)">([^<]+)<\/a>/);
  assert.ok(skipLink, `${path} provides a visible-on-focus skip link`);
  const skipTarget = decode(skipLink[1]);
  assert.ok(skipTarget.startsWith('#') && html.includes(`id="${skipTarget.slice(1)}"`), `${path} skip link resolves to an existing content target`);

  /* 3. The document really is this route's page, and only this route's page. */
  assert.ok(html.includes(meta.contentMarker), `${path} document contains its own hero copy`);
  for (const sibling of NEXORA_ECOSYSTEM_ROUTES.filter((entry) => entry !== path)) {
    assert.ok(
      !html.includes(NEXORA_ECOSYSTEM_SEO[sibling].contentMarker),
      `${path} document must not contain the ${sibling} copy`,
    );
  }

  /* 3. Structured data describes the same page the canonical points at. */
  const blocks = jsonLdOf(html);
  assert.equal(blocks.length, 1, `${path} ships exactly one JSON-LD block`);
  const schema = JSON.parse(blocks[0]);
  const graph = schema['@graph'] ?? [schema];
  const page = graph.find((node) => node['@type'] === 'WebPage');
  const breadcrumb = graph.find((node) => node['@type'] === 'BreadcrumbList');
  assert.ok(page, `${path} declares a WebPage node`);
  assert.equal(page.url, `${NEXORA_PUBLIC_ORIGIN}${path}`, `${path} WebPage url matches the canonical`);
  assert.equal(page.name, meta.title, `${path} WebPage name matches the title`);
  assert.ok(breadcrumb, `${path} declares a breadcrumb`);
  const expectedTrail = NEXORA_BREADCRUMB_TRAILS[path];
  assert.deepEqual(
    breadcrumb.itemListElement.map(({ position, name, item }) => ({ position, name, item })),
    expectedTrail.map((crumb, index) => ({
      position: index + 1,
      name: crumb.label,
      item: crumb.href ? new URL(crumb.href, `${NEXORA_PUBLIC_ORIGIN}/`).toString() : `${NEXORA_PUBLIC_ORIGIN}${path}`,
    })),
    `${path} structured breadcrumb follows the authored route hierarchy`,
  );
  assert.equal(expectedTrail.at(-1)?.label, meta.label, `${path} breadcrumb label matches the shared route label`);

  const breadcrumbMarkup = html.match(/<nav class="nx-breadcrumbs" aria-label="Breadcrumb">([\s\S]*?)<\/nav>/)?.[0];
  assert.ok(breadcrumbMarkup, `${path} renders the accessible breadcrumb navigation`);
  const breadcrumbItems = Array.from(breadcrumbMarkup.matchAll(/<li class="nx-breadcrumbs__item[^\"]*">([\s\S]*?)<\/li>/g));
  assert.equal(breadcrumbItems.length, expectedTrail.length, `${path} renders every authored breadcrumb item`);
  assert.equal((breadcrumbMarkup.match(/<a\b/g) ?? []).length, expectedTrail.length - 1, `${path} links every ancestor and no current page`);
  assert.match(breadcrumbItems.at(-1)?.[1] ?? '', /aria-current="page"/, `${path} marks its current breadcrumb`);
  assert.doesNotMatch(breadcrumbItems.at(-1)?.[1] ?? '', /<a\b/, `${path} keeps the current breadcrumb as plain text`);
  assert.match(breadcrumbMarkup, /aria-hidden="true">›<\/span>/, `${path} hides separators from assistive technology`);

  /* The prerendered shell must still boot the app so the page hydrates. */
  assert.match(html, /<script type="module"[^>]*src="\/assets\/[^"]+\.js"/, `${path} loads the built entry script`);
  assert.match(html, /<link rel="stylesheet"[^>]*href="\/assets\/[^"]+\.css"/, `${path} loads the built stylesheet`);

  // Keep a built-CSS regression guard for Rewards. The page once shipped as
  // visible HTML without its background and layout styles. It now takes them
  // from the stylesheet its component imports (growth-rewards/growthRewards.css),
  // so the guard looks for that stylesheet's hero and page background colours.
  // verify-growth-partner-rewards.mjs checks every class of the page.
  if (path === '/partner-rewards') {
    const stylesheetPaths = Array.from(
      html.matchAll(/<link rel="stylesheet"[^>]*href="([^"]+\.css)"/g),
      (match) => `dist/${match[1].replace(/^\//, '')}`,
    );
    assert.ok(stylesheetPaths.length > 0, 'Partner Rewards emits at least one stylesheet');
    const stylesheet = stylesheetPaths.map((assetPath) => {
      assert.ok(existsSync(assetPath), `Built stylesheet exists: ${assetPath}`);
      return readFileSync(assetPath, 'utf8');
    }).join('\n');
    assert.ok(stylesheet.includes('.npa-page'), 'Partner Rewards page styles are present in the built CSS');
    assert.ok(stylesheet.includes('.npa-hero'), 'Partner Rewards hero styles are present in the built CSS');
    assert.ok(stylesheet.includes('.npa-my-progress'), 'Partner Rewards live progress styles are present in the built CSS');
  }
  if (path === '/growth-partner-rewards') {
    const stylesheetPaths = Array.from(
      html.matchAll(/<link rel="stylesheet"[^>]*href="([^"]+\.css)"/g),
      (match) => `dist/${match[1].replace(/^\//, '')}`,
    );
    assert.ok(stylesheetPaths.length > 0, 'Growth Partner Rewards emits at least one stylesheet');
    const stylesheet = stylesheetPaths.map((assetPath) => {
      assert.ok(existsSync(assetPath), `Built stylesheet exists: ${assetPath}`);
      return readFileSync(assetPath, 'utf8');
    }).join('\n');
    assert.ok(
      stylesheet.includes('#101827') && stylesheet.includes('#f8fafc'),
      'Growth Partner Rewards hero and page background colours are included in the built CSS',
    );
  }
  assert.ok(html.includes(`<div id="root">`), `${path} hydrates into the root element`);

  for (const [map, value, label] of [
    [seenTitles, titleOf(html), 'title'],
    [seenDescriptions, attribute(html, 'description'), 'description'],
    [seenCanonicals, canonicalOf(html), 'canonical'],
  ]) {
    assert.ok(!map.has(value), `${path} shares its ${label} with ${map.get(value)}`);
    map.set(value, path);
  }
}

/* 4. Each public marketing route has an explicit document handler on the current server path. */
const productionServerRoutes = readFileSync('server.ts', 'utf8');
for (const path of [...NEXORA_ECOSYSTEM_ROUTES, NEXORA_WEBSITE_FAQ_ROUTE]) {
  assert.ok(
    productionServerRoutes.includes(path),
    `${path} must have an explicit Cloudflare Worker/Express document handler`,
  );
}

/* 5. The sitemap lists each route once, without dropping the existing ones. */
const sitemap = sitemapXml(NEXORA_PUBLIC_ORIGIN, []);
const locations = Array.from(sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)).map((match) => match[1]);
for (const path of [...NEXORA_ECOSYSTEM_ROUTES, '/', '/salon-os', '/pricing', '/privacy', NEXORA_WEBSITE_FAQ_ROUTE]) {
  const url = `${NEXORA_PUBLIC_ORIGIN}${path}`;
  assert.equal(locations.filter((entry) => entry === url).length, 1, `${path} is listed exactly once`);
}
assert.equal(
  new Set(locations).size,
  locations.length,
  'The sitemap contains no duplicate URL',
);
assert.ok(!sitemap.includes('vercel.app') && !sitemap.includes('localhost'), 'No preview host leaks into the sitemap');

/* The routes stay outside the owner application and its API surface. */
const router = readFileSync('src/AppRouter.tsx', 'utf8');
for (const path of NEXORA_ECOSYSTEM_ROUTES) {
  assert.ok(router.includes(`'${path}'`), `The router serves ${path} as a public route`);
}

/* The client renderer must own the same head as the build, from one source. */
const aboutDocument = readFileSync('dist/about/index.html', 'utf8');
const aboutHero = aboutDocument.match(/<section[^>]*aria-labelledby="nxe-hero-title"[\s\S]*?<\/section>/)?.[0] ?? '';
const aboutHeadings = [...aboutDocument.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)];
assert.equal(aboutHeadings.length, 1, 'About has exactly one H1');
assert.equal(aboutHeadings[0][1], 'About Rogentara Technologies, the company behind NEXORA SalonOS.', 'About H1 identifies the parent company and its product');
assert.ok(aboutHero.includes('href="/salon-os"'), 'About hero links to NEXORA SalonOS');
assert.match(aboutHero, /href="#android-salon-booking-app"/);
assert.match(aboutHero, /src="\/nexora-about\/salon-management-and-booking\.webp"/);
assert.doesNotMatch(aboutHero, /luxury-editorial\/hero-/);
assert.match(aboutHero, /<source [^>]*type="image\/avif"[^>]*srcSet="\/nexora-about\/salon-management-and-booking-mobile\.avif"/);
assert.match(aboutDocument.split('</head>')[0], /<link rel="preload" as="image" href="\/nexora-about\/salon-management-and-booking-mobile\.avif"[^>]*fetchpriority="high"/);
for (const image of ['salon-management-and-booking.webp', 'salon-management-and-booking-mobile.avif', 'salon-management-and-booking-mobile.webp', 'android-salon-booking-app.webp']) {
  assert.ok(aboutDocument.includes(`/nexora-about/${image}`) && existsSync(`dist/nexora-about/${image}`), `About includes the published image ${image}`);
}
for (const content of [
  'Rogentara Technologies Private Limited',
  'Headquartered in India and built for a global market',
  'Who We Serve',
  'Our Product Portfolio',
  'Project preview',
  'Investor App',
  'Customer App',
  'White Label App',
  'Beauty Zone — White Label App',
  'Prompt B — White Label App',
  'Salon Partner App',
  'Growth Partner Programme',
  'Salon Job Portal',
  'Website Creator App',
  'B2B Beauty Marketplace',
  'Real Estate App',
  'NEXORA Food Delivery',
  'Car Mitra App',
  'WeTube — Video Platform',
  'https://www.facebook.com/profile.php?id=61596209387234',
  'https://www.instagram.com/nexorasalonos_71/',
  'https://www.youtube.com/@nexorasalonos',
  'Our Capabilities',
  'Enterprise software',
  'Artificial intelligence',
  'AI agents and automation',
  'Product engineering',
  'Our Approach',
  'Our Mission',
  'Our Vision',
  'Founder’s Message',
  'Technology should make business simpler, not more complicated.',
  'NEXORA SalonOS is a product brand of Rogentara Technologies Private Limited.',
  'Android Salon Booking App',
  '₹25,000',
  '₹20,000',
  'mailto:bestsinger11@gmail.com',
  'https://wa.me/917852877721?text=',
  'Rogentara Editorial Team',
]) assert.ok(aboutDocument.includes(content), `About prerenders ${content}`);
assert.ok(aboutDocument.includes('src="/nexora-about/salon-operations.webp"') && existsSync('dist/nexora-about/salon-operations.webp'), 'About artwork ships with the site');
assert.ok(aboutDocument.includes('Add to Home screen') && aboutDocument.includes('Play Store'), 'About explains the Customer Web App PWA install path without promising a store download');
assert.ok(aboutDocument.includes('NEXORA Ecosystem') && aboutDocument.includes('Growth Partner Network'), 'About links the separate NEXORA ecosystem destinations');
assert.ok(aboutDocument.includes('id="growth-partner-programme"'), 'About includes the dedicated Growth Partner Programme section');

const aboutSource = readFileSync('src/components/nexora-landing/NexoraAboutContent.tsx', 'utf8');
assert.ok(!aboutSource.includes('NEXORA_PUBLIC_TEMPLATES'), 'About does not import or render the template catalogue');
assert.ok(!aboutDocument.includes('free-salon-website-templates'), 'About does not expose a duplicate template-catalogue section');
const aboutTemplateUrls = new Set(Array.from(aboutDocument.matchAll(/href="(\/template-pages\/[^"]+\.html)"/g), (match) => match[1]));
assert.equal(aboutTemplateUrls.size, 0, 'About does not link directly to template demos');
const portfolio = aboutDocument.match(/<section id="product-portfolio"[\s\S]*?<\/section>/)?.[0] ?? '';
assert.equal((portfolio.match(/Project preview/g) ?? []).length, 10, 'About labels the 10 other Rogentara portfolio links as project previews, not as the live NEXORA modules');
assert.ok(!portfolio.includes('Salon Job Portal') && !portfolio.includes('B2B Beauty Marketplace'), 'Operational portals are not labelled as portfolio previews');
for (const id of ['rogentara', 'who-we-serve', 'nexora-ecosystem', 'product-portfolio', 'capabilities', 'approach', 'mission-vision', 'founder-message', 'salonos', 'android-salon-booking-app', 'about-faq']) {
  assert.ok(aboutDocument.includes(`href="#${id}"`) && aboutDocument.includes(`id="${id}"`), `About section navigation resolves to ${id}`);
}


const ecosystemPageSource = readFileSync('src/components/nexora-landing/NexoraEcosystemPage.tsx', 'utf8');
const phase2HomepageSource = readFileSync('src/components/PublicHomepage.tsx', 'utf8');
const phase2TemplatesSource = readFileSync('src/components/nexora-landing/NexoraEcosystemPage.tsx', 'utf8');
const phase2WebsiteFaqsSource = readFileSync('src/lib/nexoraWebsiteFaqs.ts', 'utf8');
const phase2AboutFaqsSource = readFileSync('src/lib/nexoraAboutFaqs.ts', 'utf8');
const websiteOfferSource = readFileSync('src/components/nexora/NexoraWebsiteOfferInfo.tsx', 'utf8');
const customerAppSource = readFileSync('src/components/nexora-landing/sections/CustomerAppExperienceSection.tsx', 'utf8');
const customerAppHelperSource = readFileSync('src/lib/customerApp.ts', 'utf8');
const appOfferSource = readFileSync('src/lib/nexoraAppOffers.ts', 'utf8');
const gpnRulesSource = readFileSync('src/lib/nexoraGrowthPartnerFaqs.ts', 'utf8');
const ecosystemSeoSource = readFileSync('src/lib/nexoraEcosystemSeo.ts', 'utf8');
const aboutModules = aboutDocument.match(/<section id="nexora-ecosystem"[\s\S]*?<\/section>/)?.[0] ?? '';
assert.equal(NEXORA_CATEGORIES.length, 15, 'Template catalogue has exactly 15 categories');
assert.equal(NEXORA_TEMPLATE_META.length, 16, 'Template metadata has exactly 16 website designs');
assert.equal(NEXORA_TEMPLATE_META.filter((item) => item.categoryId === 'beauty-parlour').length, 2, 'Beauty Parlour has two template variations');
for (const category of NEXORA_CATEGORIES) {
  assert.ok(phase2TemplatesSource.includes('NEXORA_CATEGORIES.map') && phase2TemplatesSource.includes('category.categoryName'), 'Templates page renders category ' + category.categoryName + ' from the canonical catalogue');
  assert.ok(phase2TemplatesSource.includes('category.categoryDescription'), 'Templates page uses catalogue category descriptions');
}
assert.ok(phase2TemplatesSource.includes('meta?.bestFor') && phase2TemplatesSource.includes('meta?.shortDescription'), 'Every template card can explain its intended salon type and design');
assert.ok(websiteOfferSource.includes('separate from the Free Forever SalonOS software plan'), 'Free salon website offer is clearly separate from Free Forever');
assert.ok(websiteOfferSource.includes('Custom Domain Connection from Grow') && websiteOfferSource.includes('not a source-code download'), 'Free website publishing, domain and source-code boundaries are explained');
assert.ok(aboutModules.includes('NEXORA SalonOS') && aboutModules.includes('NEXORA Customer Web App') && aboutModules.includes('Growth Partner Network'), 'About exposes separate live ecosystem modules');
assert.ok(aboutModules.includes('B2B Beauty Marketplace') && aboutModules.includes('Salon Job Portal') && decode(aboutModules).includes('Salon Website & 16 Templates'), 'About ecosystem links all Section 07–11 module experiences');
assert.equal(NEXORA_ANDROID_APP_OFFERS.length, 2, 'Ready-made Android app and Android Studio source code remain separate offers');
assert.equal(NEXORA_ANDROID_APP_OFFERS[0].pricePaise, 2_500_000, 'Ready-made Android app enquiry price remains ₹25,000');
assert.equal(NEXORA_ANDROID_APP_OFFERS[1].pricePaise, 2_000_000, 'Android Studio source-code enquiry price remains ₹20,000');
assert.ok(appOfferSource.includes('not SalonOS subscription fees') && appOfferSource.includes('source-code licence'), 'Android offers disclose separate product pricing and written scope');
assert.ok(phase2WebsiteFaqsSource.includes('they are not automatically included in the listed enquiry price'), 'Android FAQ does not promise unspecified branding or customisation in the enquiry price');
assert.ok(aboutSource.includes('CUSTOMER_APP_AVAILABILITY') && aboutSource.includes('Android Studio source-code project'), 'About separates Customer Web App, branded Android app and source code');
assert.ok(customerAppSource.includes('CUSTOMER_APP_AVAILABILITY') && customerAppSource.includes('different from a salon-specific branded Android app'), 'SalonOS Customer App section explains the shared PWA separately');
assert.ok(customerAppHelperSource.includes('/customer-app') && customerAppHelperSource.includes('Add to Home screen') && customerAppHelperSource.includes('Play Store'), 'Customer Web App availability uses the existing PWA route and install instructions');
assert.ok(phase2HomepageSource.includes("title: 'Customer Web App'") && phase2HomepageSource.includes("href: '/customer-app'"), 'Homepage Customer Web App card opens its dedicated route');
assert.ok(phase2HomepageSource.includes("{ label: 'B2B Beauty Marketplace', href: '/b2b-beauty-marketplace' }") && phase2HomepageSource.includes("{ label: 'Salon Job Portal', href: '/salon-job-portal' }") && phase2HomepageSource.includes("{ label: 'Growth Partner Network', href: '/growth-partner-network' }"), 'Homepage navigation exposes the three ecosystem modules');
assert.ok(ecosystemPageSource.includes('Buyer journey') && ecosystemPageSource.includes('Supplier journey'), 'B2B page separates buyer and supplier workflows');
assert.ok(ecosystemPageSource.includes('Supplier verification') && ecosystemPageSource.includes('not promised'), 'B2B page avoids unsupported supplier and fulfilment promises');
assert.ok(ecosystemPageSource.includes('does not apply to B2B product orders'), 'B2B product orders are separate from Marketplace Partner booking commission');
assert.ok(ecosystemPageSource.includes('For salon employers') && ecosystemPageSource.includes('For beauty professionals'), 'Job Portal page separates employer and job-seeker journeys');
assert.ok(ecosystemPageSource.includes('does not guarantee an interview, selection, hire or job placement'), 'Job Portal makes no hiring or placement guarantee');
assert.ok(ecosystemPageSource.includes('portal\'s own privacy notice') && ecosystemPageSource.includes('external portal data flow'), 'Job Portal directs applicants to portal-specific privacy terms');
assert.deepEqual(GROWTH_PARTNER_QUALIFICATION_RULES, { minDailySettledQrRupees: 1000, minDailyClearedNexoraCommissionRupees: 100, consecutiveQualifyingDays: 15, activationBonusPercent: 10, illustrativeExampleNexoraCommissionBps: 1000, claimReviewWindowStartDay: 16, claimReviewWindowEndDay: 30, describedPayoutCycleDays: 7, cashGrowthShareEnabledOnWebsite: false }, 'Growth Partner published qualifying rules are centralised in one source');
assert.deepEqual(GROWTH_PARTNER_SHARE_RATES, [['Months 1–6','10%'],['Months 7–12','5%'],['After month 12','2%']], 'Growth Partner recurring share schedule matches the published programme material');
assert.ok(ecosystemPageSource.includes('GROWTH_PARTNER_QUALIFICATION_RULES') && ecosystemPageSource.includes('GROWTH_PARTNER_SHARE_RATES'), 'Growth Partner page derives thresholds and share schedule from shared constants');
assert.ok(ecosystemPageSource.includes('claim-review window on days') && ecosystemPageSource.includes('not a guaranteed payout date'), 'Growth Partner distinguishes claim review from a guaranteed payout');
assert.ok(ecosystemPageSource.includes('Who can apply?') && ecosystemPageSource.includes('portal is a live destination for partner registration') && ecosystemPageSource.includes('Registration alone is not approval or an earning event') && ecosystemPageSource.includes('Portal access does not itself approve an account or create an earning entitlement'), 'Growth Partner explains live registration portal, current eligibility and no automatic approval or earnings');
assert.ok(phase2WebsiteFaqsSource.includes('The Growth Partner portal is open for registration') && phase2WebsiteFaqsSource.includes('registration does not establish an entitlement to rewards'), 'Owner-confirmed registration is separate from approved reward eligibility');
assert.ok(ecosystemPageSource.includes('not the salon\'s total sales') && ecosystemPageSource.includes('tax/TDS rate') && ecosystemPageSource.includes('Cash Growth Share is not enabled through this website'), 'Growth Partner explains commission base, cash availability and unknown tax treatment');
assert.ok(gpnRulesSource.includes('cash Growth Share is not enabled through this website') || gpnRulesSource.includes('Cash Growth Share is not enabled through this website'), 'Growth Partner FAQ retains the cash-payout availability caveat');
assert.ok(phase2WebsiteFaqsSource.includes('CUSTOMER_APP_AVAILABILITY') && phase2WebsiteFaqsSource.includes('readyAndroidAppPrice') && phase2WebsiteFaqsSource.includes('growthShareSchedule'), 'FAQ source reuses the Customer App, app pricing and Growth Partner rule sources');
assert.ok(phase2WebsiteFaqsSource.includes('GROWTH_PARTNER_QUALIFICATION_RULES.claimReviewWindowStartDay') && phase2WebsiteFaqsSource.includes('GROWTH_PARTNER_QUALIFICATION_RULES.claimReviewWindowEndDay'), 'FAQ derives Growth Partner claim review timing from shared programme constants');
assert.ok(phase2AboutFaqsSource.includes('NEXORA_ANDROID_APP_OFFERS') && phase2AboutFaqsSource.includes('CUSTOMER_APP_AVAILABILITY'), 'About FAQ shares the same app offer and PWA details');
assert.ok(ecosystemSeoSource.includes('buyer and supplier journeys') && ecosystemSeoSource.includes('employer and beauty-professional journeys') && ecosystemSeoSource.includes('15-day qualification'), 'Ecosystem SEO descriptions explain Phase 2 workflows and qualification caveats');

const page = readFileSync('src/components/nexora-landing/NexoraEcosystemPage.tsx', 'utf8');
assert.ok(
  page.includes('<NexoraEcosystemSeoHead path={path} />'),
  'The shared marketing page applies its route metadata on the client, so the development server and a client entry agree with the built document',
);
const head = readFileSync('src/components/nexora-landing/NexoraEcosystemSeoHead.tsx', 'utf8');
assert.ok(
  head.includes('NEXORA_ECOSYSTEM_SEO[path]') && !/title:\s*['"]/.test(head),
  'The client head reads the shared metadata source instead of duplicating route copy',
);

/* The consolidated /faq route has its own metadata, visible content, schema, server handler and sitemap entry. */
const homepageDocument = readFileSync('dist/index.html', 'utf8');
const templatesDocument = readFileSync('dist/salon-onboarding/index.html', 'utf8');
for (const category of NEXORA_CATEGORIES) {
  assert.ok(templatesDocument.includes(escapeRenderedText(category.categoryName)), 'Built templates page renders category ' + category.categoryName);
}
for (const template of NEXORA_TEMPLATE_META) {
  assert.ok(templatesDocument.includes(escapeRenderedText(template.displayName)), 'Built templates page renders template ' + template.displayName);
  assert.ok(templatesDocument.includes(escapeRenderedText(template.bestFor)), 'Built template card renders its intended salon type for ' + template.templateId);
  assert.ok(templatesDocument.includes(escapeRenderedText(template.shortDescription)), 'Built template card renders its description for ' + template.templateId);
}
for (const template of NEXORA_TEMPLATE_META) {
  assert.ok(templatesDocument.includes(escapeRenderedText(template.displayName)), 'Built templates page renders template ' + template.displayName);
  assert.ok(templatesDocument.includes(escapeRenderedText(template.bestFor)), 'Built template card renders its intended salon type for ' + template.templateId);
  assert.ok(templatesDocument.includes(escapeRenderedText(template.shortDescription)), 'Built template card renders its description for ' + template.templateId);
}
const homepageSource = readFileSync('src/components/PublicHomepage.tsx', 'utf8');
const templatesSource = readFileSync('src/components/nexora-landing/NexoraEcosystemPage.tsx', 'utf8');
const templateCatalogueSource = readFileSync('src/lib/nexoraTemplateCatalogue.ts', 'utf8');
const pricingSource = readFileSync('src/components/nexora-landing/NexoraPricingLandingPage.tsx', 'utf8');
const homepageSchemaSource = readFileSync('src/lib/nexoraHomeSchema.ts', 'utf8');
const homepageContentSource = readFileSync('src/lib/nexoraHomeContent.ts', 'utf8');
const aboutHeroSource = readFileSync('src/components/nexora-landing/ecosystem/NexoraEcosystemHero.tsx', 'utf8');
const aboutFaqSource = readFileSync('src/lib/nexoraAboutFaqs.ts', 'utf8');
const salonProofSource = readFileSync('src/components/nexora-landing/sections/NexoraDecisionProof.tsx', 'utf8');
const entryPricingSource = readFileSync('src/components/nexora-landing/sections/EntryPricingSection.tsx', 'utf8');
const authPageSource = readFileSync('src/components/AuthPage.tsx', 'utf8');
const salonLandingContentSource = readFileSync('src/lib/nexoraLandingContent.ts', 'utf8');
const comparisonMatrixSource = readFileSync('src/lib/nexoraComparisonMatrix.ts', 'utf8');
const comparisonSectionSource = readFileSync('src/components/nexora-landing/sections/ComparisonSection.tsx', 'utf8');
const featureSectionsSource = readFileSync('src/components/nexora-landing/sections/FeatureSections.tsx', 'utf8');
const commissionSectionSource = readFileSync('src/components/nexora-landing/sections/QrCommissionSection.tsx', 'utf8');
const websiteFaqsSource = readFileSync('src/lib/nexoraWebsiteFaqs.ts', 'utf8');
const websiteFaqPageSource = readFileSync('src/components/nexora-landing/NexoraWebsiteFaqPage.tsx', 'utf8');
assert.ok(!homepageSchemaSource.includes('NEXORA_TEMPLATE_META'), 'Homepage structured data does not enumerate the template catalogue');
assert.ok(!homepageSchemaSource.includes("'@type': 'ItemList'"), 'Homepage structured data has no template ItemList');
assert.ok(salonLandingContentSource.includes("{ label: 'Salon templates', href: '/salon-onboarding#templates', external: true }"), 'SalonOS landing footer opens the dedicated templates page');
assert.ok(!salonLandingContentSource.includes("{ label: 'Salon templates', href: '/', external: true }"), 'SalonOS landing has no stale homepage template destination');
assert.ok(!homepageContentSource.includes("question: 'How many salon website templates does NEXORA include?'"), 'Homepage FAQ does not duplicate template catalogue details');
assert.ok(!homepageContentSource.includes("question: 'Can I preview a template before signing up?'"), 'Homepage FAQ leaves template previews to the dedicated page');
assert.ok(!homepageContentSource.includes("title: '16 salon website templates'"), 'Homepage feature cards do not repeat the template catalogue');
assert.ok(!aboutHeroSource.includes('16 free template previews'), 'About hero does not duplicate the template preview offer');
assert.ok(aboutFaqSource.includes('dedicated Salon Website Templates page'), 'About FAQ directs preview visitors to the dedicated templates page');
assert.ok(!aboutFaqSource.includes('All 16 salon website template demos'), 'About does not repeat the template count');
assert.ok(!salonProofSource.includes('salon website templates'), 'SalonOS proof strips do not duplicate the template catalogue count');
assert.ok(entryPricingSource.includes("form_type: 'trial_activation'"), 'Successful Standard trial activation is measured separately from the start click');
assert.ok(entryPricingSource.includes("outcome: 'activated'"), 'Trial activation event fires only from the successful activation result');
assert.match(entryPricingSource, /if \(plan === 'trial' && result\.data\?\.success === true\) \{\s*trackNexoraFunnel\('form_completion', \{\s*form_type: 'trial_activation'/, 'Trial activation completion is emitted only after the activation RPC succeeds');
assert.ok(authPageSource.includes("form_type: 'account_signup'"), 'Successful account signup has a distinct form-completion event');

assert.deepEqual(NEXORA_STAFF_SEAT_LIMITS, { free: 1, lite: 4, grow: 8, standard: 15, premium: 'Unlimited' }, 'Approved total staff seats include the owner');
assert.ok(entryPricingSource.includes('NEXORA_STAFF_SEAT_LIMITS.standard'), 'The trial card states the verified Standard team-seat limit');
assert.ok(!entryPricingSource.includes('subject to usage limits'), 'Trial copy does not publish an unverified additional quota');
assert.ok(comparisonSectionSource.includes('NEXORA_STAFF_SEAT_LIMITS.standard') && comparisonSectionSource.includes('salon owner counts as one seat'), 'Pricing comparison shows exact staff seats and owner treatment');
assert.ok(comparisonMatrixSource.includes('A Standard branch add-on is not currently available') && comparisonMatrixSource.includes("key === 'priority-support' || key === 'premium-support'"), 'Owner-approved branch add-on and support exclusions fail closed');
assert.ok(featureSectionsSource.includes('AI Voice Booking') && featureSectionsSource.includes('AI Offer Creator and AI Poster Creator') && featureSectionsSource.includes('AI Business Assistant'), 'SalonOS overview describes AI capabilities and their approved plan status');
assert.ok(homepageSource.includes("title: 'AI Voice Booking'") && homepageSource.includes("href: '/salon-os#ai-voice-booking'"), 'Homepage provides a tracked route to the AI Voice Booking section');
assert.ok(commissionSectionSource.includes('{directBookingCommissionPercent}%') && commissionSectionSource.includes('{commissionPercent}%') && commissionSectionSource.includes('{salonPercent}%'), 'Commission section derives both booking models from approved constants');
assert.ok(commissionSectionSource.includes('Marketplace Partner enrollment is Coming Soon') || commissionSectionSource.includes('enrollment is Coming Soon'), 'Marketplace Partner availability is labelled Coming Soon');
assert.ok(commissionSectionSource.includes('B2B Beauty Marketplace') && commissionSectionSource.includes('not Marketplace Partner'), 'B2B product marketplace is separate from partner bookings');
assert.ok(!commissionSectionSource.includes('dailyMinimum') && !commissionSectionSource.includes('15 consecutive days'), 'Growth Partner QR qualification is not conflated with booking commission');
assert.equal(NEXORA_WEBSITE_FAQ_COUNT, 54, 'FAQ includes all 54 questions');
assert.equal(NEXORA_WEBSITE_FAQ_CATEGORIES.length, 8, 'FAQ includes all eight categories');
assert.ok(NEXORA_WEBSITE_FAQ_CATEGORIES.every((category) => Array.isArray(category.relatedLinks) && category.relatedLinks.length > 0), 'Every FAQ category includes relevant internal links');
assert.ok(websiteFaqPageSource.includes('category.relatedLinks.map') && websiteFaqPageSource.includes('id={item.id}'), 'FAQ renders contextual links and stable question deep links');
assert.ok(websiteFaqsSource.includes('NEXORA_STAFF_SEAT_LIMITS.standard') && websiteFaqsSource.includes('include the salon owner as one seat'), 'FAQ pricing answers source staff limits from the approved comparison constants');
assert.ok(websiteFaqsSource.includes('answer: NEXORA_BRANCH_DISCLOSURE') && comparisonMatrixSource.includes('A Standard branch add-on is not currently available'), 'FAQ explains Premium branches and the unavailable Standard add-on');
assert.ok(salonLandingContentSource.includes('Total team seats include the salon owner') && !salonLandingContentSource.includes('Numeric staff-seat limits for each paid plan'), 'SalonOS FAQ has no stale unknown-seat statement');
assert.match(authPageSource, /if \(signup && result\.data\.session\) \{\s*trackNexoraFunnel\('form_completion', \{[\s\S]*?outcome: 'session_created'/, 'Account signup completion is emitted only after an authenticated session is created');
assert.ok(pricingSource.includes("{ label: 'Website templates', href: '/salon-onboarding#templates' }"), 'Pricing navigation opens the dedicated templates page');
assert.ok(!pricingSource.includes('/#nexora-template-library'), 'Pricing has no stale homepage template anchor');
assert.ok(homepageDocument.includes('/salon-onboarding#templates'), 'Homepage hero links to the dedicated template catalogue');
assert.match(homepageDocument, /<a(?=[^>]*href="\/salon-onboarding#templates")[^>]*>[\s\S]*?Explore All 16 Templates[\s\S]*?<\/a>/, 'Homepage renders the Explore All 16 Templates CTA');
const homepageTemplateUrls = new Set(Array.from(homepageDocument.matchAll(/href="(\/template-pages\/[^"]+\.html)"/g), (match) => match[1]));
assert.equal(homepageTemplateUrls.size, 0, 'Homepage does not expose individual template demos');
assert.ok(!homepageDocument.includes('data-nexora-template-library'), 'Homepage does not render the template catalogue grid');
assert.ok(!homepageSource.includes('<NexoraTemplateLibrary'), 'Homepage source does not mount the template library');
assert.ok(!homepageSource.includes('TemplatePreviewModal'), 'Homepage has no template preview modal');
assert.ok(templatesDocument.includes('id="templates"'), 'Dedicated templates page contains its catalogue anchor');
assert.ok(templatesSource.includes('NEXORA_PUBLIC_TEMPLATES.map'), 'Dedicated templates page renders the catalogue cards');
const templateCatalogueIds = templateCatalogueSource.match(/templateId:\s*['"][^'"]+['"]/g) ?? [];
assert.equal(templateCatalogueIds.length, 16, 'The canonical template metadata defines exactly 16 website templates');
const templatesDemoUrls = new Set(Array.from(templatesDocument.matchAll(/href="(\/template-pages\/[^"]+\.html)"/g), (match) => match[1]));
assert.equal(templatesDemoUrls.size, 16, 'The dedicated templates page alone links to all 16 template demos');
for (const url of templatesDemoUrls) assert.ok(existsSync('dist' + url), `Template demo exists at ${url}`);
assert.ok(templatesSource.includes('<NexoraWebsiteOfferInfo />'), 'Free website publishing information stays with the templates page');

const faqDocument = readFileSync('dist/faq/index.html', 'utf8');
const faqRootStart = faqDocument.indexOf('<div id="root">') + '<div id="root">'.length;
const faqSchemaStart = faqDocument.indexOf('<script type="application/ld+json">', faqRootStart);
assert.ok(faqRootStart >= '<div id="root">'.length && faqSchemaStart > faqRootStart, 'FAQ prerender separates visible content from its JSON-LD script');
const faqVisibleMarkup = faqDocument.slice(faqRootStart, faqSchemaStart);
assert.equal(titleOf(faqDocument), NEXORA_WEBSITE_FAQ_SEO.title, 'FAQ page has its own title');
assert.equal(attribute(faqDocument, 'description'), NEXORA_WEBSITE_FAQ_SEO.description, 'FAQ page has its own meta description');
assert.equal(attribute(faqDocument, 'robots'), 'index,follow', 'FAQ page is indexable');
assert.equal(canonicalOf(faqDocument), NEXORA_PUBLIC_ORIGIN + NEXORA_WEBSITE_FAQ_ROUTE, 'FAQ canonical points to itself');
const faqBlocks = jsonLdOf(faqDocument);
assert.equal(faqBlocks.length, 1, 'FAQ page emits exactly one JSON-LD block');
const faqSchema = JSON.parse(faqBlocks[0]);
assert.equal(faqSchema['@type'], 'FAQPage', 'FAQ page declares FAQPage structured data');
assert.equal(faqSchema.mainEntity.length, NEXORA_WEBSITE_FAQ_COUNT, 'FAQ structured data matches the complete visible question set');
assert.equal(NEXORA_WEBSITE_FAQ_COUNT, 54, 'FAQ page contains all 54 questions in the PRD');
assert.equal(NEXORA_WEBSITE_FAQ_CATEGORIES.length, 8, 'FAQ page contains all eight PRD categories');
const faqIds = NEXORA_WEBSITE_FAQ_ENTRIES.map((item) => item.id);
assert.equal(new Set(faqIds).size, faqIds.length, 'FAQ question IDs are unique');
for (const category of NEXORA_WEBSITE_FAQ_CATEGORIES) {
  assert.ok(faqVisibleMarkup.includes(escapeRenderedText(category.title)), 'FAQ page visibly renders category ' + category.title);
  for (const item of category.questions) {
    assert.ok(faqVisibleMarkup.includes(escapeRenderedText(item.question)), 'FAQ page visibly renders question ' + item.id);
    assert.ok(faqVisibleMarkup.includes(escapeRenderedText(item.answer)), 'FAQ page visibly renders answer ' + item.id);
    assert.ok(faqVisibleMarkup.includes('id="' + item.id + '"'), 'FAQ page exposes a direct anchor for question ' + item.id);
  }
  for (const link of category.relatedLinks ?? []) {
    assert.ok(faqVisibleMarkup.includes('href="' + link.href + '"'), 'FAQ page renders related link ' + link.href);
    assert.ok(faqVisibleMarkup.includes(escapeRenderedText(link.label)), 'FAQ page renders related link label ' + link.label);
  }
}
// Content accuracy: the repository's public voice-agent contract is
// informational; test-only tools are not production appointment creation.
const faqById = new Map(NEXORA_WEBSITE_FAQ_ENTRIES.map((item) => [item.id, item.answer]));
assert.match(faqById.get('voice-book'), /ask the AI Voice Assistant how to book.*official booking page.*confirmation there/);
assert.match(faqById.get('voice-slots'), /does not check live appointment slots/);
assert.match(faqById.get('otp-meaning'), /WhatsApp verification is enabled for customer registration.*official verification screen/);
assert.match(faqById.get('otp-voice'), /must never ask for or accept your OTP/);
assert.match(faqById.get('otp-voice'), /Never speak or send your OTP/);
// The reviewed factual model must survive published CMS hydration.
const salonLandingPageSource = readFileSync('src/components/nexora-landing/NexoraSalonLandingPage.tsx', 'utf8');
for (const field of ['featureGroups', 'catalogue', 'featureItems', 'comparisonGroups', 'entitlements', 'facts', 'faqs', 'disclosures']) {
  assert.ok(salonLandingPageSource.includes(field + ': STATIC_LANDING_MODEL.' + field), 'SalonOS retains reviewed ' + field);
}
for (const field of ['facts', 'disclosures']) {
  assert.ok(pricingSource.includes(field + ': STATIC_LANDING_MODEL.' + field), 'Pricing retains reviewed ' + field);
}
const salonOsDocument = readFileSync('dist/salon-os/index.html', 'utf8');
assert.match(salonOsDocument, /public voice assistant is informational; it cannot check live slots or create, reserve, cancel or reschedule appointments/);
assert.match(salonOsDocument, /Lite CRM level: Not confirmed/);
assert.match(salonOsDocument, /Grow access: Not confirmed/);
assert.match(salonOsDocument, /A Standard branch add-on is not currently available/);
const whyDocument = readFileSync('dist/why-nexora/index.html', 'utf8');
assert.match(whyDocument, /Marketplace Partner is Coming Soon/);
assert.match(whyDocument, /View planned Partner terms/);
assert.doesNotMatch(whyDocument, /View Partner application/);
assert.match(whyDocument, /not an available enrollment or a guaranteed saving/);
assert.match(whyDocument, /0% Nexora booking commission on direct bookings/);
assert.ok(readFileSync('src/AppRouter.tsx', 'utf8').includes("publicPath === '/faq'"), 'AppRouter serves the FAQ route');
const publicRoutePolicy = readFileSync('src/lib/publicRoutePolicy.ts', 'utf8');
assert.ok(publicRoutePolicy.includes("'/faq'"), 'FAQ is reserved as a public marketing route');
for (const path of NEXORA_ECOSYSTEM_ROUTES) {
  assert.ok(publicRoutePolicy.includes(`'${path}'`), path + ' is reserved as a public marketing route');
}

const faqStyles = Array.from(faqDocument.matchAll(/<link rel="stylesheet"[^>]*href="([^"]+\.css)"/g), (match) => 'dist/' + match[1].replace(/^\//, ''));
assert.ok(faqStyles.length > 0, 'FAQ page links a route stylesheet');
const faqCss = faqStyles.map((file) => readFileSync(file, 'utf8')).join('\n');
assert.ok(faqCss.includes('.nwf-page'), 'FAQ route stylesheet includes its page styles');

console.log(
  `PASS: The homepage has the templates CTA but no template catalogue or demo links; About has no duplicate catalogue; /salon-onboarding alone links to all 16 template demos and owns the publishing explainer.`,
);
console.log(
  `PASS: ${NEXORA_ECOSYSTEM_ROUTES.length} NEXORA marketing routes ship their own prerendered documents with unique titles, descriptions and canonicals, route-correct structured data, explicit Cloudflare/Express document handlers and single sitemap entries; the existing public routes are unchanged.`,
);

// Commercial content and the review placeholder are intentional, without fabricated proof.
const reviewPage = readFileSync('dist/reviews/index.html', 'utf8');
assert.match(reviewPage, /No verified published reviews at present/);
assert.doesNotMatch(reviewPage, /"@type":"Review"|"aggregateRating"/);
const commercialPricing = readFileSync('dist/pricing/index.html', 'utf8').replace(/<!-- -->/g, '');
assert.match(commercialPricing, /Yearly monthly-equivalent/);
assert.match(commercialPricing, /Monthly price and yearly monthly-equivalent are different/);
assert.match(commercialPricing, /₹832\.29/);
assert.match(commercialPricing, /₹6,943\.06/);
assert.match(commercialPricing, /planned split would be/);
const commercialHome = readFileSync('dist/index.html', 'utf8');
assert.match(commercialHome, /Website included/);
const websiteOffer = commercialHome.indexOf('id="website-included"');
const hero = commercialHome.indexOf('aria-labelledby="public-home-title"');
const heroEnd = commercialHome.indexOf('</section>', hero);
const features = commercialHome.indexOf('id="features"');
assert.ok(hero >= 0 && heroEnd < websiteOffer && websiteOffer < features, 'Website offer appears immediately after the hero and before features');
assert.equal((commercialHome.match(/id="website-included"/g) ?? []).length, 1, 'Website offer renders exactly once');
assert.match(commercialHome, /Website \+ booking \+ billing, ek platform par/);
assert.match(commercialHome, /nexora-bodhi-template-screenshot\.webp/);
assert.match(commercialHome, /Kaun se plans mein website milegi/);
assert.match(commercialHome, /Website value aur domain ka kharcha/);
assert.match(commercialHome, /₹30,000 tak ki website value abhi confirmed nahi hai/);
assert.match(commercialHome, /Customer stories — coming soon/);
assert.match(commercialHome, /Eligible Marketplace Partner QR bookings/);
console.log('PASS: commercial pricing disclosure, website entitlement summary and empty review page.');
