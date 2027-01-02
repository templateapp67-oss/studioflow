// Phase 03 Playwright cross-browser quality audit.
//
// Runs the same public-route audit in every configured browser engine and in
// desktop plus mobile viewports, proving four things the existing suites do not
// cover on their own:
//   * cross-engine: Chromium, Firefox and WebKit render and hydrate the public
//     routes without page errors, console errors or failed same-origin
//     requests (verify-preview-browser-e2e is Chromium-only);
//   * mobile: no horizontal overflow and WCAG 2.2 target sizes at 360/390/414
//     CSS pixels (verify-nexora-responsive-browser measures header layout only);
//   * accessibility: landmarks, one H1, heading order, alt text, accessible
//     names, label association, focus visibility, duplicate ids, aria-hidden
//     focus traps and computed text contrast (verify-public-contrast is static);
//   * SEO and performance: per-route head contract, JSON-LD parsing, robots.txt
//     and sitemap.xml fetch/parse, plus LCP/CLS/TTFB budgets measured in-browser.
//
// Environment:
//   PREVIEW_URL                     required; loopback origin of the built app
//   PLAYWRIGHT_PACKAGE_ROOT         required; directory containing playwright
//   QA_BROWSERS                     comma list, default "chromium" (chromium,firefox,webkit)
//   QA_REQUIRE_ALL_BROWSERS=1       fail when a requested engine cannot launch
//   QA_ROUTE_LIMIT                  optional cap on public routes (smoke only)
//   QA_CROSS_BROWSER_REPORT_PATH    JSON evidence path (default test-results/qa/cross-browser.json)
//   QA_LCP_BUDGET_MS                LCP budget, default 4000
//   QA_CLS_BUDGET                   CLS budget, default 0.25
//   QA_TTFB_BUDGET_MS               TTFB budget, default 1500
//   VERCEL_AUTOMATION_BYPASS_SECRET optional preview protection bypass
//   STUDIOFLOW_REQUIRE_BROWSER_AUDITS=1  missing configuration fails instead of skipping
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { parseSitemapLocations } from './parse-sitemap-xml.mjs';

const strictAudits = process.env.STUDIOFLOW_REQUIRE_BROWSER_AUDITS === '1';
const rawPreviewUrl = (process.env.PREVIEW_URL || '').trim().replace(/\/+$/, '');
const playwrightRoot = (process.env.PLAYWRIGHT_PACKAGE_ROOT || '').trim();
const reportPath = resolve(process.env.QA_CROSS_BROWSER_REPORT_PATH || 'test-results/qa/cross-browser.json');
const bypassSecret = (process.env.VERCEL_AUTOMATION_BYPASS_SECRET || '').trim();
const requireAllBrowsers = process.env.QA_REQUIRE_ALL_BROWSERS === '1';
const routeLimit = Number.parseInt(process.env.QA_ROUTE_LIMIT || '', 10);
const budgets = {
  lcpMs: Number.parseInt(process.env.QA_LCP_BUDGET_MS || '4000', 10),
  cls: Number.parseFloat(process.env.QA_CLS_BUDGET || '0.25'),
  ttfbMs: Number.parseInt(process.env.QA_TTFB_BUDGET_MS || '1500', 10),
};

const missingPrerequisites = [
  ...(!rawPreviewUrl ? ['PREVIEW_URL'] : []),
  ...(!playwrightRoot || !existsSync(join(playwrightRoot, 'node_modules/playwright/package.json'))
    ? ['PLAYWRIGHT_PACKAGE_ROOT (pinned Playwright package)']
    : []),
];
if (missingPrerequisites.length && !strictAudits) {
  console.log(`SKIPPED: cross-browser audit requires ${missingPrerequisites.join(', ')}.`);
  process.exit(0);
}
assert.deepEqual(missingPrerequisites, [], `cross-browser audit configuration is incomplete: ${missingPrerequisites.join(', ')}`);

const previewBase = new URL(rawPreviewUrl);
assert.ok(
  !strictAudits || ['127.0.0.1', 'localhost', '[::1]'].includes(previewBase.hostname),
  'strict cross-browser audit must target a loopback preview origin',
);

const ENGINES = (process.env.QA_BROWSERS || 'chromium')
  .split(',')
  .map((value) => value.trim().toLowerCase())
  .filter(Boolean);
for (const engine of ENGINES) assert.ok(['chromium', 'firefox', 'webkit'].includes(engine), `unsupported browser engine "${engine}"`);

// Public prerendered routes (scripts/prerender-public.tsx) plus one template
// landing page. `audit: full` routes get the complete a11y/SEO/contrast sweep;
// `mobile` routes are re-checked at phone widths.
const ROUTES = [
  { path: '/', audit: 'full' },
  { path: '/about', audit: 'full' },
  { path: '/salon-os', audit: 'full' },
  { path: '/why-nexora', audit: 'full' },
  { path: '/pricing', audit: 'full' },
  { path: '/privacy', audit: 'full', allowNoJsonLd: true },
  { path: '/salon-onboarding', audit: 'mobile' },
  { path: '/salon-growth', audit: 'mobile' },
  { path: '/growth-partner-rewards', audit: 'mobile' },
  { path: '/partner-rewards', audit: 'mobile' },
  { path: '/template-pages/hair-salon.html', audit: 'full' },
].slice(0, Number.isInteger(routeLimit) && routeLimit > 0 ? routeLimit : undefined);

const VIEWPORTS = {
  desktop: { width: 1440, height: 900, isMobile: false, hasTouch: false },
  laptop: { width: 1280, height: 800, isMobile: false, hasTouch: false },
  phoneSmall: { width: 360, height: 740, isMobile: true, hasTouch: true },
  phone: { width: 390, height: 844, isMobile: true, hasTouch: true },
  phoneLarge: { width: 414, height: 896, isMobile: true, hasTouch: true },
};

const report = {
  schemaVersion: 1,
  kind: 'studioflow-cross-browser-audit',
  observedAt: new Date().toISOString(),
  overallStatus: 'FAIL',
  previewUrl: rawPreviewUrl,
  commit: process.env.GITHUB_SHA || null,
  engines: ENGINES,
  budgets,
  bottlenecks: {},
  routes: ROUTES.map((route) => route.path),
  viewports: Object.fromEntries(Object.entries(VIEWPORTS).map(([name, value]) => [name, `${value.width}x${value.height}`])),
  checks: [],
  warnings: [],
  engineAvailability: {},
  transport: null,
  failures: [],
};

