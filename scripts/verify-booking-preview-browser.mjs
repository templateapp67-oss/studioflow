// Isolated browser verification of all 16 public templates and the directory.
// Only first-party GETs reach the selected Preview deployment. Catalogue,
// availability and payment-capability reads are synthetic fixtures; all
// app/backend writes and external traffic are intercepted. No real appointment
// or payment is made.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const toolsRoot = process.env.PLAYWRIGHT_PACKAGE_ROOT;
const previewUrl = (process.env.PREVIEW_URL || '').trim();
const strictAudits = process.env.STUDIOFLOW_REQUIRE_BROWSER_AUDITS === '1';
const missingPrerequisites = [
  ...(!toolsRoot || !existsSync(join(toolsRoot, 'node_modules/playwright/package.json')) ? ['PLAYWRIGHT_PACKAGE_ROOT (pinned Playwright package)'] : []),
  ...(!previewUrl ? ['PREVIEW_URL'] : []),
];
if (missingPrerequisites.length) {
  const message = `booking browser audit requires ${missingPrerequisites.join(', ')}.`;
  if (strictAudits) throw new Error(`Required audit configuration missing: ${message}`);
  console.log(`SKIPPED: ${message}`);
  process.exit(0);
}
const origin = new URL(previewUrl);
assert.equal(origin.username || origin.password, '', 'browser audit URL cannot contain credentials');
const local = process.env.STUDIOFLOW_BOOKING_BROWSER_LOCAL === '1';
if (local) {
  assert.ok(['http:', 'https:'].includes(origin.protocol), 'local browser audit requires HTTP or HTTPS');
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname), 'local browser audit requires a loopback host');
} else {
  assert.equal(origin.protocol, 'https:', 'browser audit requires an HTTPS Preview deployment');
  assert.equal(origin.port, '', 'hosted Preview must use the default HTTPS port');
  assert.ok(/(?:^|\.)vercel\.app$/i.test(origin.hostname) || ((process.env.STUDIOFLOW_CLOUDFLARE_AUDIT === '1' || process.env.STUDIOFLOW_RENDER_AUDIT === '1') && origin.hostname === 'nexorasalon.online'), 'browser audit is restricted to approved preview hosts');
}
const base = origin.origin;
const supabaseHost = new URL(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || 'https://zilwgiuiygqqardzutxi.supabase.co').hostname.toLowerCase();
const require = createRequire(resolve(toolsRoot, 'package.json'));
const playwright = require('playwright');
const engine = process.env.QA_BROWSER || 'chromium';
assert.ok(['chromium', 'firefox', 'webkit'].includes(engine), 'unsupported QA_BROWSER');
const browserType = playwright[engine];
let packagedChromium;
try { packagedChromium = require('@sparticuz/chromium'); } catch { /* CI uses Playwright-managed Chromium. */ }
packagedChromium = packagedChromium?.default ?? packagedChromium;
const launch = { headless: true };
if (engine === 'chromium' && packagedChromium) {
  launch.args = packagedChromium.args.filter(arg => arg !== '--single-process');
  launch.executablePath = process.env.CHROMIUM_EXECUTABLE || await packagedChromium.executablePath();
} else if (engine === 'chromium' && process.env.CHROMIUM_EXECUTABLE) {
  launch.executablePath = process.env.CHROMIUM_EXECUTABLE;
}
const bypass = (process.env.VERCEL_AUTOMATION_BYPASS_SECRET || '').trim();
const selectors = {
  hair_salon: /^Book Haircut$/i,
  // The barber hero's actual primary action is labelled "Book Appointment".
  // Keep the selector tied to that CTA rather than another incidental "Book" control.
  barber: /^Book Appointment$/i,
  beauty_parlour: /^Request Appointment$/i,
  nail_studio: /^Request Appointment$/i,
  unisex_salon: /^Book Now$/i,
  mens_hair_studio: /^Book Now$/i,
  hair_spa: /^Book Hair Spa$/i,
  makeup_studio: /^Book$/i,
  bridal_lounge: /^Book Royal Rajputana Bridal/i,
  hair_coloring: /^Book this$/i,
  massage_wellness: /^Book Abhyanga/i,
  lash_brow: /^Book Classic 1:1 Natural Full Set/i,
  ayurvedic_spa: /^Book this ritual$/i,
  aurelia_beauty_parlour: /^Book Signature Cut & Finish$/i,
};
const expectedIds = [...Object.keys(selectors), 'skincare_clinic', 'tattoo_studio'].sort();
const fixtureSalon = {
  slug: 'browser-fixture-salon',
  content: {
    profile: { businessName: 'Synthetic Published Salon', businessType: 'hair_salon', city: 'Jaipur', address: 'Fixture address', coverImageUrl: '/favicon.svg' },
    services: [{ id: 'cut', name: 'Synthetic Haircut', price: 249, durationMinutes: 30, category: 'Hair' }],
    stylists: [{ id: 'stylist', name: 'Synthetic Stylist', role: 'Stylist' }],
  },
};
const jaipurServiceId = 'vijay-full-face-threading';
const jaipurSalon = {
  slug: 'vijaysalojaipur',
  content: {
    profile: { businessName: 'NEXORA SALON', businessType: 'beauty_parlour', city: 'Jaipur', address: 'Jhotwara, Jaipur', coverImageUrl: '/favicon.svg' },
    // Deliberate duplicate ID with conflicting values: the first published row is canonical.
    services: [
      { id: jaipurServiceId, name: 'Full Face Organic Threading & Brow Shaping', price: 250, durationMinutes: 25, category: 'Threading & Waxing' },
      { id: jaipurServiceId, name: 'Full Face Organic Threading & Brow Shaping', price: 999, durationMinutes: 60, category: 'Threading & Waxing' },
    ],
    stylists: [{ id: 'jaipur-stylist', name: 'Jaipur Stylist', role: 'Beauty Stylist', status: 'Available', assignedServices: [jaipurServiceId] }],
  },
};
let failNextJaipurSpecialistFetch = false;
let failNextJaipurSlotFetch = false;
let emptyJaipurStylistSlots = false;
const jaipurSlotFixtureRequests = [];
const jaipurSlots = [
  ['17:30', '05:30 PM'], ['18:00', '06:00 PM'], ['18:30', '06:30 PM'],
  ['19:00', '07:00 PM'], ['19:30', '07:30 PM'],
].map(([time, label]) => ({ time, label, available: true, stylistId: 'jaipur-stylist' }));
const fixtureCatalog = JSON.stringify({
  salons: [fixtureSalon, jaipurSalon],
  templates: expectedIds.map(id => ({ id, title: id, shortName: id, tagline: 'Synthetic template', coverImageUrl: '/favicon.svg' })),
});
const tomorrow = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(Date.now() + 86400000));

