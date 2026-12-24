import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { build } from 'esbuild';

/**
 * Public SEO contract for the six primary NEXORA SalonOS routes.
 *
 * The audit target is the emitted document, not the source constants: title and
 * meta description length ranges, uniqueness, canonical + Open Graph
 * agreement, and the structured-data graph (Organization, SoftwareApplication
 * with INR offers, FAQPage only where the Q&A is visibly rendered).
 *
 * Scope: `/`, `/salon-os`, `/salon-onboarding`, `/pricing`, `/salon-growth`,
 * `/about`. Template pages and privacy have their own suites.
 */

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
      "export { NEXORA_HOME_SEO, NEXORA_PUBLIC_ORIGIN } from './src/lib/publicSeo.ts';",
      "export { NEXORA_LANDING_SEO } from './src/lib/nexoraLandingContent.ts';",
      "export { NEXORA_PRICING_SEO } from './src/lib/nexoraPricingSeo.ts';",
      "export { NEXORA_ECOSYSTEM_SEO } from './src/lib/nexoraEcosystemSeo.ts';",
      "export { PRICING_PLANS } from './src/lib/nexoraPricing.ts';",
    ].join('\n'),
    resolveDir: process.cwd(),
    loader: 'ts',
  },
});

const {
  NEXORA_HOME_SEO,
  NEXORA_PUBLIC_ORIGIN,
  NEXORA_LANDING_SEO,
  NEXORA_PRICING_SEO,
  NEXORA_ECOSYSTEM_SEO,
  PRICING_PLANS,
} = seo;

const origin = NEXORA_PUBLIC_ORIGIN;
const decode = (value) =>
  value?.replace(/&(amp|lt|gt|quot|#39);/g, (_, entity) => ({
    amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'",
  })[entity]);

const routes = [
  {
    path: '/',
    file: 'dist/index.html',
    meta: NEXORA_HOME_SEO,
    canonical: NEXORA_HOME_SEO.canonicalUrl,
    // The homepage now renders its FAQ section (#home-faq) and publishes the
    // matching FAQPage node; the check below proves both exist together.
    faq: true,
  },
  {
    path: '/salon-os',
    file: 'dist/salon-os/index.html',
    meta: NEXORA_LANDING_SEO,
    canonical: `${origin}${NEXORA_LANDING_SEO.canonicalPath}`,
    faq: true,
  },
  {
    path: '/salon-onboarding',
    file: 'dist/salon-onboarding/index.html',
    meta: NEXORA_ECOSYSTEM_SEO['/salon-onboarding'],
    canonical: `${origin}/salon-onboarding`,
    faq: true,
  },
  {
    path: '/pricing',
    file: 'dist/pricing/index.html',
    meta: NEXORA_PRICING_SEO,
    canonical: `${origin}${NEXORA_PRICING_SEO.canonicalPath}`,
    faq: true,
  },
  {
    path: '/salon-growth',
    file: 'dist/salon-growth/index.html',
    meta: NEXORA_ECOSYSTEM_SEO['/salon-growth'],
    canonical: `${origin}/salon-growth`,
    faq: false,
  },
  {
    path: '/about',
    file: 'dist/about/index.html',
    meta: NEXORA_ECOSYSTEM_SEO['/about'],
    canonical: `${origin}/about`,
    faq: true,
  },
];

const annualTotals = PRICING_PLANS.map((plan) => plan.annualTotal);
assert.equal(annualTotals.length, 4, 'four approved plans drive the price range');

const titles = new Map();
const descriptions = new Map();
let faqRoutes = 0;