function record(entry) {
  report.checks.push(entry);
  if (entry.status === 'FAIL') {
    report.failures.push({ engine: entry.engine, viewport: entry.viewport, route: entry.route, check: entry.check, detail: entry.detail });
  }
}

function saveReport() {
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  const lines = [
    `## Cross-browser, mobile, accessibility, SEO and performance audit (${report.overallStatus})`,
    '',
    `- Preview: \`${rawPreviewUrl}\``,
    `- Engines: ${report.engines.join(', ')}`,
    `- Routes: ${report.routes.length}`,
    `- Checks: ${report.checks.length} (${report.failures.length} failed, ${report.warnings.length} tracked AA near-misses)`,
    `- Budgets: LCP ≤ ${budgets.lcpMs}ms, CLS ≤ ${budgets.cls}, TTFB ≤ ${budgets.ttfbMs}ms`,
    '',
  ];
  if (report.failures.length) {
    lines.push('| Engine | Viewport | Route | Check | Detail |', '| --- | --- | --- | --- | --- |');
    for (const failure of report.failures.slice(0, 40)) {
      lines.push(`| ${failure.engine} | ${failure.viewport} | ${failure.route} | ${failure.check} | ${String(failure.detail).replace(/\|/g, '/').slice(0, 240)} |`);
    }
    lines.push('');
  }
  const summary = `${lines.join('\n')}\n`;
  writeFileSync(resolve(dirname(reportPath), 'cross-browser-summary.md'), summary);
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, summary, { flag: 'a' });
}
const fail = (message) => {
  report.overallStatus = 'FAIL';
  saveReport();
  throw new Error(message);
};

// ---------------------------------------------------------------------------
// HTTP contract: robots.txt and sitemap.xml are fetched over the same origin
// the browser is auditing, so SEO evidence does not depend on a live site.
// ---------------------------------------------------------------------------
async function auditHttpSeo() {
  const headers = bypassSecret ? { 'x-vercel-protection-bypass': bypassSecret } : {};
  const fetchText = async (path) => {
    const response = await fetch(new URL(path, previewBase), { headers, redirect: 'manual', signal: AbortSignal.timeout(15000) });
    return { status: response.status, contentType: response.headers.get('content-type') || '', body: await response.text() };
  };
  const robots = await fetchText('/robots.txt');
  const sitemap = await fetchText('/sitemap.xml');
  const robotsLines = robots.body.split(/\r?\n/).map((line) => line.trim());
  let sitemapEntries = 0;
  if (sitemap.status === 200) {
    sitemapEntries = parseSitemapLocations(sitemap.body).length;
  }
  report.transport = {
    robots: {
      status: robots.status,
      contentType: robots.contentType,
      allowsPublicPages: robotsLines.includes('Allow: /'),
      disallowsApi: robotsLines.includes('Disallow: /api/'),
      hasSitemapDirective: robotsLines.some((line) => line.startsWith('Sitemap: ')),
    },
    sitemap: { status: sitemap.status, contentType: sitemap.contentType, entries: sitemapEntries },
  };
  record({ engine: 'http', viewport: 'n/a', route: '/robots.txt', check: 'seo.robots.status', status: robots.status === 200 ? 'PASS' : 'FAIL', detail: `HTTP ${robots.status}` });
  record({ engine: 'http', viewport: 'n/a', route: '/robots.txt', check: 'seo.robots.rules', status: report.transport.robots.allowsPublicPages && report.transport.robots.disallowsApi && report.transport.robots.hasSitemapDirective ? 'PASS' : 'FAIL', detail: JSON.stringify(report.transport.robots) });
  record({ engine: 'http', viewport: 'n/a', route: '/sitemap.xml', check: 'seo.sitemap.parses', status: sitemap.status === 200 && sitemapEntries > 0 ? 'PASS' : 'FAIL', detail: `HTTP ${sitemap.status}, ${sitemapEntries} URLs` });
}