const browser = await browserType.launch(launch);
let diagnosticPage = null;
let auditStage = 'browser setup';
let auditTemplate = null;
let pageErrors = [];
let consoleErrors = [];
let failedRequests = [];
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  // HTTP routing does not intercept WebSockets. Never connect realtime or
  // other sockets to a backend during this synthetic verification.
  await context.routeWebSocket(/.*/, socket => socket.close());
  const deniedWrites = [];
  const supabaseCalls = [];
  const slotRpcDiagnostics = [];
  let directoryPhase = false;
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
  };
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method().toUpperCase();
    if (url.origin === base) {
      if (method === 'GET' || method === 'HEAD') {
        const headers = { ...request.headers() };
        if (bypass) {
          headers['x-vercel-protection-bypass'] = bypass;
          headers['x-vercel-set-bypass-cookie'] = 'true';
        }
        return route.continue({ headers });
      }
      // Vercel's same-origin telemetry is not application data. Stub it too.
      if (method === 'POST' && /^\/_vercel\/(?:insights|speed-insights)(?:\/|$)/i.test(url.pathname)) {
        return route.fulfill({ status: 204, body: '' });
      }
      // The directory automatically asks for AI suggestions. Answer locally
      // for the synthetic guest/catalogue; never invoke the cost-bearing API.
      if (directoryPhase && method === 'POST' && url.pathname === '/api/ai-recommendations') {
        let body;
        try { body = request.postDataJSON(); } catch { body = null; }
        if (body && Object.keys(body).sort().join(',') === 'availableServices,bookingHistory,favorites'
          && Array.isArray(body.bookingHistory) && body.bookingHistory.length === 0
          && Array.isArray(body.favorites) && body.favorites.length === 0
          && Array.isArray(body.availableServices) && body.availableServices.every(service =>
            service.salonSlug === fixtureSalon.slug && service.serviceId === 'cut')) {
          return route.fulfill({ status: 200, contentType: 'application/json', body: '{"source":"fixture","recommendations":[]}' });
        }
      }
      deniedWrites.push(`${method} ${url.pathname}`);
      return route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"blocked by browser audit"}' });
    }
    if (url.hostname.toLowerCase() === supabaseHost) {
      supabaseCalls.push(`${method} ${url.pathname}`);
      if (method === 'POST' && /studioflow_(?:branch_)?android_slots|studioflow_(?:branch_)?booking_specialists|studioflow_(?:branch_)?specialists/.test(url.pathname)) {
        let rpcBody;
        try { rpcBody = request.postDataJSON(); } catch { rpcBody = null; }
        slotRpcDiagnostics.push({ path: url.pathname, body: rpcBody });
      }
      if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors, body: '' });
      if (directoryPhase && method === 'GET' && url.pathname === '/functions/v1/studioflow-payments') {
        return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"webCheckout":{"online":true,"venue":false,"mode":"test"}}' });
      }
      if (directoryPhase && method === 'GET' && url.pathname === '/rest/v1/rpc/studioflow_customer_catalog_gstins') {
        const requestedSlugs = url.searchParams.get('p_slugs') || '';
        assert.match(requestedSlugs, /browser-fixture-salon/, 'read-only GSTIN projection is scoped to the synthetic salon');
        return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{}' });
      }
      if (method === 'GET') return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '[]' });
      // The public catalogue RPC has no arguments. Mutating RPCs remain POST;
      // the optional GSTIN projection is handled above as a read-only GET.
      let body;
      try { body = request.postDataJSON(); } catch { body = null; }
      const objectBody = body && typeof body === 'object' && !Array.isArray(body);
      if (method === 'POST' && url.pathname === '/rest/v1/rpc/studioflow_customer_catalog'
        && objectBody && Object.keys(body).length === 0) {
        return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: fixtureCatalog });
      }
      if (directoryPhase && method === 'POST' && objectBody && [fixtureSalon.slug, jaipurSalon.slug].includes(body.p_slug)) {
        const jaipur = body.p_slug === jaipurSalon.slug;
        const serviceId = jaipur ? jaipurServiceId : 'cut';
        const stylistId = jaipur ? 'jaipur-stylist' : 'stylist';
        // SQL function is STABLE and reads only public reviews. Stub precisely
        // this read-only RPC for the synthetic salon; all review writes remain denied.
        if (url.pathname === '/rest/v1/rpc/studioflow_list_reviews' && Object.keys(body).length === 1) {
          return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"reviews":[]}' });
        }
        if (url.pathname === '/rest/v1/rpc/studioflow_public_branches' && Object.keys(body).length === 1) {
          return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '[]' });
        }
        if ((url.pathname === '/rest/v1/rpc/studioflow_booking_specialists' || url.pathname === '/rest/v1/rpc/studioflow_branch_specialists')
          && body.p_service_id === serviceId && body.p_slug === (jaipur ? jaipurSalon.slug : fixtureSalon.slug)
          && (url.pathname.endsWith('_branch_specialists') ? typeof body.p_branch === 'string' : Object.keys(body).sort().join(',') === 'p_service_id,p_slug')) {
          if (jaipur && failNextJaipurSpecialistFetch) {
            failNextJaipurSpecialistFetch = false;
            return route.fulfill({ status: 503, headers: cors, contentType: 'application/json', body: JSON.stringify({ code: '57014', message: 'Temporary specialist service failure', details: null, hint: null }) });
          }
          return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ published: true, specialistIds: [stylistId] }) });
        }
        if ((url.pathname === '/rest/v1/rpc/studioflow_android_slots' || url.pathname === '/rest/v1/rpc/studioflow_branch_android_slots')
          && body.p_slug === (jaipur ? jaipurSalon.slug : fixtureSalon.slug) && /^\d{4}-\d{2}-\d{2}$/.test(body.p_date)
          && ['any', stylistId].includes(body.p_stylist)
          && Array.isArray(body.p_services) && body.p_services.length === 1 && body.p_services[0] === serviceId
          && (url.pathname.endsWith('_branch_android_slots') ? typeof body.p_branch === 'string' : !Object.hasOwn(body, 'p_branch'))) {
          jaipurSlotFixtureRequests.push({ path: url.pathname, stylist: body.p_stylist, date: body.p_date, branch: body.p_branch || null });
          if (jaipur && failNextJaipurSlotFetch) {
            failNextJaipurSlotFetch = false;
            return route.fulfill({ status: 503, headers: cors, contentType: 'application/json', body: JSON.stringify({ code: '57014', message: 'Temporary availability service failure', details: null, hint: null }) });
          }
          // Keep the selected specialist empty until the UI exercises its fallback;
          // background Any-professional reads must not consume this fixture.
          if (jaipur && emptyJaipurStylistSlots && body.p_stylist === stylistId) {
            return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '[]' });
          }
          const rows = jaipur ? jaipurSlots.map(row => ({ ...row, stylistId })) : [{ time: '11:00', label: '11:00 AM', available: true, stylistId }];
          return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(rows) });
        }
      }
      deniedWrites.push(`${method} ${url.pathname}`);
      return route.fulfill({ status: 403, headers: cors, contentType: 'application/json', body: '{"error":"blocked by browser audit"}' });
    }
    // External images, widgets, analytics and payment endpoints cannot make
    // network requests. Flag attempted payment writes, even though blocked.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && /(?:^|\.)razorpay\.com$/i.test(url.hostname)) {
      deniedWrites.push(`${method} ${url.hostname}${url.pathname}`);
    }
    return route.abort('blockedbyclient');
  });
  const page = await context.newPage();
  diagnosticPage = page;
  page.setDefaultTimeout(30000);
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  page.on('requestfailed', request => failedRequests.push(`${request.method()} ${request.url()}: ${request.failure()?.errorText || 'request failed'}`));
  const allowedPaths = new Set(['/', '/?app=1', '/customer-app', '/customer-app?site=vijaysalojaipur', ...expectedIds.map(id => `/?template=${encodeURIComponent(id)}`)]);
  async function openPreview(path) {
    assert.ok(allowedPaths.has(path), 'only the fixed preview test paths are allowed');
    const target = new URL(path, base);
    assert.equal(target.origin, base, 'navigation cannot leave the validated Preview origin');
    // The origin and every path are explicitly allowlisted; the route guard
    // also blocks off-origin redirects and all first-party writes.
    // nosemgrep: javascript.playwright.security.audit.playwright-goto-injection.playwright-goto-injection
    return page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: 60000 });
  }
  auditStage = 'template library';
  const homepage = await openPreview('/');
  assert.equal(homepage?.status(), 200, 'homepage loads');
  // Wait for initial version reconciliation before leaving the homepage.
  await page.waitForLoadState('load');
  const templatesLink = page.locator('.hd-laneway .rail a[href="/salon-onboarding#templates"]');
  await templatesLink.click();
  await page.waitForURL(url => url.origin === base && url.pathname.replace(/\/$/, '') === '/salon-onboarding' && url.hash === '#templates');
  assert.equal(await page.locator('#templates article').count(), 16);
  await page.getByRole('button', { name: 'Search and filter templates' }).click();
  await page.locator('[data-nexora-template-library]').waitFor({ state: 'visible' });
  const ids = await page.locator('article[data-template-id]').evaluateAll(nodes => nodes.map(node => node.dataset.templateId));
  assert.deepEqual([...ids].sort(), expectedIds, 'all 16 known template cards are tested');

  // Exercise the actual shared 16-template preview modal (srcDoc iframe), not
  // only the direct storefront query route. Public salon preview content stays
  // in the iframe; customer app/auth entry points must leave it in a new tab.
  for (const id of expectedIds) {
    auditStage = 'template preview iframe';
    auditTemplate = id;
    const card = page.locator(`article[data-template-id="${id}"]`);
    const previewButton = card.locator('button[aria-label^="Open full preview of"]').first();
    await previewButton.waitFor({ state: 'visible' });
    await previewButton.click();

    const modal = page.locator('dialog[aria-labelledby="template-preview-title"]');
    await modal.waitFor({ state: 'visible' });
    const frameSelector = 'iframe[title*="live desktop preview"]';
    await modal.locator(frameSelector).waitFor({ state: 'attached' });
    const frame = page.frameLocator(frameSelector);
    const appCard = frame.locator('.app-install__card');
    if (id === 'mens_hair_studio') {
      // KeshKraft/Men's Hair Studio is the deliberately bespoke template:
      // it has a non-navigating account notice instead of the shared banner.
      await frame.getByRole('button', { name: 'Manage your customer account' }).waitFor({ state: 'visible' });
      await frame.getByRole('button', { name: 'Manage your customer account' }).click();
      const accountNotice = frame.getByRole('status');
      await accountNotice.waitFor({ state: 'visible' });
      assert.match(await accountNotice.innerText(), /Customer accounts are enabled on the published studio\. This preview does not create an account\./);
      assert.equal(await appCard.count(), 0, 'KeshKraft remains the documented bespoke no-banner template');
      await modal.getByRole('button', { name: 'Close template preview' }).click();
      await modal.waitFor({ state: 'hidden' });
      console.log('PASS mens_hair_studio: custom account CTA remains in the preview and never navigates the iframe');
      continue;
    }
    // Aurelia and all other shared-banner templates render asynchronously
    // inside the srcDoc portal. Wait for the actual banner, not an early count.
    await appCard.waitFor({ state: 'visible' });

    const appLinks = frame.locator('.app-install__actions > a');
    assert.equal(await appLinks.count(), 2, `${id}: customer app install and open links render`);
    for (const [index, expectedInstall] of [[0, true], [1, false]]) {
      const link = appLinks.nth(index);
      const href = new URL(await link.getAttribute('href'), base);
      assert.equal(href.origin, base, `${id}: app link stays on the current Preview origin`);
      assert.equal(href.pathname, '/customer-app', `${id}: app link uses the dedicated Customer App document`);
      assert.equal(href.searchParams.has('app'), false, `${id}: new links do not depend on the legacy query alias`);
      assert.equal(href.searchParams.get('install'), expectedInstall ? '1' : null, `${id}: install CTA alone opens the install guide`);
      assert.equal(await link.getAttribute('target'), '_blank', `${id}: app link must not navigate the template iframe`);
      assert.match(await link.getAttribute('rel') || '', /noopener/, `${id}: app link uses noopener`);
      assert.match(await link.getAttribute('rel') || '', /noreferrer/, `${id}: app link uses noreferrer`);
    }

    const announcementLink = frame.locator('.nexora-announcement a');
    if (await announcementLink.count()) {
      assert.equal(await announcementLink.first().getAttribute('target'), '_blank', `${id}: app announcement CTA opens outside preview iframe`);
      assert.match(await announcementLink.first().getAttribute('rel') || '', /noopener noreferrer/, `${id}: announcement CTA protects the opener`);
    }

    if (id === 'hair_salon') {
      directoryPhase = true;
      await page.setViewportSize({ width: 390, height: 844 });

      // The template renders inside a srcDoc iframe with noopener app links.
      // Verify target/rel/href on the real link above, then exercise the
      // validated same-origin destination in an isolated tab. This avoids
      // coupling the local loopback audit to Chromium's iframe popup event.
      const installHref = await appLinks.first().getAttribute('href');
      assert.ok(installHref, 'app install link has a destination');
      const installTarget = new URL(installHref, base);
      assert.equal(installTarget.origin, base, 'app install target stays on the current Preview origin');
      const appTab = await context.newPage();
      try {
        assert.equal(installTarget.pathname, '/customer-app', 'install route must use the dedicated app path');
        assert.equal(installTarget.searchParams.has('app'), false);
        assert.equal(installTarget.searchParams.get('install'), '1');
        // Fixed same-origin destination; do not navigate to the extracted href.
        // nosemgrep: javascript.playwright.security.audit.playwright-goto-injection.playwright-goto-injection
        const appResponse = await appTab.goto(new URL('/customer-app?install=1', base).href, { waitUntil: 'domcontentloaded', timeout: 60000 });
        assert.equal(appResponse?.status(), 200, 'customer app install route responds successfully');
        const appUrl = new URL(appTab.url());
        assert.equal(appUrl.origin, base, 'app install resolves to the first-party customer app route');
        assert.equal(appUrl.pathname, '/customer-app', 'app install opens the dedicated customer app');
        await appTab.locator('[aria-label="Customer app navigation"]').waitFor({ state: 'visible' });
        assert.equal(appUrl.searchParams.get('install'), '1', 'app install opens the install guide');
      } finally {
        await appTab.close();
      }

      const customerLogin = frame.locator('[data-testid="site-customer-login"]');
      if (await customerLogin.count()) {
        await customerLogin.first().waitFor({ state: 'visible' });
        const accountHref = new URL(await customerLogin.first().getAttribute('href'), base);
        assert.equal(accountHref.origin, base);
        assert.equal(accountHref.pathname, '/customer-app');
        assert.equal(accountHref.searchParams.get('auth'), 'signin');
        const accountTarget = new URL('/customer-app?auth=signin', base);
        const accountTab = await context.newPage();
        try {
          assert.equal(accountTarget.origin, base);
          // Fixed route on the validated origin, with network interception above.
          // nosemgrep: javascript.playwright.security.audit.playwright-goto-injection.playwright-goto-injection
          const accountResponse = await accountTab.goto(accountTarget.href, { waitUntil: 'domcontentloaded', timeout: 60000 });
          assert.equal(accountResponse?.status(), 200, 'customer auth route responds successfully');
          const accountUrl = new URL(accountTab.url());
          assert.equal(accountUrl.origin, base, 'customer login route stays on the first-party origin');
          assert.equal(accountUrl.pathname, '/customer-app', 'customer login uses the dedicated route');
          await accountTab.locator('[aria-label="Customer account"]').waitFor({ state: 'visible' });
          assert.equal(accountUrl.searchParams.get('auth'), 'signin', 'customer login opens sign-in');
        } finally {
          await accountTab.close();
        }
      }
      directoryPhase = false;
    }

    await modal.getByRole('button', { name: 'Close template preview' }).click();
    await modal.waitFor({ state: 'hidden' });
    console.log(`PASS ${id}: actual template preview iframe renders app banner and safe app-link targets`);
  }

  async function exerciseSharedPreview(id) {
    const modal = page.getByTestId('booking-modal');
    await modal.waitFor({ state: 'visible' });
    assert.match(await modal.innerText(), /Template demo.*No real slot, appointment or payment/i, `${id}: clear demo notice`);
    // Iron Ink passes the selected example time into this shared modal, so it
    // starts at the slot step after its initial render settles.
    if (id === 'tattoo_studio') {
      await modal.getByTestId('booking-date-input').waitFor({ state: 'visible' });
    } else {
      await modal.getByTestId('booking-next-datetime').click();
    }
    await modal.getByRole('button', { name: 'Tomorrow' }).click();
    const slot = modal.locator('[data-testid="booking-slot-btn"][data-slot-available="true"]').first();
    await slot.waitFor({ state: 'visible' });
    await slot.click();
    await modal.getByTestId('booking-next-guest').click();
    await modal.getByTestId('booking-guest-name').fill('Preview Guest');
    await modal.getByTestId('booking-guest-phone').fill('9876543210');
    assert.equal(await modal.getByTestId('booking-guest-email').count(), 0, `${id}: preview does not collect a receipt email`);
    await modal.getByTestId('booking-next-payment').click();
    const submit = modal.getByTestId('booking-pay-submit');
    assert.equal(await submit.isDisabled(), true, `${id}: payment is disabled`);
    assert.match(await submit.innerText(), /Demo preview.*no payment/i);
  }

  for (const id of ids) {
    auditStage = 'template demo booking journey';
    auditTemplate = id;
    const writeStart = deniedWrites.length;
    const requestStart = supabaseCalls.length;
    const errorStart = pageErrors.length;
    const response = await openPreview(`/?template=${encodeURIComponent(id)}`);
    assert.equal(response?.status(), 200, `${id}: direct template loads`);
    await page.locator('[data-template-preview-toolbar]').waitFor({ state: 'visible' });
    let scenario;
    if (id === 'skincare_clinic') {
      await page.getByText('Template preview: sample treatments, team profiles and images are not verified clinic information.').waitFor({ state: 'visible' });
      assert.match(await page.locator('body').innerText(), /Demo price/i);
      await page.getByRole('button', { name: 'Explore Initial Dermatology Consultation' }).first().click();
      assert.equal(await page.getByTestId('booking-modal').count(), 0, 'unverified clinic demo prices cannot create a booking');
      scenario = 'unverified clinic demo fails closed';
    } else if (id === 'tattoo_studio') {
      await page.locator('.ii-book-head').click();
      const actions = page.locator('.ii-booking-actions');
      await actions.waitFor({ state: 'visible' });
      await actions.getByRole('button', { name: /^CONTINUE$/i }).click();
      await actions.getByRole('button', { name: /^CONTINUE$/i }).click();
      await page.locator('input[type="date"]').first().fill(tomorrow);
      await page.getByText(/Template demo: example times only/i).waitFor({ state: 'visible' });
      const times = page.locator('select').first();
      await page.waitForFunction(() => {
        const select = document.querySelector('select');
        return select && [...select.options].some(option => option.value);
      });
      const values = await times.locator('option').evaluateAll(options => options.map(option => option.value).filter(Boolean));
      await times.selectOption(values[0]);
      await actions.getByRole('button', { name: /^CONTINUE$/i }).click();
      await page.locator('.ii-deposit-ack input').check();
      await actions.getByRole('button', { name: /CONTINUE DEMO/i }).click();
      await exerciseSharedPreview(id);
      scenario = 'tattoo example request and non-paying shared preview';
    } else {
      const bookingButton = (id === 'massage_wellness' ? page.locator('section[data-layout="services"]') : page)
        .getByRole('button', { name: selectors[id] }).first();
      if (id === 'massage_wellness') {
        // The Bodhi Tree service cards reveal on scroll. Bring the card clear
        // of the sticky preview headers and wait for the reveal and hit target
        // to settle before WebKit dispatches the real pointer click.
        await bookingButton.evaluate(button => button.scrollIntoView({ block: 'center', behavior: 'instant' }));
        const target = await bookingButton.elementHandle();
        try {
          await page.waitForFunction(button => {
            const card = button.closest('article');
            const { x, y, width, height } = button.getBoundingClientRect();
            const hit = document.elementFromPoint(x + width / 2, y + height / 2);
            return card && Number(getComputedStyle(card).opacity) >= 0.99 && hit && button.contains(hit);
          }, target);
        } finally {
          await target.dispose();
        }
      }
      await bookingButton.click();
      await exerciseSharedPreview(id);
      scenario = 'service, example slot and disabled payment';
    }
    assert.deepEqual(deniedWrites.slice(writeStart), [], `${id}: no app or backend writes were attempted`);
    const bookingRequests = supabaseCalls.slice(requestStart).filter(call =>
      /studioflow[-_]payments|studioflow_(?:branch_)?(?:available_slots|android_slots|mens_slots|booking_specialists|branch_specialists)|get_(?:branch_)?available_slots|create_(?:branch_)?booking/i.test(call));
    assert.deepEqual(bookingRequests, [], `${id}: no real booking availability, specialist or payment lookups`);
    assert.deepEqual(pageErrors.slice(errorStart), [], `${id}: no unhandled browser errors`);
    console.log(`PASS ${id}: ${scenario}; no booking lookup or write`);
  }
  // The directory is a separate path from the template preview. Its live-salon
  // flow is exercised only against the exact synthetic catalogue/slot fixtures.
  auditStage = 'synthetic customer-app directory and booking flow';
  auditTemplate = null;
  directoryPhase = true;
  await page.setViewportSize({ width: 390, height: 844 });
  const writeStart = deniedWrites.length;
  const requestStart = supabaseCalls.length;
  const errorStart = pageErrors.length;
  const directory = await openPreview('/customer-app');
  assert.equal(directory?.status(), 200, 'customer directory loads');
  const captureCustomerAppShell = () => page.evaluate(() => ({
    url: location.href,
    title: document.title,
    rootExists: Boolean(document.getElementById('root')),
    rootText: document.getElementById('root')?.innerText?.slice(0, 1800) || '',
    bodyText: document.body.innerText.slice(0, 2400),
    scripts: Array.from(document.querySelectorAll('script[type="module"]')).map(script => new URL(script.src, location.href).pathname),
  }));
  try {
    await page.getByRole('heading', { name: 'Book your next salon visit' }).waitFor({ state: 'visible' });
  } catch (error) {
    console.error('CUSTOMER_APP_RENDER_DIAGNOSTICS', JSON.stringify({
      responseStatus: directory?.status(), customerAppShell: await captureCustomerAppShell(), pageErrors: pageErrors.slice(errorStart), consoleErrors: [...new Set(consoleErrors)].slice(-20), failedRequests: failedRequests.filter(item => item.includes(base + '/assets/')).slice(-20),
    }));
    throw error;
  }
  await page.getByRole('heading', { name: 'Browse by service' }).waitFor({ state: 'visible' });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Customer home fits a 390px viewport');
  await page.getByText('Synthetic Published Salon', { exact: true }).first().waitFor({ state: 'visible' });
  await page.getByRole('button', { name: 'Book Style' }).first().click();
  const flow = page.getByRole('dialog');
  await flow.waitFor({ state: 'visible' });
  assert.match(await flow.innerText(), /Synthetic Haircut/, 'directory selects the synthetic service');
  await flow.getByRole('heading', { name: 'Choose a date' }).waitFor({ state: 'visible' });
  try {
    await flow.getByRole('button', { name: /11:00 AM/ }).waitFor({ state: 'visible', timeout: 12000 });
  } catch (error) {
    console.error('SYNTHETIC_SLOT_FIXTURE_DIAGNOSTICS', JSON.stringify({
      rpcCalls: slotRpcDiagnostics,
      supabaseCalls: supabaseCalls.slice(requestStart),
      modalText: (await flow.innerText()).slice(0, 3000),
    }));
    throw error;
  }
  await flow.getByRole('button', { name: /11:00 AM/ }).click();
  const syntheticContinue = flow.getByRole('button', { name: 'Continue →' });
  assert.equal(await syntheticContinue.evaluate(element => element.parentElement?.classList.contains('nx-star-border-wrap') || false), false,
    'booking Continue remains a native button without an animated canvas hit target');
  assert.equal(await syntheticContinue.evaluate(element => element.getBoundingClientRect().bottom <= innerHeight + 1), true,
    'booking Continue footer is reachable inside the viewport');
  await syntheticContinue.click();
  assert.match(await flow.innerText(), /Synthetic Haircut/);
  assert.match(await flow.innerText(), /BOOKING DETAILS/);
  assert.match(await flow.innerText(), /YOUR DETAILS/);
  assert.match(await flow.innerText(), /PAYMENT/);
  const razorpayOption = flow.getByRole('button', { name: 'Pay Advance' });
  assert.equal(await razorpayOption.isDisabled(), false, 'server-ready Razorpay option renders enabled in /customer-app checkout');
  assert.ok(supabaseCalls.slice(requestStart).includes('GET /functions/v1/studioflow-payments'), 'customer flow checks server-side Razorpay readiness');
  await flow.locator('input[autocomplete="name"]').fill('Browser Guest');
  await flow.locator('input[autocomplete="tel"]').fill('9000000000');
  await flow.getByRole('button', { name: 'Verify mobile & book' }).click();
  await flow.getByRole('button', { name: 'Send verification code' }).waitFor({ state: 'visible' });
  await flow.locator('input[autocomplete="name"]').waitFor({ state: 'visible' });
  await flow.locator('input[autocomplete="tel-national"]').waitFor({ state: 'visible' });
  assert.match(await flow.innerText(), /Only your name and mobile number are needed/i, 'guest booking explains the minimal identity requirements');
  assert.equal(await flow.locator('input[autocomplete="name"]').count(), 1, 'guest flow asks for one name field');
  assert.equal(await flow.locator('input[autocomplete="tel-national"]').count(), 1, 'guest flow asks for one mobile field');
  assert.equal(await flow.locator('input[type="password"], input[type="email"]').count(), 0, 'guest OTP flow does not ask for a password or email');
  assert.ok(supabaseCalls.slice(requestStart).includes('POST /rest/v1/rpc/studioflow_android_slots'), 'directory used the synthetic availability fixture');
  assert.ok(supabaseCalls.slice(requestStart).includes('GET /rest/v1/rpc/studioflow_customer_catalog_gstins'), 'customer GSTIN metadata uses a read-only GET RPC');
  assert.deepEqual(deniedWrites.slice(writeStart), [], 'directory guest path attempted no write');
  assert.deepEqual(pageErrors.slice(errorStart), [], 'directory reports no unhandled browser errors');
  assert.deepEqual(deniedWrites, []);

  // Exact regression fixture for the live vijaysalojaipur booking path. It contains
  // one 25-minute ₹250 service plus a duplicate record with the same ID but a
  // conflicting price/duration, so the test catches accidental double counting.
  for (const viewport of [{ width: 1440, height: 960 }, { width: 390, height: 844 }]) {
    auditStage = `vijaysalojaipur Book Appointment Step 2 (${viewport.width}x${viewport.height})`;
    auditTemplate = 'vijaysalojaipur';
    await page.setViewportSize(viewport);
    const targetErrors = pageErrors.length;
    const targetResponse = await openPreview('/customer-app?site=vijaysalojaipur');
    assert.equal(targetResponse?.status(), 200, 'Jaipur customer-app deep link responds successfully');
    await page.getByText('NEXORA SALON', { exact: true }).first().waitFor({ state: 'visible' });
    const serviceCard = page.locator('.cr-service').filter({ hasText: 'Full Face Organic Threading & Brow Shaping' });
    assert.equal(await serviceCard.count(), 1, 'duplicate service IDs render one canonical service card');
    await serviceCard.getByRole('button', { name: '+ Add' }).click();
    if (viewport.width === 1440) failNextJaipurSpecialistFetch = true;
    else failNextJaipurSlotFetch = true;
    await page.getByRole('button', { name: 'Book Appointment', exact: true }).click();

    const modal = page.locator('.cr-booking-dialog[aria-modal="true"]');
    await modal.waitFor({ state: 'visible' });
    await modal.getByRole('heading', { name: 'Choose a date' }).waitFor({ state: 'visible' });
    await modal.getByText('1 Service • 25 min', { exact: true }).waitFor({ state: 'visible' });
    await modal.locator('.cr-dialog-footer').getByText('₹250', { exact: true }).waitFor({ state: 'visible' });
    await modal.getByRole('button', { name: /Any Available/ }).waitFor({ state: 'visible' });
    await modal.getByText('Jaipur Stylist', { exact: true }).waitFor({ state: 'visible' });
    if (viewport.width === 1440) {
      await modal.getByText(/Could not verify the professionals for this service\. Please retry\./).waitFor({ state: 'visible' });
      await modal.getByRole('button', { name: 'Retry professionals' }).click();
      await modal.getByText(/Could not verify the professionals for this service\. Please retry\./).waitFor({ state: 'hidden' });
    } else {
      await modal.getByText(/Temporary availability service failure/).waitFor({ state: 'visible' });
      await modal.getByRole('button', { name: 'Retry availability' }).click();
      await modal.getByText(/Temporary availability service failure/).waitFor({ state: 'hidden' });
    }
    // Ensure the previous retry completed before choosing the unavailable specialist.
    // Report the exact fixture RPCs if the slot response did not reach the UI;
    // this catches endpoint/argument drift instead of timing out without context.
    try {
      await modal.getByRole('button', { name: 'Select 06:30 PM' }).waitFor({ state: 'visible', timeout: 10000 });
    } catch (error) {
      console.error('JAIPUR_SLOT_FIXTURE_DIAGNOSTICS', JSON.stringify({
        requests: jaipurSlotFixtureRequests,
        rpcCalls: supabaseCalls.filter(call => /studioflow_(?:branch_)?(?:android_slots|booking_specialists|branch_specialists)/.test(call)),
        modalText: (await modal.innerText()).slice(0, 2400),
      }));
      throw error;
    }
    emptyJaipurStylistSlots = true;
    await modal.getByRole('button', { name: /Jaipur Stylist/ }).click();
    await modal.getByText('No slots available for this date/stylist. Try another date or choose Any available professional.', { exact: true }).waitFor({ state: 'visible' });
    await modal.getByRole('button', { name: 'Find next available date', exact: true }).waitFor({ state: 'visible' });
    await modal.getByRole('button', { name: 'Use Any available professional', exact: true }).waitFor({ state: 'visible' });
    await modal.getByRole('button', { name: 'Retry availability', exact: true }).waitFor({ state: 'visible' });
    await modal.getByRole('button', { name: 'Use Any available professional', exact: true }).click();
    await modal.getByRole('button', { name: 'Select 06:30 PM' }).waitFor({ state: 'visible' });
    emptyJaipurStylistSlots = false;
    assert.equal(await modal.locator('.cr-fast-date-strip button').count(), 9, 'nine selectable near-term dates render');
    const otherDatePicker = modal.getByLabel('Choose another appointment date');
    await otherDatePicker.waitFor({ state: 'visible' });
    assert.equal(await otherDatePicker.evaluate(element => getComputedStyle(element).opacity), '1',
      'the native date picker is visibly rendered rather than hidden under a transparent overlay');
    const backToServices = modal.getByRole('button', { name: 'Back to Services', exact: true });
    await backToServices.waitFor({ state: 'visible' });
    await backToServices.click();
    await modal.getByRole('heading', { name: /Select Services/ }).waitFor({ state: 'visible' });
    const serviceSearch = modal.getByRole('searchbox', { name: 'Search services' });
    await serviceSearch.fill('zzqnonexistent');
    assert.equal(await modal.locator('.cr-service').count(), 0, 'search filters only the displayed services');
    await serviceSearch.fill('threading');
    await modal.locator('.cr-service').filter({hasText:'Full Face Organic Threading & Brow Shaping'}).waitFor();
    await modal.getByRole('button', { name: 'Clear search' }).click();

    const selectSlotButton = modal.getByRole('button', { name: 'Select Slot →', exact: true });
    assert.equal(await selectSlotButton.evaluate(element => element.parentElement?.classList.contains('nx-star-border-wrap') || false), false,
      'Select Slot remains a native button without an animated canvas hit target');
    await selectSlotButton.click();
    await modal.getByRole('heading', { name: 'Choose a date' }).waitFor({ state: 'visible' });
    for (const label of ['05:30 PM', '06:00 PM', '06:30 PM', '07:00 PM', '07:30 PM']) {
      await modal.getByRole('button', { name: `Select ${label}` }).waitFor({ state: 'visible' });
    }

    const continueButton = modal.getByRole('button', { name: 'Continue →' });
    await continueButton.waitFor({ state: 'visible' });
    assert.equal(await continueButton.isDisabled(), true, 'Continue is disabled until a date and slot are explicitly selected');
    await modal.locator('.cr-step2-continue-hint').waitFor({ state: 'visible' });
    assert.match(await modal.locator('.cr-step2-continue-hint').innerText(), /Select a time slot/);

    const layout = await modal.evaluate(element => {
      const dialog = element.getBoundingClientRect();
      const body = element.querySelector('.cr-dialog-content');
      const footer = element.querySelector('.cr-dialog-footer');
      const header = element.querySelector('.cr-dialog-header');
      const stepper = element.querySelector('.cr-zip-booking-progress');
      if (!body || !footer || !header || !stepper) return null;
      const bodyRect = body.getBoundingClientRect();
      const footerRect = footer.getBoundingClientRect();
      const css = getComputedStyle(element);
      const bodyCss = getComputedStyle(body);
      return {
        display: css.display,
        direction: css.flexDirection,
        maxHeight: css.maxHeight,
        bodyMinHeight: bodyCss.minHeight,
        bodyOverflowY: bodyCss.overflowY,
        dialogTop: dialog.top,
        dialogBottom: dialog.bottom,
        headerTop: header.getBoundingClientRect().top,
        stepperTop: stepper.getBoundingClientRect().top,
        bodyBottom: bodyRect.bottom,
        footerTop: footerRect.top,
        footerBottom: footerRect.bottom,
        viewportHeight: innerHeight,
      };
    });
    assert.ok(layout, 'modal exposes its fixed header, stepper, scroll body and footer');
    assert.equal(layout.display, 'flex', 'booking modal is a flex column');
    assert.equal(layout.direction, 'column');
    assert.equal(layout.bodyMinHeight, '0px', 'scroll body has min-height: 0');
    assert.equal(layout.bodyOverflowY, 'auto', 'only the content body scrolls');
    assert.ok(layout.dialogTop >= 0 && layout.dialogBottom <= layout.viewportHeight + 1, 'modal stays inside the viewport');
    assert.ok(layout.headerTop < layout.stepperTop && layout.stepperTop < layout.bodyBottom, 'header and stepper remain pinned above the scroll body');
    assert.ok(layout.bodyBottom <= layout.footerTop + 1, 'footer remains outside the scroll body');
    assert.ok(layout.footerBottom <= layout.viewportHeight + 1, 'Continue footer stays visible in the viewport');

    await modal.getByRole('button', { name: 'Select 06:30 PM' }).click();
    assert.equal(await continueButton.isDisabled(), false, 'a validated date/time enables Continue');
    assert.equal(await continueButton.evaluate(element => element.parentElement?.classList.contains('nx-star-border-wrap') || false), false,
      'Continue remains a native button without an animated canvas hit target');
    await continueButton.click();
    await modal.locator('.cr-zip-booking-progress span[aria-current="step"]').filter({ hasText: '3 · Confirm' }).waitFor({ state: 'visible' });
    await modal.getByRole('heading', { name: '1. BOOKING DETAILS', exact: true }).waitFor({ state: 'visible' });
    await modal.getByRole('heading', { name: '2. YOUR DETAILS', exact: true }).waitFor({ state: 'visible' });
    const summaryLayout = await modal.evaluate(element => {
      const dialog = element.getBoundingClientRect();
      const footer = element.querySelector('.cr-dialog-footer')?.getBoundingClientRect();
      return footer ? { bottom: footer.bottom, viewportHeight: innerHeight, dialogBottom: dialog.bottom } : null;
    });
    assert.ok(summaryLayout && summaryLayout.bottom <= summaryLayout.viewportHeight + 1 && summaryLayout.bottom <= summaryLayout.dialogBottom + 1,
      'Step 3 retains its visible sticky footer');
    assert.deepEqual(pageErrors.slice(targetErrors), [], 'Jaipur booking flow has no unhandled browser errors');
    console.log(`PASS vijaysalojaipur Book Appointment Step 2 at ${viewport.width}x${viewport.height}: deduplicated ₹250/25 min service, stylist, 9 dates, 5 evening slots, pinned Continue and Step 3; no booking/payment created.`);
  }

  assert.deepEqual(deniedWrites, [], 'all direct and Jaipur browser scenarios attempted no backend writes or payments');
  console.log('PASS /customer-app on mobile: synthetic salon → validated slot → checkout summary → guest sign-in; no reservation or payment');
  console.log('PASS: all 16 direct templates and the customer directory checked with isolated browser fixtures; no real bookings or payments.');
} catch (error) {
  const currentUrl = diagnosticPage?.url() || '';
  let currentPath = '';
  try { currentPath = currentUrl ? new URL(currentUrl).pathname : ''; } catch { /* omit malformed/non-URL values */ }
  const diagnostics = {
    browser: engine,
    stage: auditStage,
    template: auditTemplate,
    path: currentPath,
    error: error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 1200) : String(error).slice(0, 1200),
    pageErrorCount: pageErrors.length,
    consoleErrorCount: consoleErrors.length,
    failedRequests: failedRequests.slice(-12).map(item => {
      const match = item.match(/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(https?:\/\/[^/?#]+)([^?#]*)/i);
      return match ? `${match[1]} ${match[2]}${match[3]}` : item.split(/[?#]/, 1)[0].slice(0, 300);
    }),
  };
  const json = JSON.stringify(diagnostics);
  console.error(`BOOKING_BROWSER_FAILURE ${json}`);
  console.log(`::error title=Local browser audit failure::${json.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')}`);
  const reportPath = join(process.cwd(), 'test-results', 'qa', 'booking-preview-browser-failure.json');
  mkdirSync(join(process.cwd(), 'test-results', 'qa'), { recursive: true });
  writeFileSync(reportPath, `${JSON.stringify(diagnostics, null, 2)}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    writeFileSync(process.env.GITHUB_STEP_SUMMARY,
      `\n## Local browser failure\n\n- Browser: ${engine}\n- Stage: ${auditStage}\n- Template: ${auditTemplate || 'n/a'}\n- Path: ${currentPath || 'n/a'}\n- Error: ${diagnostics.error.replace(/[\r\n]/g, ' ')}\n`,
      { flag: 'a' });
  }
  throw error;
} finally {
  await browser.close();
}
