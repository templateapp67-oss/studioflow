import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
const customerAppSource = readFileSync('src/lib/customerApp.ts', 'utf8');
const customerAppPublicPath = /export const CUSTOMER_APP_PUBLIC_PATH\s*=\s*(['"])([^'"]+)\1/.exec(customerAppSource)?.[2];
assert.ok(customerAppPublicPath, 'Customer App public route must be declared in customerApp.ts');
const CUSTOMER_APP_PUBLIC_PATH = customerAppPublicPath;

/**
 * Internal link and anchor integrity for the public marketing pages.
 *
 * The check runs against the prerendered documents, so it covers exactly what
 * a crawler sees: every internal link must point at a route that exists and
 * every same-page anchor must resolve to a rendered element id.
 */

const ROUTES = new Set(['/', '/about', '/faq', '/b2b-beauty-marketplace', '/salon-job-portal', '/growth-partner-network', '/reviews', '/pricing', '/why-nexora', '/salon-os', '/privacy', '/admin/demo-leads', CUSTOMER_APP_PUBLIC_PATH, '/login', '/index.html', '/salon-onboarding', '/salon-growth', '/growth-partner-rewards', '/partner-rewards']);

assert.ok(existsSync('dist/customer-app/index.html'), 'Customer App entry document must exist');
const DOCUMENTS = [
  { path: '/', file: 'dist/index.html' },
  { path: '/pricing', file: 'dist/pricing/index.html' },
  { path: '/why-nexora', file: 'dist/why-nexora/index.html' },
  { path: '/salon-os', file: 'dist/salon-os/index.html' },
  { path: '/privacy', file: 'dist/privacy/index.html' },
  { path: '/salon-onboarding', file: 'dist/salon-onboarding/index.html' },
  { path: '/salon-growth', file: 'dist/salon-growth/index.html' },
  { path: '/growth-partner-rewards', file: 'dist/growth-partner-rewards/index.html' },
  { path: '/partner-rewards', file: 'dist/partner-rewards/index.html' },
  { path: '/about', file: 'dist/about/index.html' },
  ...['/faq', '/b2b-beauty-marketplace', '/salon-job-portal', '/growth-partner-network', '/reviews'].map(path => ({ path, file: 'dist' + path + '/index.html' })),
  ...readdirSync('dist/template-pages').filter((name) => name.endsWith('.html')).map((name) => ({ path: '/template-pages/' + name, file: 'dist/template-pages/' + name })),
];

/** Prerendered document that owns a route, used to resolve cross-page anchors. */
const DOCUMENT_BY_ROUTE = new Map(DOCUMENTS.map((document) => [document.path, document.file]));

for (const document of DOCUMENTS) {
  assert.ok(existsSync(document.file), `The prerendered document ${document.file} must exist`);
}

const idsOf = (html) => {
  const ids = new Set();
  for (const match of html.matchAll(/\sid="([^"]+)"/g)) ids.add(match[1]);
  return ids;
};

const linksOf = (html) =>
  Array.from(html.matchAll(/<a\b[^>]*\shref="([^"]*)"/g)).map((match) => match[1]);

let checkedLinks = 0;
let checkedAnchors = 0;

for (const document of DOCUMENTS) {
  const html = readFileSync(document.file, 'utf8');
  const ids = idsOf(html);
  const links = linksOf(html);

  assert.ok(links.length > 0, `${document.path} must contain links`);

  for (const href of links) {
    const value = href.trim();
    assert.ok(value.length > 0, `${document.path} contains a link without a destination`);
    assert.ok(value !== '#', `${document.path} contains a placeholder link`);
    assert.ok(!value.toLowerCase().startsWith('javascript:'), `${document.path} contains a javascript link`);
    if (value.toLowerCase().startsWith('mailto:')) {
      assert.ok(/^mailto:[^\s@?]+@[^\s@?.]+(?:\.[^\s@?.]+)+(?:\?.*)?$/i.test(value), `${document.path} contains a malformed mail link`);
      continue;
    }

    if (value.startsWith('http://') || value.startsWith('https://')) {
      // External links are allowed, but they must point at a real host.
      assert.ok(/^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(value), `${document.path} contains a malformed external link`);
      continue;
    }

    if (value.startsWith('#')) {
      const anchor = value.slice(1);
      if (!anchor) continue; // a bare "#" is handled above
      assert.ok(ids.has(anchor), `${document.path} links to #${anchor}, which is not rendered on the page`);
      checkedAnchors += 1;
      continue;
    }

    const [path, hash] = value.split('#');
    const target = path.replace(/\/+$/, '') || '/';
    if (target.startsWith('/?')) {
      // A query on the public homepage is a real route of the application.
      continue;
    }
    assert.ok(
      ROUTES.has(target) ||
        target.startsWith('/templates/') ||
        target.startsWith('/template-pages/') ||
        target.startsWith('/login') ||
        existsSync('public' + target),
      `${document.path} links to ${target}, which is not a known route`,
    );
    if (target.startsWith('/template-pages/')) {
      assert.ok(DOCUMENT_BY_ROUTE.has(target), `${document.path} links to missing template document ${target}`);
    }
    if (hash) {
      // A cross-page anchor is only meaningful when the target page renders it.
      const targetFile = DOCUMENT_BY_ROUTE.get(target) ?? null;
      if (targetFile && existsSync(targetFile)) {
        assert.ok(
          idsOf(readFileSync(targetFile, 'utf8')).has(hash),
          `${document.path} links to ${target}#${hash}, which the target page does not render`,
        );
      }
    }
    checkedLinks += 1;
  }
}

// The customer app is a separately built app shell, so it has a destination
// contract without the marketing-page navigation and privacy-link requirements.
const customerAppShell = 'dist' + CUSTOMER_APP_PUBLIC_PATH + '/index.html';
assert.ok(existsSync(customerAppShell), 'The Customer App entry has a built document');
const customerAppHtml = readFileSync(customerAppShell, 'utf8');
assert.match(customerAppHtml, /<title>Nexora Customer App<\/title>/, 'Customer entry must serve its own app shell');
assert.match(customerAppHtml, /<div id="root"><\/div>/, 'Customer entry must expose the application mount');
assert.match(customerAppHtml, /<link rel="manifest" href="\/customer\.webmanifest"\s*\/?>/, 'Customer entry must use its dedicated PWA manifest');
assert.ok(existsSync('dist/customer.webmanifest'), 'Customer PWA manifest must exist in build output');
assert.ok(
  linksOf(readFileSync('dist/index.html', 'utf8')).includes(CUSTOMER_APP_PUBLIC_PATH),
  'The Customer App can be reached from the homepage',
);

/* The published privacy notice must be reachable from every public marketing page. */
const PRIVACY_NOTICE_PATH = '/privacy';
const MARKETING_DOCUMENTS = DOCUMENTS.filter((document) => !document.path.startsWith('/template-pages/'));
for (const document of MARKETING_DOCUMENTS) {
  const html = readFileSync(document.file, 'utf8');
  if (document.path !== PRIVACY_NOTICE_PATH) {
    assert.ok(
      linksOf(html).some((href) => href === PRIVACY_NOTICE_PATH),
      `${document.path} must link the published privacy notice (${PRIVACY_NOTICE_PATH})`,
    );
  }
  assert.ok(
    !/Privacy Policy[\s\S]{0,240}?Not published yet/.test(html),
    `${document.path} must not claim the published privacy notice is unpublished`,
  );
}

/* Every public marketing/template document must be reachable from the public homepage. */
const routeGraph = new Map(DOCUMENTS.map((document) => [document.path, new Set()]));
for (const document of DOCUMENTS) {
  const html = readFileSync(document.file, 'utf8');
  for (const href of linksOf(html)) {
    if (!href.startsWith('/')) continue;
    let target;
    try {
      target = new URL(href, 'https://nexorasalon.online').pathname;
      if (target.length > 1 && target.endsWith('/')) target = target.slice(0, -1);
    } catch { continue; }
    if (routeGraph.has(target)) routeGraph.get(document.path).add(target);
  }
}
const reachable = new Set(['/']);
const pending = ['/'];
while (pending.length) {
  const current = pending.shift();
  for (const target of routeGraph.get(current) ?? []) {
    if (!reachable.has(target)) { reachable.add(target); pending.push(target); }
  }
}
for (const document of DOCUMENTS) {
  assert.ok(reachable.has(document.path), document.path + ' is reachable from the homepage and is not an orphan page');
}

/* The demo dialog and the plan hand-off must only use real destinations. */
const demoProvider = readFileSync('src/components/nexora-pricing/DemoProvider.tsx', 'utf8');
assert.ok(demoProvider.includes("postLeadToServerRoute('/api/nexora-demo-lead'"), 'The demo form posts to the real lead route');
assert.ok(demoProvider.includes('href="/privacy"'), 'The demo form links to the published privacy notice');

/* The notice itself must describe every public form that stores details. */
const privacyNoticePage = readFileSync('src/components/nexora-landing/NexoraPrivacyNoticePage.tsx', 'utf8');
// JSX copy wraps across lines, so compare on collapsed whitespace.
const privacyNoticeCopy = privacyNoticePage.replace(/\s+/g, ' ');
for (const disclosure of ['demo request form', 'Partner Rewards competition entries', 'public NEXORA Jaipur salon directory']) {
  assert.ok(privacyNoticeCopy.includes(disclosure), `The privacy notice must disclose "${disclosure}"`);
}
assert.ok(
  privacyNoticePage.includes('NEXORA_PRIVACY_NOTICE_VERSION'),
  'The privacy notice must stamp the version it was published with',
);

/* The notice version is stamped on every stored lead, so all four copies must agree. */
const noticeVersion = /NEXORA_PRIVACY_NOTICE_VERSION = '([^']+)'/.exec(
  readFileSync('src/lib/nexoraPrivacyNotice.ts', 'utf8'),
);
assert.ok(noticeVersion, 'The privacy notice version constant must exist');
const versionCopies = [
  ['server/nexoraDemoLead.ts', /const PRIVACY_NOTICE_VERSION = '([^']+)'/.exec(readFileSync('server/nexoraDemoLead.ts', 'utf8'))],
  ['supabase/functions/submit-landing-lead/index.ts', /'PRIVACY_NOTICE_VERSION'\) \|\| '([^']+)'/.exec(readFileSync('supabase/functions/submit-landing-lead/index.ts', 'utf8'))],
  ['.env.example', /PRIVACY_NOTICE_VERSION=([^\s]+)/.exec(readFileSync('.env.example', 'utf8'))],
];
for (const [file, match] of versionCopies) {
  assert.ok(match, `${file} must declare the privacy notice version`);
  assert.equal(
    match[1],
    noticeVersion[1],
    `${file} stamps privacy notice ${match[1]} but the published notice is ${noticeVersion[1]}`,
  );
}

const partnerRewardsPage = readFileSync('src/components/nexora-landing/NexoraPartnerRewardsPage.tsx', 'utf8');
assert.ok(
  partnerRewardsPage.includes('href="#npa-rules"'),
  'The competition consent must point at the rules rendered on the same page',
);
assert.ok(
  partnerRewardsPage.includes('href="/privacy"'),
  'The competition registration form must link the published privacy notice',
);

const pricingPage = readFileSync('src/components/nexora-landing/NexoraPricingLandingPage.tsx', 'utf8');
for (const route of ['/login?auth=signup', '/login', '/salon-os', '/privacy']) {
  assert.ok(pricingPage.includes(route), `The pricing page links to ${route}`);
}

/* The router must keep every public marketing route outside the owner app. */
const router = readFileSync('src/AppRouter.tsx', 'utf8');
for (const route of ['/about', '/salon-os', '/pricing', '/privacy', '/admin/demo-leads']) {
  assert.ok(router.includes(`'${route}'`), `The router serves ${route}`);
}

console.log(
  `PASS: ${checkedLinks} internal links and ${checkedAnchors} in-page anchors across ${DOCUMENTS.length} prerendered documents resolve to real routes and rendered ids; no placeholder, empty or javascript link exists.`,
);