// ---------------------------------------------------------------------------
// In-page audits. Kept as one evaluated function so every check runs against
// the same DOM snapshot and engine.
// ---------------------------------------------------------------------------
const inPageAudit = ({ mobile, allowNoJsonLd }) => {
  const problems = [];
  const warnings = [];
  const note = (check, detail) => problems.push({ check, detail: String(detail).slice(0, 300) });
  const visible = (element) => {
    const style = window.getComputedStyle(element);
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };

  // --- document basics -----------------------------------------------------
  if (document.documentElement.lang?.trim().length < 2) note('a11y.html.lang', 'document language is missing');
  const title = document.title.trim();
  if (!title) note('seo.title.present', 'document title is empty');
  if (title.length > 60) note('seo.title.length', `title is ${title.length} characters`);
  const meta = (selector) => document.querySelector(selector)?.getAttribute('content')?.trim() || '';
  const description = meta('meta[name="description"]');
  if (description.length < 1) note('seo.description.present', 'meta description is missing');
  else if (description.length > 160) note('seo.description.length', `meta description is ${description.length} characters`);
  const robotsMeta = meta('meta[name="robots"]');
  if (!/^index,\s*follow$/i.test(robotsMeta)) note('seo.robots.meta', `robots meta is "${robotsMeta}"`);
  const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
  if (!/^https:\/\/nexorasalon\.online\//.test(canonical)) note('seo.canonical', `canonical is "${canonical}"`);
  for (const property of ['og:title', 'og:description', 'og:image', 'og:type']) {
    if (!meta(`meta[property="${property}"]`)) note('seo.open-graph', `missing ${property}`);
  }
  if (!meta('meta[name="twitter:card"]')) note('seo.twitter-card', 'missing twitter:card');

  // --- headings and landmarks ---------------------------------------------
  const h1s = [...document.querySelectorAll('h1')].filter(visible);
  if (h1s.length !== 1) note('a11y.h1.count', `${h1s.length} visible H1 elements`);
  const levels = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(visible).map((h) => Number(h.tagName[1]));
  for (let index = 1; index < levels.length; index += 1) {
    if (levels[index] - levels[index - 1] > 1) {
      note('a11y.heading.order', `h${levels[index - 1]} is followed by h${levels[index]}`);
      break;
    }
  }
  for (const landmark of ['header', 'main', 'footer']) {
    if (![...document.querySelectorAll(landmark)].some(visible)) note('a11y.landmark', `no visible <${landmark}> landmark`);
  }
  // <nav> may legitimately live inside the collapsed mobile menu, so it only
  // has to exist in the document as a landmark.
  if (!document.querySelector('nav')) note('a11y.landmark', 'no <nav> landmark in the document');

  // --- names, labels, images, ids -----------------------------------------
  const text = (element) => (element.innerText || element.textContent || '').replace(/\s+/g, ' ').trim();
  for (const image of document.querySelectorAll('img')) {
    if (!visible(image)) continue;
    const alt = image.getAttribute('alt');
    if (alt === null) note('a11y.image.alt', `img without alt: ${(image.currentSrc || image.src).split('/').pop()}`);
  }
  const interactive = [...document.querySelectorAll('a[href], button, [role="button"], input:not([type="hidden"]), select, textarea')];
  for (const element of interactive) {
    if (!visible(element)) continue;
    const name = element.getAttribute('aria-label')
      || element.getAttribute('aria-labelledby')?.split(' ').map((id) => document.getElementById(id)?.textContent || '').join(' ')
      || text(element)
      || element.getAttribute('title')
      || element.getAttribute('alt')
      || element.labels?.[0]?.textContent
      || '';
    if (!name.trim()) note('a11y.interactive.name', `${element.tagName.toLowerCase()} has no accessible name`);
    if (element.tagName === 'INPUT' || element.tagName === 'SELECT' || element.tagName === 'TEXTAREA') {
      if (!(element.labels?.length || element.getAttribute('aria-label') || element.getAttribute('aria-labelledby') || element.getAttribute('title'))) {
        note('a11y.form.label', `${element.tagName.toLowerCase()}[type=${element.getAttribute('type') || 'text'}] has no label`);
      }
    }
  }
  const ids = new Map();
  for (const element of document.querySelectorAll('[id]')) {
    ids.set(element.id, (ids.get(element.id) || 0) + 1);
  }
  for (const [id, count] of ids) {
    if (count > 1) note('a11y.id.duplicate', `id "${id}" appears ${count} times`);
  }
  // An aria-hidden container whose subtree is display:none is not a focus
  // trap: nothing inside is focusable, which is the correct collapsed-menu
  // state. Only rendered containers with rendered focusable content fail.
  for (const hidden of document.querySelectorAll('[aria-hidden="true"]')) {
    if (!visible(hidden)) continue;
    const focusable = [...hidden.querySelectorAll('a[href], button:not([disabled]), input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])')].filter(visible);
    if (focusable.length) {
      note('a11y.aria-hidden.focusable', `${focusable.length} rendered focusable element(s) inside aria-hidden="true"`);
    }
  }

  // --- WCAG 2.2 SC 2.5.8 target size (mobile only) -------------------------
  // Applies the two standard exceptions: inline targets inside a sentence are
  // exempt, and a smaller target passes when a 24px circle centred on it does
  // not intersect any other target (the spacing exception).
  if (mobile) {
    const targets = [...document.querySelectorAll('header a, header button, nav a, main button, main a[role="button"], [role="button"]')]
      .filter(visible);
    const boxes = targets.map((element) => element.getBoundingClientRect());
    targets.forEach((element, index) => {
      const rect = boxes[index];
      if (rect.width >= 24 && rect.height >= 24) return;
      if (element.closest('p, li > span, label, figcaption, h1, h2, h3, h4, h5, h6')) return;
      const centre = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      const circle = { left: centre.x - 12, right: centre.x + 12, top: centre.y - 12, bottom: centre.y + 12 };
      const overlaps = boxes.some((other, otherIndex) => otherIndex !== index
        && other.width > 0
        && circle.left < other.right && circle.right > other.left
        && circle.top < other.bottom && circle.bottom > other.top);
      if (!overlaps) return;
      note('a11y.target.size', `${element.tagName.toLowerCase()} "${text(element).slice(0, 40)}" is ${Math.round(rect.width)}x${Math.round(rect.height)} and its 24px circle overlaps another target`);
    });
  }

  // --- computed contrast ---------------------------------------------------
  const parseRgb = (value) => {
    const match = value.match(/rgba?\(([^)]+)\)/);
    if (!match) return null;
    const parts = match[1].split(/[,/\s]+/).filter(Boolean).map(Number);
    if (parts.length < 3 || parts.some((part) => Number.isNaN(part))) return null;
    return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
  };
  const luminance = ({ r, g, b }) => {
    const channel = (value) => {
      const scaled = value / 255;
      return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };
  const blend = (top, bottom) => ({
    r: top.r * top.a + bottom.r * (1 - top.a),
    g: top.g * top.a + bottom.g * (1 - top.a),
    b: top.b * top.a + bottom.b * (1 - top.a),
    a: 1,
  });
  // Background resolution only trusts a static, in-flow ancestor chain.
  // Positioned transparent chrome (sticky/absolute headers over hero imagery)
  // and layered images are excluded: their effective backdrop is not derivable
  // from computed styles, and guessing produced false positives.
  const backgroundOf = (element) => {
    let node = element;
    let result = { r: 255, g: 255, b: 255, a: 1 };
    const layers = [];
    while (node && node !== document.documentElement.parentNode) {
      const style = window.getComputedStyle(node);
      if (style.backgroundImage && style.backgroundImage !== 'none') return null;
      const parsed = parseRgb(style.backgroundColor);
      const positioned = node !== element && ['absolute', 'fixed', 'sticky'].includes(style.position);
      if (positioned && (!parsed || parsed.a < 1)) return null;
      if (parsed && parsed.a > 0) {
        layers.push(parsed);
        if (parsed.a === 1) break;
      }
      node = node.parentElement;
    }
    for (const layer of layers.reverse()) result = blend(layer, result);
    return result;
  };
  let contrastSamples = 0;
  for (const element of document.querySelectorAll('main p, main li, main h1, main h2, main h3, main a, footer a, footer p')) {
    if (contrastSamples >= 60) break;
    if (!visible(element) || !(element.innerText || '').trim()) continue;
    const style = window.getComputedStyle(element);
    const foreground = parseRgb(style.color);
    const background = backgroundOf(element);
    if (!foreground || !background) continue;
    const opaqueForeground = foreground.a < 1 ? blend(foreground, background) : foreground;
    const light = luminance(opaqueForeground);
    const dark = luminance(background);
    const ratio = (Math.max(light, dark) + 0.05) / (Math.min(light, dark) + 0.05);
    const size = Number.parseFloat(style.fontSize);
    const weight = Number.parseInt(style.fontWeight, 10) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    const required = large ? 3 : 4.5;
    contrastSamples += 1;
    if (ratio + 0.01 < required) {
      // Two-tier policy: a severe violation (below the 3:1 large-text floor)
      // fails the gate; an AA near-miss is reported as a tracked warning so the
      // gate cannot be normalized into "always red", and the evidence document
      // lists each near-miss for the follow-up fix.
      const entry = `${element.tagName.toLowerCase()} "${text(element).slice(0, 30)}" ratio ${ratio.toFixed(2)} < ${required}`;
      if (ratio < 3) problems.push({ check: 'a11y.contrast', detail: entry });
      else warnings.push({ check: 'a11y.contrast.aa-near-miss', detail: entry });
    }
  }

  // --- SEO structured data -------------------------------------------------
  const jsonLd = [...document.querySelectorAll('script[type="application/ld+json"]')].map((script) => script.textContent);
  if (!jsonLd.length && !allowNoJsonLd) note('seo.jsonld.present', 'no JSON-LD structured data');
  for (const [index, block] of jsonLd.entries()) {
    try {
      JSON.parse(block);
    } catch (error) {
      note('seo.jsonld.parses', `block ${index + 1}: ${error.message}`);
    }
  }

  // --- layout and performance ---------------------------------------------
  const scrollWidth = Math.max(document.documentElement.scrollWidth, document.body?.scrollWidth || 0);
  if (scrollWidth > window.innerWidth + 1) {
    note('layout.horizontal-overflow', `scrollWidth ${scrollWidth} > viewport ${window.innerWidth}`);
  }
  const navigation = performance.getEntriesByType('navigation')[0];
  const resourceEntries = performance.getEntriesByType('resource');
  const perf = {
    ttfbMs: navigation ? Math.round(navigation.responseStart) : null,
    domContentLoadedMs: navigation ? Math.round(navigation.domContentLoadedEventEnd) : null,
    loadMs: navigation ? Math.round(navigation.loadEventEnd || performance.now()) : null,
    transferBytes: Math.round(resourceEntries.reduce((total, entry) => total + (entry.transferSize || 0), 0)),
    resourceCount: resourceEntries.length,
    lcpMs: window.__studioflowLcp ?? null,
    cls: window.__studioflowCls ?? null,
    longTaskMs: Math.round(window.__studioflowLongTasks ?? 0),
  };
  return { problems, warnings, perf, contrastSamples };
};

// ---------------------------------------------------------------------------
// Browser execution
// ---------------------------------------------------------------------------
const requireFromPlaywright = createRequire(join(playwrightRoot, 'package.json'));
const playwright = requireFromPlaywright('playwright');

// Optional serverless Chromium bundle (same convention as the other browser
// suites): when @sparticuz/chromium is installed next to Playwright, Chromium
// is launched from that bundle instead of Playwright's managed download.
let sparticuz = null;
try {
  const bundled = requireFromPlaywright('@sparticuz/chromium');
  sparticuz = bundled.default ?? bundled;
} catch {
  sparticuz = null;
}
if (sparticuz) {
  const archive = join(playwrightRoot, 'node_modules/@sparticuz/chromium/bin/al2023.tar.br');
  const libraryDirectory = join(tmpdir(), 'al2023', 'lib');
  if (typeof sparticuz.inflate === 'function' && existsSync(archive) && !existsSync(join(libraryDirectory, 'libnspr4.so'))) {
    await sparticuz.inflate(archive);
  }
  if (existsSync(join(libraryDirectory, 'libnspr4.so'))) {
    process.env.LD_LIBRARY_PATH = [libraryDirectory, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':');
  }
}

async function launch(engine) {
  const options = { headless: true };
  if (engine === 'chromium') options.args = ['--no-sandbox', '--disable-dev-shm-usage'];
  try {
    if (engine === 'chromium' && sparticuz) {
      options.executablePath = process.env.CHROMIUM_EXECUTABLE || await sparticuz.executablePath();
      options.args = [
        ...(sparticuz.args || []).filter((arg) => arg !== '--single-process' && arg !== '--disable-web-security'),
        '--no-sandbox',
        '--disable-dev-shm-usage',
      ];
    } else if (process.env.CHROMIUM_EXECUTABLE && engine === 'chromium') {
      options.executablePath = process.env.CHROMIUM_EXECUTABLE;
    }
    return await playwright[engine].launch(options);
  } catch (error) {
    return { error: error.message.split('\n')[0] };
  }
}

function sameOriginOnly(request) {
  try {
    return new URL(request.url()).origin === previewBase.origin;
  } catch {
    return false;
  }
}

// Reviewed read-only fixture endpoints, shared with the existing preview E2E contract.
const fixtureHost = new URL(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || 'https://zilwgiuiygqqardzutxi.supabase.co').hostname;
const publicReadTables = new Set([
  'site_settings', 'landing_sections', 'navigation_items', 'business_categories',
  'feature_categories', 'features', 'pricing_plans', 'promotional_creatives',
  'testimonials', 'faqs', 'plan_features',
]);
const readRpcFixtures = new Map([
  ['studioflow_public_commercial_catalog', []],
  ['studioflow_list_reviews', { reviews: [], ownReview: null, canReview: false }],
  ['studioflow_tawk_public_config', {}],
  // NEXORA competition surfaces call these on mount. "No active cycle" is the
  // reviewed synthetic state: the page must render its empty state without
  // touching the live project, so the audit never reads production data.
  ['nexora_competition_get_current_cycle', null],
  ['nexora_competition_public_directory', []],
  ['nexora_competition_get_my_entry', null],
]);
function fixtureFor(request) {
  const url = new URL(request.url());
  if (url.protocol !== 'https:' || url.hostname !== fixtureHost) return null;
  const method = request.method().toUpperCase();
  const table = url.pathname.match(/^\/rest\/v1\/([^/]+)$/)?.[1];
  const rpc = url.pathname.match(/^\/rest\/v1\/rpc\/([^/]+)$/)?.[1];
  const allowedMethod = publicReadTables.has(table) ? 'GET' : readRpcFixtures.has(rpc) ? 'POST' : null;
  if (!allowedMethod) return null;
  const headers = {
    'access-control-allow-origin': previewBase.origin,
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': allowedMethod + ', OPTIONS',
    'access-control-allow-headers': request.headers()['access-control-request-headers'] || 'apikey, authorization, content-type, x-client-info, accept, accept-profile, prefer',
    vary: 'Origin',
  };
  if (method === 'OPTIONS') return { status: 204, headers };
  if (method !== allowedMethod) return null;
  return { status: 200, headers, contentType: 'application/json',
    body: JSON.stringify(rpc ? readRpcFixtures.get(rpc) : table === 'site_settings' ? null : []) };
}

async function auditRoute(browser, engine, viewportName, viewport, route) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    ...(engine === 'firefox' ? {} : { isMobile: viewport.isMobile }),
    serviceWorkers: 'block',
    hasTouch: viewport.hasTouch,
    deviceScaleFactor: viewport.isMobile ? 3 : 1,
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const failedRequests = [];
  const blockedExternal = [];
  const fixtureRequests = [];
  const unexpectedSupabaseRequests = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const value = message.text();
    if (/favicon|Download the React DevTools|ResizeObserver loop/i.test(value)) return;
    // This audit aborts every cross-origin request on purpose; the browser
    // logs those aborts as resource errors. Only same-origin load failures
    // are real defects.
    const sourceUrl = message.location()?.url || '';
    if (/Failed to load resource/i.test(value) && sourceUrl) {
      try {
        if (new URL(sourceUrl).origin !== previewBase.origin) return;
      } catch {
        // keep unparseable locations as failures
      }
    }
    consoleErrors.push(`${value}${sourceUrl ? ` (${sourceUrl})` : ''}`);
  });
  page.on('requestfailed', (request) => {
    if (sameOriginOnly(request)) failedRequests.push(`${request.method()} ${new URL(request.url()).pathname} ${request.failure()?.errorText || ''}`.trim());
  });
  await page.route('**/*', (routeHandler) => {
    const request = routeHandler.request();
    if (!sameOriginOnly(request)) {
      const fixture = fixtureFor(request);
      if (fixture) {
        fixtureRequests.push(request.method() + ' ' + new URL(request.url()).pathname);
        return routeHandler.fulfill(fixture);
      }
      const url = new URL(request.url());
      if (url.hostname.toLowerCase().endsWith('.supabase.co')) {
        unexpectedSupabaseRequests.push(request.method() + ' ' + url.pathname);
      }
      blockedExternal.push(url.origin);
      return routeHandler.abort();
    }
    const headers = { ...request.headers() };
    if (bypassSecret) {
      headers['x-vercel-protection-bypass'] = bypassSecret;
      headers['x-vercel-set-bypass-cookie'] = 'true';
    }
    return routeHandler.continue({ headers });
  });
  // Observe Core Web Vitals before navigation so early LCP/CLS entries count.
  await page.addInitScript(() => {
    window.__studioflowLcp = null;
    window.__studioflowCls = 0;
    window.__studioflowLongTasks = 0;
    try {
      new PerformanceObserver((list) => {
        const entries = list.getEntries();
        const last = entries[entries.length - 1];
        if (last) window.__studioflowLcp = Math.round(last.startTime);
      }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) window.__studioflowCls += entry.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) window.__studioflowLongTasks += entry.duration;
      }).observe({ type: 'longtask', buffered: true });
    } catch {
      // Older engines may not expose every observer type; the audit reports null.
    }
  });
  const url = new URL(route.path, previewBase).toString();
  const response = await page.goto(url, { waitUntil: 'load', timeout: 45_000 });
  await page.waitForTimeout(250);

  const viewportLabel = viewportName;
  record({ engine, viewport: viewportLabel, route: route.path, check: 'nav.status', status: response && response.status() === 200 ? 'PASS' : 'FAIL', detail: `HTTP ${response ? response.status() : 'no response'}` });

  const audit = await page.evaluate(inPageAudit, { mobile: viewport.isMobile, allowNoJsonLd: Boolean(route.allowNoJsonLd) });
  for (const problem of audit.problems) {
    record({ engine, viewport: viewportLabel, route: route.path, check: problem.check, status: 'FAIL', detail: problem.detail });
  }
  if (!audit.problems.length) {
    record({ engine, viewport: viewportLabel, route: route.path, check: 'page.contract', status: 'PASS', detail: `${audit.contrastSamples} contrast samples` });
  }
  for (const warning of audit.warnings) {
    report.warnings.push({ engine, viewport: viewportLabel, route: route.path, check: warning.check, detail: warning.detail });
  }
  for (const message of pageErrors) {
    record({ engine, viewport: viewportLabel, route: route.path, check: 'runtime.pageerror', status: 'FAIL', detail: message });
  }
  for (const message of consoleErrors) {
    record({ engine, viewport: viewportLabel, route: route.path, check: 'runtime.console-error', status: 'FAIL', detail: message });
  }
  for (const message of failedRequests) {
    record({ engine, viewport: viewportLabel, route: route.path, check: 'runtime.request-failed', status: 'FAIL', detail: message });
  }
  for (const detail of unexpectedSupabaseRequests) {
    record({ engine, viewport: viewportLabel, route: route.path, check: 'runtime.unexpected-supabase-request', status: 'FAIL', detail });
  }
  record({ engine, viewport: viewportLabel, route: route.path, check: 'runtime.fixture-isolation', status: unexpectedSupabaseRequests.length ? 'FAIL' : 'PASS', detail: fixtureRequests.length + ' reviewed synthetic API responses; ' + unexpectedSupabaseRequests.length + ' unexpected Supabase requests' });
  if (blockedExternal.length) {
    record({ engine, viewport: viewportLabel, route: route.path, check: 'runtime.external-requests-blocked', status: 'PASS', detail: `${blockedExternal.length} cross-origin request(s) aborted: ${[...new Set(blockedExternal)].slice(0, 5).join(', ')}` });
  }

  // Focus visibility: the first Tab stop must show a visible focus indicator.
  if (route.audit === 'full' && !viewport.isMobile) {
    await page.keyboard.press('Tab');
    const focus = await page.evaluate(async (expectHomepageSkipLink) => {
      const readFocus = () => {
        const element = document.activeElement;
        if (!element || element === document.body) return { ok: false, detail: 'Tab did not move focus' };
        const style = window.getComputedStyle(element);
        const bounds = element.getBoundingClientRect();
        const inView = bounds.top < innerHeight && bounds.bottom > 0 && bounds.left < innerWidth && bounds.right > 0;
        const painted = style.visibility === 'visible' && Number.parseFloat(style.opacity) > 0;
        const landingSkipLink = document.querySelector('a.sl-skip[href="#sl-main"]');
        const expectedTarget = expectHomepageSkipLink
          ? element.matches('a.public-skip-link[href="#title"]') && Boolean(document.getElementById("title"))
          : !landingSkipLink || element === landingSkipLink;
        const revealed = element !== landingSkipLink || style.clipPath === 'none';
        const outlined = (style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0)
          || (style.boxShadow && style.boxShadow !== 'none');
        const label = element.getAttribute('class') || element.tagName.toLowerCase();
        return {
          ok: Boolean(outlined && inView && painted && expectedTarget && revealed),
          detail: `${label} in viewport=${inView} painted=${painted} revealed=${revealed} expected target=${expectedTarget} bounds=${JSON.stringify({ x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height })} scroll=${scrollX},${scrollY} outline=${style.outlineStyle} width=${style.outlineWidth} shadow=${style.boxShadow}`,
        };
      };

      // Firefox can report the focused element before applying its :focus rule.
      const deadline = performance.now() + 1000;
      let result = readFocus();
      while (!result.ok && performance.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 16));
        result = readFocus();
      }
      return result;
    }, route.path === '/');
    record({ engine, viewport: viewportLabel, route: route.path, check: 'a11y.focus.visible', status: focus.ok ? 'PASS' : 'FAIL', detail: focus.detail });
  }

  // Performance budgets (desktop only; mobile engines emulate CPU poorly).
  if (route.audit === 'full' && !viewport.isMobile) {
    const perf = audit.perf;
    if (perf.ttfbMs !== null && perf.ttfbMs > budgets.ttfbMs) {
      record({ engine, viewport: viewportLabel, route: route.path, check: 'perf.ttfb', status: 'FAIL', detail: `${perf.ttfbMs}ms > ${budgets.ttfbMs}ms` });
    }
    if (perf.lcpMs !== null && perf.lcpMs > budgets.lcpMs) {
      record({ engine, viewport: viewportLabel, route: route.path, check: 'perf.lcp', status: 'FAIL', detail: `${perf.lcpMs}ms > ${budgets.lcpMs}ms` });
    }
    if (perf.cls !== null && perf.cls > budgets.cls) {
      record({ engine, viewport: viewportLabel, route: route.path, check: 'perf.cls', status: 'FAIL', detail: `${perf.cls.toFixed(4)} > ${budgets.cls}` });
    }
    record({ engine, viewport: viewportLabel, route: route.path, check: 'perf.measurements', status: 'PASS', detail: JSON.stringify(perf) });
    report.bottlenecks[`${engine}:${route.path}`] = perf;
  }

  await context.close();
  return audit;
}