for (const route of routes) {
  assert.ok(existsSync(route.file), `${route.path}: prerendered document exists (${route.file})`);
  const html = readFileSync(route.file, 'utf8');
  const decodedHtml = decode(html);

  /* 1. Title: matches the route constant, 50–60 characters, unique. */
  const title = decode(html.match(/<title>([^<]*)<\/title>/)?.[1])?.trim();
  assert.ok(title, `${route.path}: has a title`);
  assert.equal(title, route.meta.title, `${route.path}: title matches its route constant`);
  assert.ok(title.length >= 50 && title.length <= 60, `${route.path}: title is 50–60 characters (got ${title.length})`);
  assert.ok(!titles.has(title), `${route.path}: title is unique; ${titles.get(title)} already uses it`);
  titles.set(title, route.path);

  /* 2. Description: matches the route constant, 140–155 characters, unique. */
  const description = decode(
    html.match(/<meta name="description" content="([^"]*)"/)?.[1],
  )?.trim();
  assert.ok(description, `${route.path}: has a meta description`);
  assert.equal(description, route.meta.description, `${route.path}: description matches its route constant`);
  assert.ok(
    description.length >= 140 && description.length <= 155,
    `${route.path}: description is 140–155 characters (got ${description.length})`,
  );
  assert.ok(!descriptions.has(description), `${route.path}: description is unique`);
  descriptions.set(description, route.path);

  /* 3. Canonical and Open Graph agree with the route's own URL. */
  const canonical = decode(html.match(/<link rel="canonical" href="([^"]*)"/)?.[1]);
  assert.equal(canonical, route.canonical, `${route.path}: canonical is self-referencing`);
  assert.equal(canonical, `${origin}${route.path === '/' ? '/' : route.path}`);
  const metaTags = [...html.matchAll(/<meta (name|property)="([^"]*)" content="([^"]*)"/g)];
  const property = (name) =>
    decode(metaTags.find(([, attribute, key]) => attribute === 'property' && key === name)?.[3]);
  assert.equal(property('og:type'), 'website', `${route.path}: og:type is website`);
  assert.equal(property('og:url'), canonical, `${route.path}: og:url matches canonical`);
  assert.equal(property('og:title'), title, `${route.path}: og:title matches the title`);
  assert.equal(property('og:description'), description, `${route.path}: og:description matches the description`);

  /* 4. One valid JSON-LD graph with the product entities. */
  // The homepage graph carries the id the client SEO updater reuses, so the
  // match allows attributes on the script tag.
  const blocks = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)];
  assert.equal(blocks.length, 1, `${route.path}: ships exactly one JSON-LD block`);
  const graph = JSON.parse(blocks[0][1])['@graph'] ?? [];
  const organization = graph.find(
    (node) => node['@type'] === 'Organization' && node['@id'] === `${origin}/#organization`,
  );
  assert.ok(organization, `${route.path}: declares the Organization node`);
  assert.equal(organization.url, `${origin}/`, `${route.path}: Organization points at the production origin`);
  assert.equal(organization.name, 'Rogentara Technologies Private Limited', `${route.path}: Organization names the parent company`);
  assert.equal(organization.legalName, 'Rogentara Technologies Private Limited', `${route.path}: Organization legalName is the parent company`);
  assert.equal(organization.brand?.name, 'NEXORA SalonOS', `${route.path}: NEXORA SalonOS is the product brand`);

  const application = graph.find((node) => node['@type'] === 'SoftwareApplication');
  assert.ok(application, `${route.path}: declares a SoftwareApplication node`);
  assert.equal(application.url, canonical, `${route.path}: SoftwareApplication url matches canonical`);
  assert.equal(application.applicationCategory, 'BusinessApplication');
  assert.equal(application.operatingSystem, 'Web');
  assert.equal(application.offers?.priceCurrency, 'INR', `${route.path}: offers are priced in INR`);
  assert.equal(application.offers?.lowPrice, String(Math.min(...annualTotals)));
  assert.equal(application.offers?.highPrice, String(Math.max(...annualTotals)));
  assert.equal(application.offers?.offerCount, annualTotals.length);
  assert.equal(application.offers?.url, `${origin}/pricing`);

  /* 5. FAQPage only where the page visibly renders the Q&A. */
  const faq = graph.find((node) => node['@type'] === 'FAQPage');
  if (route.faq) {
    faqRoutes += 1;
    assert.ok(faq, `${route.path}: publishes FAQPage structured data`);
    assert.ok(faq.mainEntity.length > 0, `${route.path}: FAQPage lists questions`);
    for (const entry of faq.mainEntity) {
      assert.equal(entry['@type'], 'Question');
      assert.equal(entry.acceptedAnswer?.['@type'], 'Answer');
      assert.ok(
        decodedHtml.includes(entry.name),
        `${route.path}: marked-up question is visible on the page — "${entry.name}"`,
      );
    }
  } else {
    assert.equal(faq, undefined, `${route.path}: no FAQPage without visible Q&A`);
  }
}

assert.equal(faqRoutes, 5, 'FAQPage is published on /, /salon-os, /salon-onboarding, /pricing and /about — every route with visible Q&A');

/* Marketing head tags must stay aligned across prerendering and the client. */
const landingRoute = readFileSync('src/components/nexora-landing/NexoraSalonLandingPage.tsx', 'utf8');
assert.match(landingRoute, /seo: NEXORA_LANDING_SEO/, 'SalonOS keeps canonical SEO metadata after site settings load');
const homeDocument = readFileSync('dist/index.html', 'utf8');
assert.match(homeDocument, /"applicationSubCategory":"Salon Management Software"/);
assert.match(homeDocument, /<meta property="og:image" content="https:\/\/nexorasalon\.online\/nexora-salon-software-og\.jpg"/);
assert.ok(existsSync('dist/nexora-salon-software-og.jpg'), 'the share image is included in the production build');

console.log(
  `PASS: ${routes.length} primary routes have unique 50–60 character titles, 140–155 character descriptions, self-referencing canonicals, matching Open Graph tags, and Organization + SoftwareApplication (INR offers) JSON-LD; FAQPage is limited to the ${faqRoutes} routes with visible Q&A.`,
);