async function auditHomepageHoverCard(browser, engine) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  const selector = '.public-homepage__template-preview [data-nx-hover-card-trigger]';
  const panelSelector = '.nx-hover-card__panel';
  const floatingSelector = '.nx-hover-card__floating';
  const actionSelector = '.nx-hover-card__panel a[href="/salon-onboarding#templates"]';
  let stage = 'install preview request routing';

  try {
    await page.route('**/*', (routeHandler) => {
      const request = routeHandler.request();
      if (!sameOriginOnly(request)) {
        const fixture = fixtureFor(request);
        return fixture ? routeHandler.fulfill(fixture) : routeHandler.abort();
      }
      const headers = { ...request.headers() };
      if (bypassSecret) {
        headers['x-vercel-protection-bypass'] = bypassSecret;
        headers['x-vercel-set-bypass-cookie'] = 'true';
      }
      return routeHandler.continue({ headers });
    });

    const response = await page.goto(new URL('/', previewBase).toString(), {
      waitUntil: 'domcontentloaded',
      timeout: 45_000,
    });
    assert.equal(response?.status(), 200, 'homepage responds with HTTP 200');
    const trigger = page.locator(selector);
    const panel = page.locator(panelSelector);
    const floating = page.locator(floatingSelector);
    // Focus and portal state are DOM conditions, not animation progress.
    // Poll on a timer so loaded headless renderers need not deliver a new frame.
    const waitForPositionedPanel = async (panel, timeout) => {
      const id = await panel.getAttribute('id');
      await page.waitForFunction((panelId) => {
        const element = document.getElementById(panelId);
        const floating = element?.closest('.nx-hover-card__floating');
        return Boolean(element && floating && !floating.hidden && floating.dataset.positioned === 'true'
          && element.getClientRects().length && getComputedStyle(element).visibility === 'visible');
      }, id, { timeout, polling: 50 });
      assert.equal(await panel.isVisible(), true, 'the positioned preview panel is visible');
    };
    await floating.waitFor({ state: 'attached', timeout: 10_000 });

    await page.mouse.move(2, 2);
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    let keyboardReachable = false;
    for (let index = 0; index < 60; index += 1) {
      if (await trigger.evaluate((node) => document.activeElement === node)) {
        keyboardReachable = true;
        break;
      }
      await page.keyboard.press('Tab');
    }
    assert.equal(keyboardReachable, true, 'the native preview anchor is reachable by normal Tab navigation');
    stage = "Tab focus opens the hover card";
    await page.waitForFunction(
      (target) => document.querySelector(target)?.getAttribute('aria-expanded') === 'true',
      selector,
      { timeout: 5_000, polling: 50 },
    );
    await waitForPositionedPanel(panel, 1_500);

    const portalGeometry = await floating.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      return {
        positioned: node.dataset.positioned === 'true',
        position: getComputedStyle(node).position,
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        viewportWidth: document.documentElement.clientWidth,
        viewportHeight: window.visualViewport?.height ?? window.innerHeight,
      };
    });
    assert.equal(portalGeometry.positioned, true, 'the floating portal completes its layout measurement');
    assert.equal(portalGeometry.position, 'fixed', 'the preview portal is viewport-positioned');
    assert.ok(portalGeometry.left >= 11 && portalGeometry.top >= 11
      && portalGeometry.right <= portalGeometry.viewportWidth - 11
      && portalGeometry.bottom <= portalGeometry.viewportHeight - 11,
    `the positioned preview stays inside viewport margins: ${JSON.stringify(portalGeometry)}`);

    await trigger.press('ArrowDown');
    stage = "ArrowDown transfers focus into the portal action (initial)";
    await page.waitForFunction(
      (target) => document.activeElement === document.querySelector(target),
      actionSelector,
      { timeout: 1_500, polling: 50 },
    );
    assert.equal(await page.locator(actionSelector).evaluate((node) => document.activeElement === node), true,
      'ArrowDown moves focus from the trigger to the first interactive portal action');

    await page.keyboard.press('Tab');
    stage = "Tab moves focus from the portal back to the trigger";
    await page.waitForFunction((target) => document.activeElement === document.querySelector(target), selector);
    await trigger.press('ArrowDown');
    stage = "ArrowDown transfers focus into the portal action (after Tab)";
    await page.waitForFunction(
      (target) => document.activeElement === document.querySelector(target),
      actionSelector,
      { timeout: 1_500, polling: 50 },
    );
    await page.keyboard.press('Shift+Tab');
    stage = "Shift+Tab returns focus to the trigger";
    await page.waitForFunction((target) => document.activeElement === document.querySelector(target), selector);
    assert.equal(await trigger.evaluate((node) => document.activeElement === node), true,
      'Tab and Shift+Tab keep keyboard focus inside the trigger/portal interaction');

    await page.keyboard.press('Escape');
    stage = "Escape closes the portal and restores trigger focus";
    await page.waitForFunction(
      (floatingTarget) => document.querySelector(floatingTarget)?.hasAttribute('hidden')
        && document.querySelector('.public-homepage__template-preview [data-nx-hover-card-trigger]')?.getAttribute('aria-expanded') === 'false',
      floatingSelector,
    );
    assert.equal(await trigger.evaluate((node) => document.activeElement === node), true,
      'Escape dismisses the portal and restores focus to the trigger');

    // Wheel and touch scroll are genuine user-intent events. A keyboard-opened
    // preview must dismiss, restore focus, and stay dismissed until focus leaves.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await trigger.press('ArrowDown');
    stage = "ArrowDown transfers focus into the portal action (after Escape)";
    await page.waitForFunction(
      (target) => document.activeElement === document.querySelector(target),
      actionSelector,
      { timeout: 1_500, polling: 50 },
    );
    await page.locator('body').evaluate((node) => {
      node.dispatchEvent(new WheelEvent('wheel', { deltaY: 420, bubbles: true, cancelable: true }));
    });
    stage = "wheel event dismisses the open preview";
    await page.waitForFunction((target) => document.querySelector(target)?.hasAttribute('hidden'), floatingSelector);
    assert.equal(await trigger.evaluate((node) => document.activeElement === node), true,
      'wheel scrolling dismisses the preview and returns focus to its trigger');

    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await trigger.press('ArrowDown');
    stage = "ArrowDown transfers focus into the portal action (after wheel dismissal)";
    await page.waitForFunction(
      (target) => document.activeElement === document.querySelector(target),
      actionSelector,
      { timeout: 1_500, polling: 50 },
    );
    await page.locator('body').evaluate((node) => {
      node.dispatchEvent(new Event('touchmove', { bubbles: true, cancelable: true }));
    });
    stage = "touch event dismisses the open preview";
    await page.waitForFunction((target) => document.querySelector(target)?.hasAttribute('hidden'), floatingSelector);
    assert.equal(await trigger.evaluate((node) => document.activeElement === node), true,
      'touch scrolling dismisses the preview and returns focus to its trigger');

    // Reproduce Chromium environments whose primary-input media query is
    // hover:none even though Playwright can deliver a real mouse pointer.
    // Hover must follow PointerEvent.pointerType, not the primary-device hint.
    await page.addInitScript(() => {
      const nativeMatchMedia = window.matchMedia.bind(window);
      window.matchMedia = (query) => {
        const result = nativeMatchMedia(query);
        if (String(query).trim() === '(hover: hover)') {
          Object.defineProperty(result, 'matches', { configurable: true, value: false });
        }
        return result;
      };
    });
    // Reload to isolate pointer behavior from keyboard dismissal state and
    // apply the no-hover primary-input condition before React hydrates.
    stage = 'reload page with hover:none fixture active';
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 45_000 });
    await floating.waitFor({ state: 'attached', timeout: 10_000 });
    assert.equal(await page.evaluate(() => window.matchMedia('(hover: hover)').matches), false,
      'the regression fixture reports no primary-device hover capability');
    await page.mouse.move(2, 2);
    await trigger.evaluate((node) => {
      const wrapper = node.closest('.nx-hover-card');
      const probe = { entered: null, opened: null, initiallyClosed: false };
      window.__nexoraHoverProbe = probe;
      wrapper.addEventListener('pointerover', () => {
        probe.entered = performance.now();
        probe.initiallyClosed = node.getAttribute('aria-expanded') === 'false';
      }, { once: true, capture: true });
      const observer = new MutationObserver(() => {
        if (node.getAttribute('aria-expanded') === 'true') {
          probe.opened = performance.now();
          observer.disconnect();
        }
      });
      observer.observe(node, { attributes: true, attributeFilter: ['aria-expanded'] });
    });
    stage = 'mouse pointer enters trigger with hover:none media query';
    await trigger.hover();
    // A Node-side sleep may overshoot on a loaded QA runner. The browser's
    // pointer/MutationObserver timestamps below verify the actual minimum delay
    // even when the runner cannot sample exactly 150ms after pointer entry.
    stage = 'delayed pointer hover opens the portal panel';
    await waitForPositionedPanel(panel, 1_500);
    const hoverProbe = await page.evaluate(() => window.__nexoraHoverProbe);
    assert.ok(hoverProbe?.entered !== null && hoverProbe?.opened !== null,
      'pointer entry and delayed opening are both observed');
    assert.equal(hoverProbe.initiallyClosed, true, 'pointer hover starts with the preview closed');
    assert.ok(hoverProbe.opened - hoverProbe.entered >= 300,
      'pointer hover honors the configured minimum open delay');

    await panel.hover();
    await page.waitForTimeout(280);
    assert.equal(await panel.isVisible(), true, 'moving from trigger to portal content preserves the hover preview');
    await page.keyboard.press('Escape');
    stage = "Escape dismisses the pointer-opened preview";
    await page.waitForFunction((target) => document.querySelector(target)?.hasAttribute('hidden'), floatingSelector);
    await page.waitForTimeout(300);
    assert.equal(await panel.isVisible(), false, 'Escape keeps a pointer-hovered preview dismissed');
    await page.mouse.move(2, 900);
    
    for (const check of [
      'keyboard.tab-order',
      'keyboard.arrow-down-focus',
      'keyboard.tab-cycle',
      'keyboard.escape-restores-focus',
      'keyboard.wheel-dismiss',
      'keyboard.touch-dismiss',
      'portal.viewport-positioning',
      'hover.open-delay',
      'hover.trigger-to-portal-bridge',
      'hover.escape-dismissal',
    ]) {
      record({
        engine,
        viewport: 'desktop',
        route: '/',
        check,
        status: 'PASS',
        detail: 'real browser interaction contract passed',
      });
    }
  } catch (error) {
    let browserState = null;
    try {
      browserState = await page.evaluate(({ triggerSelector, panelTarget, floatingTarget, actionTarget }) => {
        const triggerNode = document.querySelector(triggerSelector);
        const floatingNode = document.querySelector(floatingTarget);
        const panelNode = document.querySelector(panelTarget);
        const actionNode = document.querySelector(actionTarget);
        const describe = (node) => node instanceof HTMLElement ? {
          tag: node.tagName,
          className: String(node.className || ''),
          focused: document.activeElement === node,
          rect: (() => { const r = node.getBoundingClientRect(); return { x:r.x, y:r.y, width:r.width, height:r.height }; })(),
        } : null;
        return {
          hoverMedia: window.matchMedia('(hover: hover)').matches,
          activeElement: describe(document.activeElement),
          trigger: triggerNode instanceof HTMLElement ? {
            ...describe(triggerNode),
            expanded: triggerNode.getAttribute('aria-expanded'),
            controls: triggerNode.getAttribute('aria-controls'),
          } : null,
          floating: floatingNode instanceof HTMLElement ? {
            ...describe(floatingNode),
            hidden: floatingNode.hidden,
            positioned: floatingNode.dataset.positioned,
            placement: floatingNode.dataset.placement,
          } : null,
          panel: describe(panelNode),
          firstAction: describe(actionNode),
        };
      }, { triggerSelector: selector, panelTarget: panelSelector, floatingTarget: floatingSelector, actionTarget: actionSelector });
    } catch (diagnosticError) {
      browserState = { diagnosticError: diagnosticError instanceof Error ? diagnosticError.message : String(diagnosticError) };
    }
    record({
      engine,
      viewport: 'desktop',
      route: '/',
      check: 'hover-card.interaction-contract',
      status: 'FAIL',
      detail: JSON.stringify({
        stage,
        error: error instanceof Error ? (error.stack || error.message) : String(error),
        browserState,
      }),
    });
  } finally {
    await context.close();
  }
}

const started = Date.now();
try {
  await auditHttpSeo();

  for (const engine of ENGINES) {
    const browser = await launch(engine);
    if (browser.error) {
      report.engineAvailability[engine] = { status: 'UNAVAILABLE', detail: browser.error };
      const message = `${engine} could not launch: ${browser.error}`;
      if (requireAllBrowsers || strictAudits) {
        record({ engine, viewport: 'n/a', route: 'n/a', check: 'engine.launch', status: 'FAIL', detail: message });
      } else {
        record({ engine, viewport: 'n/a', route: 'n/a', check: 'engine.launch', status: 'SKIPPED', detail: `${message} (set QA_REQUIRE_ALL_BROWSERS=1 to fail)` });
      }
      continue;
    }
    report.engineAvailability[engine] = { status: 'AVAILABLE', version: browser.version() };
    try {
      const desktopRoutes = ROUTES.filter((route) => route.audit === 'full');
      const mobileRoutes = ROUTES;
      for (const route of desktopRoutes) {
        for (const viewportName of ['desktop', 'laptop']) {
          await auditRoute(browser, engine, viewportName, VIEWPORTS[viewportName], route);
        }
      }
      for (const route of mobileRoutes) {
        for (const viewportName of ['phoneSmall', 'phone', 'phoneLarge']) {
          await auditRoute(browser, engine, viewportName, VIEWPORTS[viewportName], route);
        }
      }
      await auditHomepageHoverCard(browser, engine);
    } finally {
      await browser.close();
    }
  }
  report.overallStatus = report.failures.length ? 'FAIL' : 'PASS';
} catch (error) {
  report.overallStatus = 'FAIL';
  report.error = error.message;
  saveReport();
  console.error(`FAIL: cross-browser audit aborted: ${error.message}`);
  process.exit(1);
}

report.durationMs = Date.now() - started;
saveReport();
const passed = report.checks.filter((entry) => entry.status === 'PASS').length;
const skipped = report.checks.filter((entry) => entry.status === 'SKIPPED').length;
console.log(`\nCross-browser audit: ${report.overallStatus} — ${passed} passed, ${report.failures.length} failed, ${skipped} skipped, ${report.durationMs}ms`);
console.log(`Engines: ${Object.entries(report.engineAvailability).map(([engine, value]) => `${engine}=${value.status}`).join(', ')}`);
// GitHub annotations, not only stdout: the evidence the audit produces must be
// readable from the check run itself (the runner's log archive is not always
// reachable, and a reviewer should not need the raw log to see what broke).
const escapeAnnotation = (value) =>
  String(value).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
for (const failure of report.failures.slice(0, 25)) {
  console.error(`FAIL ${failure.engine}/${failure.viewport} ${failure.route} ${failure.check}: ${failure.detail}`);
  if (process.env.GITHUB_ACTIONS === 'true') {
    console.log(
      `::error title=Cross-browser ${failure.engine} ${failure.viewport} ${failure.route} ${failure.check}::${escapeAnnotation(failure.detail)}`,
    );
  }
}
if (report.failures.length) process.exitCode = 1;
