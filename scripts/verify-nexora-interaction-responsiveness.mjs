import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const toolsRoot = process.env.PLAYWRIGHT_PACKAGE_ROOT;
const previewUrl = (process.env.PREVIEW_URL || '').trim();
if (!toolsRoot) throw new Error('PLAYWRIGHT_PACKAGE_ROOT must point to the pinned Playwright installation.');
if (!previewUrl) throw new Error('PREVIEW_URL is required; this audit must run against a local SSR preview.');
const origin = new URL(previewUrl);
const supabaseHost = new URL(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || 'https://zilwgiuiygqqardzutxi.supabase.co').hostname.toLowerCase();
const localAudit = process.env.STUDIOFLOW_LOCAL_AUDIT === '1';
if (localAudit) {
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname),
    'local interaction audit is restricted to loopback hosts');
  assert.ok(['http:', 'https:'].includes(origin.protocol),
    'local interaction audit requires HTTP or HTTPS');
} else {
  assert.match(origin.hostname, /vercel\.app$/i, 'interaction audit is restricted to a Vercel Preview host');
}

const require = createRequire(resolve(toolsRoot, 'package.json'));
const { chromium } = require('playwright');
const launchOptions = { headless: true };
if (process.env.CHROMIUM_EXECUTABLE) launchOptions.executablePath = process.env.CHROMIUM_EXECUTABLE;
const browser = await chromium.launch(launchOptions);
const syntheticSupabaseReads = [];
const unexpectedSupabaseRequests = [];
const vercelBypassSecret = (process.env.VERCEL_AUTOMATION_BYPASS_SECRET || '').trim();
const page = await browser.newPage({
  baseURL: origin.origin,
  viewport: { width: 1365, height: 950 },
  reducedMotion: 'reduce',
  hasTouch: false,
  isMobile: false,
});
// Local offline browser runs cannot fetch Google Fonts. Return an empty CSS
// fixture so network unavailability does not become a false application error;
// the actual font-loading behavior remains covered by the hosted preview audit.
if (localAudit) {
  await page.route('https://fonts.googleapis.com/**', (route) => route.fulfill({
    status: 200,
    contentType: 'text/css; charset=utf-8',
    body: '',
  }));
}
// Vercel bypass headers must only be sent to this Preview origin. Sending them
// globally also sends them to Supabase, triggering a failed CORS preflight.
if (vercelBypassSecret) {
  await page.route('**/*', async (route) => {
    const requestUrl = new URL(route.request().url());
    const headers = { ...route.request().headers() };
    if (requestUrl.origin === origin.origin) {
      headers['x-vercel-protection-bypass'] = vercelBypassSecret;
      headers['x-vercel-set-bypass-cookie'] = 'true';
    }
    await route.continue({ headers });
  });
}

/**
 * The preview interaction audit exercises booking UI, not live payment or
 * production booking data. Stub exactly the two known read-only lookups so
 * browser CORS/preflight or production availability cannot make this UI test
 * flaky. All other Supabase writes remain visible to the mutation guard.
 */
// The Tawk widget is a third-party support integration, not part of this
// template-image / booking-interaction audit. Tawk can restrict widget
// availability by domain, and ephemeral Vercel Preview hostnames may not be
// included in the property's allowlist. Stub only this exact production loader
// URL in Playwright; the application component and production Tawk setup remain
// unchanged. The separate live-domain smoke test remains responsible for
// checking the real public site.
const tawkLoaderPreviewFixture = {
  status: 200,
  contentType: 'application/javascript; charset=utf-8',
  headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' },
  body: [
    'window.Tawk_API = window.Tawk_API || {};',
    'window.Tawk_API.showWidget = window.Tawk_API.showWidget || function () {};',
    'window.Tawk_API.hideWidget = window.Tawk_API.hideWidget || function () {};',
    'if (typeof window.Tawk_API.onLoad === "function") window.Tawk_API.onLoad();',
  ].join('\n'),
};
await page.route(
  'https://embed.tawk.to/6af928650ca0f03c41f84ba9/1k7ekbjg3',
  (route) => route.fulfill(tawkLoaderPreviewFixture),
);

const previewCorsHeaders = {
  'access-control-allow-origin': origin.origin,
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': '*',
  'access-control-max-age': '600',
};

await page.route('**/functions/v1/studioflow-payments', async (route) => {
  const request = route.request();
  const requestUrl = new URL(request.url());
  if (requestUrl.hostname.toLowerCase() !== supabaseHost
    || requestUrl.pathname !== '/functions/v1/studioflow-payments') {
    return route.continue();
  }
  if (request.method() === 'OPTIONS') {
    return route.fulfill({ status: 204, headers: previewCorsHeaders, body: '' });
  }
  if (request.method() === 'GET') {
    return route.fulfill({
      status: 200,
      headers: { ...previewCorsHeaders, 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ webCheckout: { online: true, venue: true, mode: 'test' } }),
    });
  }
  return route.continue();
});

await page.route('**/rest/v1/rpc/studioflow_booking_specialists', async (route) => {
  const request = route.request();
  const requestUrl = new URL(request.url());
  if (requestUrl.hostname.toLowerCase() !== supabaseHost
    || requestUrl.pathname !== '/rest/v1/rpc/studioflow_booking_specialists') {
    return route.continue();
  }
  if (request.method() === 'OPTIONS') {
    return route.fulfill({ status: 204, headers: previewCorsHeaders, body: '' });
  }
  let body;
  try { body = request.postDataJSON(); } catch { body = null; }
  const keys = body && typeof body === 'object' && !Array.isArray(body)
    ? Object.keys(body).sort()
    : [];
  const isExpectedLookup = request.method() === 'POST'
    && keys.length === 2
    && keys[0] === 'p_service_id'
    && keys[1] === 'p_slug'
    && typeof body.p_service_id === 'string'
    && typeof body.p_slug === 'string';
  if (isExpectedLookup) {
    return route.fulfill({
      status: 200,
      headers: { ...previewCorsHeaders, 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        published: true,
        specialistIds: ['preview-qa-specialist'],
        specialists: [{
          id: 'preview-qa-specialist',
          name: 'Preview QA Specialist',
          role: 'Preview interaction test',
          avatarUrl: '',
          specialties: ['General'],
          rating: 5,
        }],
      }),
    });
  }
  return route.continue();
});

await page.route('**/rest/v1/rpc/studioflow_available_slots', async (route) => {
  const request = route.request();
  const requestUrl = new URL(request.url());
  if (requestUrl.hostname.toLowerCase() !== supabaseHost
    || requestUrl.pathname !== '/rest/v1/rpc/studioflow_available_slots') {
    return route.continue();
  }
  if (request.method() === 'OPTIONS') {
    return route.fulfill({ status: 204, headers: previewCorsHeaders, body: '' });
  }
  let body;
  try { body = request.postDataJSON(); } catch { body = null; }
  const keys = body && typeof body === 'object' && !Array.isArray(body)
    ? Object.keys(body).sort()
    : [];
  const isExpectedAvailabilityRead = request.method() === 'POST'
    && keys.length === 4
    && keys[0] === 'p_date'
    && keys[1] === 'p_service_id'
    && keys[2] === 'p_slug'
    && keys[3] === 'p_stylist_id'
    && typeof body.p_date === 'string'
    && typeof body.p_service_id === 'string'
    && typeof body.p_slug === 'string'
    && typeof body.p_stylist_id === 'string';
  if (isExpectedAvailabilityRead) {
    return route.fulfill({
      status: 200,
      headers: { ...previewCorsHeaders, 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify([{
        time: '11:30',
        label: '11:30 AM',
        available: true,
        stylistId: 'preview-qa-specialist',
      }]),
    });
  }
  return route.continue();
});
// Final backend boundary: all Supabase traffic is handled by synthetic fixtures.
// Exact payment, specialist and availability reads fall back to the fixtures above;
// public REST reads and signup-name availability are served here. Unknown reads
// fail closed, while non-allowlisted writes fall through to the mutation blocker.
await page.route('**/*', async (route) => {
  const request = route.request();
  const requestUrl = new URL(request.url());
  const requestHost = requestUrl.hostname.toLowerCase();
  const isSupabaseDomain = /\.supabase\.co$/i.test(requestHost);
  const isFixtureHost = requestHost === supabaseHost;
  if (!isFixtureHost && !isSupabaseDomain) return route.fallback();
  if (isSupabaseDomain && !isFixtureHost) {
    unexpectedSupabaseRequests.push(request.method().toUpperCase() + ' ' + requestUrl.hostname + requestUrl.pathname);
    return route.fulfill({ status: 403, headers: previewCorsHeaders, contentType: 'application/json', body: JSON.stringify({ error: 'Unexpected Supabase host blocked by preview audit' }) });
  }

  const method = request.method().toUpperCase();
  if (method === 'OPTIONS') {
    return route.fulfill({ status: 204, headers: previewCorsHeaders, body: '' });
  }

  const fixtureHandledPaths = new Set([
    '/functions/v1/studioflow-payments',
    '/rest/v1/rpc/studioflow_booking_specialists',
    '/rest/v1/rpc/studioflow_available_slots',
  ]);
  if (fixtureHandledPaths.has(requestUrl.pathname)
    && (method === 'GET' || method === 'POST')) {
    return route.fallback();
  }

  if (method === 'POST' && requestUrl.pathname === '/rest/v1/rpc/studioflow_owner_signup_name_availability') {
    let body;
    try { body = request.postDataJSON(); } catch { body = null; }
    const keys = body && typeof body === 'object' && !Array.isArray(body)
      ? Object.keys(body).sort()
      : [];
    const expected = keys.length === 2
      && keys[0] === 'p_full_name'
      && keys[1] === 'p_salon_name'
      && (body.p_full_name === null || typeof body.p_full_name === 'string')
      && (body.p_salon_name === null || typeof body.p_salon_name === 'string');
    if (!expected) {
      unexpectedSupabaseRequests.push(method + ' ' + requestUrl.pathname);
      return route.fulfill({
        status: 403,
        headers: { ...previewCorsHeaders, 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ error: 'Unrecognized Supabase RPC blocked by interaction audit.' }),
      });
    }
    return route.fulfill({
      status: 200,
      headers: { ...previewCorsHeaders, 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ full_name_taken: false, salon_name_taken: false }),
    });
  }

  if (method === 'GET' && requestUrl.pathname === '/auth/v1/user') {
    return route.fulfill({
      status: 401,
      headers: { ...previewCorsHeaders, 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ error: 'not_authenticated', message: 'No preview session' }),
    });
  }

  if (method === 'GET' && requestUrl.pathname.startsWith('/rest/v1/')) {
    syntheticSupabaseReads.push(method + ' ' + requestUrl.pathname);
    return route.fulfill({
      status: 200,
      headers: { ...previewCorsHeaders, 'content-type': 'application/json; charset=utf-8' },
      body: '[]',
    });
  }

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    // Reuse the existing fail-closed mutation guard and its diagnostics.
    return route.fallback();
  }

  unexpectedSupabaseRequests.push(method + ' ' + requestUrl.pathname);
  return route.fulfill({
    status: 503,
    headers: { ...previewCorsHeaders, 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ error: 'Unrecognized Supabase read blocked by interaction audit.' }),
  });
});

const failedRequests = [];
// Responsive <picture> sources and hydrated iframe previews can supersede an
// in-flight WebP request. Track those cancellations separately; an abort is
// tolerated only when the same path is later proven to return HTTP 200 with
// image/webp content. Unfulfilled/broken image loads still fail the audit.
const abortedPreviewImagePaths = new Set();
const pendingVersionReads = new Set();
function isVersionRead(request) {
  const url = new URL(request.url());
  return request.method() === 'GET' && url.origin === origin.origin && url.pathname === '/app-version.json';
}
// Do not tear down a document while its release-check GET is still in flight.
// All request failures (including release checks) remain blocking assertions.
page.on('request', request => { const source = new URL(request.url()); if (isVersionRead(request) || ((source.hostname.toLowerCase() === supabaseHost || /\.supabase\.co$/i.test(source.hostname)) && readOnlyRequestReason(request, source))) pendingVersionReads.add(request); });
page.on('requestfinished', request => pendingVersionReads.delete(request));
page.on('requestfailed', request => pendingVersionReads.delete(request));
async function drainVersionReads() {
  const deadline = Date.now() + 12000;
  // A newly focused document can schedule its release check just after the
  // previous request finishes. Require a continuous quiet window, not a
  // single empty-set observation, before removing an iframe or navigating.
  let idleSince = null;
  while (Date.now() < deadline) {
    if (pendingVersionReads.size) idleSince = null;
    else {
      idleSince ??= Date.now();
      if (Date.now() - idleSince >= 500) return;
    }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.fail('release version and reviewed read-only requests did not settle before document teardown');
}

const writeRequests = [];
const readOnlyPostRequests = [];
const pageErrors = [];

/**
 * Supabase/PostgREST uses HTTP POST for RPC calls even when the SQL function is
 * read-only. Only explicitly reviewed read-only RPC operations are exempted:
 * - studioflow_booking_specialists is declared LANGUAGE SQL STABLE.
 * - studioflow_available_slots is a read-only availability lookup.
 * - studioflow_owner_signup_name_availability is declared LANGUAGE SQL STABLE
 *   and returns only duplicate-name availability flags (no claims are written).
 * Payment capabilities are read with GET.
 * All other app/Supabase writes are blocked locally before reaching a backend.
 */
function readOnlyRequestReason(request, requestUrl) {
  if (request.method() !== 'POST') return '';
  let body;
  try {
    body = request.postDataJSON();
  } catch {
    return '';
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return '';

  if (requestUrl.pathname === '/rest/v1/rpc/studioflow_booking_specialists') {
    const keys = Object.keys(body).sort();
    if (
      keys.length === 2
      && keys[0] === 'p_service_id'
      && keys[1] === 'p_slug'
      && typeof body.p_service_id === 'string'
      && typeof body.p_slug === 'string'
    ) {
      return 'read-only stable booking specialist lookup';
    }
    return '';
  }

  if (requestUrl.pathname === '/rest/v1/rpc/studioflow_available_slots') {
    const keys = Object.keys(body).sort();
    if (
      keys.length === 4
      && keys[0] === 'p_date'
      && keys[1] === 'p_service_id'
      && keys[2] === 'p_slug'
      && keys[3] === 'p_stylist_id'
      && typeof body.p_date === 'string'
      && typeof body.p_service_id === 'string'
      && typeof body.p_slug === 'string'
      && typeof body.p_stylist_id === 'string'
    ) {
      return 'read-only stable availability slots lookup';
    }
    return '';
  }

  if (requestUrl.pathname === '/rest/v1/rpc/studioflow_owner_signup_name_availability') {
    const keys = Object.keys(body).sort();
    if (
      keys.length === 2
      && keys[0] === 'p_full_name'
      && keys[1] === 'p_salon_name'
      && (body.p_full_name === null || typeof body.p_full_name === 'string')
      && (body.p_salon_name === null || typeof body.p_salon_name === 'string')
    ) {
      return 'read-only stable owner signup name availability lookup';
    }
    return '';
  }

  return '';
}
const blockedMutationRequests = [];
// Fail closed: only the reviewed read-only POSTs above may reach local fixtures.
// Any other app or Supabase write is answered locally and never sent to a backend.
await page.route('**/*', async (route) => {
  const request = route.request();
  const method = request.method().toUpperCase();
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return route.fallback();

  let requestUrl;
  try {
    requestUrl = new URL(request.url());
  } catch {
    return route.fallback();
  }

  const isPreviewApiMutation = requestUrl.origin === origin.origin
    && /^\/api(?:\/|$)/i.test(requestUrl.pathname);
  const isSupabaseMutation = (requestUrl.hostname.toLowerCase() === supabaseHost
    || /\.supabase\.co$/i.test(requestUrl.hostname))
    && /^\/(?:rest\/v1|functions\/v1|storage\/v1|auth\/v1)(?:\/|$)/i.test(requestUrl.pathname);
  if (!isPreviewApiMutation && !isSupabaseMutation) return route.fallback();
  if (isSupabaseMutation && requestUrl.hostname.toLowerCase() === supabaseHost && readOnlyRequestReason(request, requestUrl)) return route.fallback();

  const endpoint = method + ' ' + requestUrl.hostname + requestUrl.pathname;
  blockedMutationRequests.push(endpoint);
  return route.fulfill({
    status: 403,
    headers: {
      ...previewCorsHeaders,
      'content-type': 'application/json; charset=utf-8',
    },
    body: JSON.stringify({
      error: 'Blocked by read-only Preview interaction audit',
      code: 'PREVIEW_AUDIT_WRITE_BLOCKED',
    }),
  });
});

const webpResponses = new Map();

page.on('pageerror', (error) => pageErrors.push(String(error.message || error)));
function safePageError(message) {
  return String(message)
    .replace(/https?:\/\/[^\s)]+/gi, (value) => {
      try {
        const url = new URL(value);
        return url.origin + url.pathname;
      } catch {
        return '[URL]';
      }
    })
    .replace(/(authorization|token|secret|api[_-]?key)\s*[:=]\s*[^,\s]+/gi, '$1=[REDACTED]')
    .slice(0, 400);
}
page.on('requestfailed', (request) => {
  const failure = request.failure()?.errorText || 'request failed';
  try {
    const requestUrl = new URL(request.url());
    // Chromium cancels a superseded responsive WebP candidate with
    // ERR_ABORTED (for example while an iframe hydrates or changes its image
    // candidate). Defer this narrow case until the response audit below can
    // prove that the exact image path was successfully served later.
    if (failure === 'net::ERR_ABORTED'
      && request.resourceType() === 'image'
      && requestUrl.origin === origin.origin
      && requestUrl.pathname.endsWith('.webp')) {
      abortedPreviewImagePaths.add(requestUrl.pathname);
      return;
    }
    // Preserve the failing host/path, but never emit query strings or fragments.
    failedRequests.push(requestUrl.hostname + requestUrl.pathname + ' — ' + failure);
  } catch {
    failedRequests.push('non-http browser resource — ' + failure);
  }
});
page.on('request', (request) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())) return;
  try {
    const requestUrl = new URL(request.url());
    // Vercel Web Analytics and Speed Insights send same-origin telemetry POSTs.
    // They are not application mutations, so exclude only those documented paths.
    const isVercelTelemetry = requestUrl.origin === origin.origin
      && /^\/_vercel\/(?:insights|speed-insights)(?:\/|$)/i.test(requestUrl.pathname);
    if (isVercelTelemetry) return;

    // Keep the no-write guard focused on application API handlers and Supabase
    // data/auth/storage/function endpoints. Retain only host + path in logs;
    // never capture query strings, tokens, or request bodies.
    const isPreviewApiMutation = requestUrl.origin === origin.origin
      && (requestUrl.pathname === '/api' || requestUrl.pathname.startsWith('/api/'));
    const isSupabaseMutation = (requestUrl.hostname.toLowerCase() === supabaseHost
    || /\.supabase\.co$/i.test(requestUrl.hostname))
      && /^\/(?:rest\/v1|functions\/v1|storage\/v1|auth\/v1)(?:\/|$)/i.test(requestUrl.pathname);
    if (isPreviewApiMutation || isSupabaseMutation) {
      const readOnlyReason = isSupabaseMutation && requestUrl.hostname.toLowerCase() === supabaseHost ? readOnlyRequestReason(request, requestUrl) : '';
      const safeLabel = request.method() + ' ' + requestUrl.hostname + requestUrl.pathname;
      if (readOnlyReason) {
        readOnlyPostRequests.push(safeLabel + ' (' + readOnlyReason + ')');
      } else {
        writeRequests.push(safeLabel);
      }
    }
  } catch {
    // Browser-internal URLs cannot target the application's data services.
  }
});
page.on('response', async (response) => {
  try {
    const url = new URL(response.url());
    if (url.pathname.endsWith('.webp')) {
      const headers = await response.allHeaders();
      webpResponses.set(url.pathname, {
        status: response.status(),
        contentType: headers['content-type'] || '',
      });
    }
  } catch {
    // Ignore browser-internal URLs; all first-party image responses are checked below.
  }
});

async function installInteractionObserver(target) {
  await target.evaluate(() => {
    const w = window;
    w.__nexoraInteractionEntries = [];
    w.__nexoraLongTasks = [];
    const supported = PerformanceObserver.supportedEntryTypes || [];
    if (supported.includes('event')) {
      try {
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (entry.name === 'click' || entry.name === 'pointerdown' || entry.name === 'pointerup'
              || entry.name === 'keydown' || entry.name === 'input' || entry.name === 'change') {
              w.__nexoraInteractionEntries.push({
                name: entry.name,
                duration: entry.duration,
                processingStart: entry.processingStart,
                processingEnd: entry.processingEnd,
              });
            }
          }
        });
        observer.observe({ type: 'event', buffered: true, durationThreshold: 16 });
      } catch {
        // The long-task observer remains as a fallback in older Chromium versions.
      }
    }
    if (supported.includes('longtask')) {
      try {
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) w.__nexoraLongTasks.push(entry.duration);
        });
        observer.observe({ type: 'longtask', buffered: true });
      } catch {
        // Long-task timing is optional; interaction event timing is the primary signal.
      }
    }
  });
}

// Let requested fonts settle before closing a document. Chromium cancels
// in-flight requests when a page navigates or its preview iframe is removed.
async function waitForDocumentFonts(body) {
  await body.evaluate(async (element) => {
    let timeout;
    try {
      await Promise.race([
        element.ownerDocument.fonts.ready,
        new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('Document fonts did not settle within 10 seconds')), 10000);
        }),
      ]);
    } finally {
      clearTimeout(timeout);
    }
  });
}

try {
  const response = await page.goto('/', { waitUntil: 'domcontentloaded' });
  assert.equal(response?.status(), 200, 'NEXORA homepage loads with HTTP 200');
  await page.locator('[data-nexora-template-library]').waitFor({ state: 'visible' });
  // The high-priority homepage hero is a real above-the-fold asset, not an
  // optional request. Let it finish before this audit deliberately navigates
  // across routes; otherwise Chromium can report a benign ERR_ABORTED for it.
  await page.locator('.public-hero-photo img').evaluate((image) => image.decode());
  await installInteractionObserver(page);

  // Selected conversion CTAs use a bounded mouse-only magnetic wrapper.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const homepageExploreMagnetic = page.locator('[data-nexora-magnetic="homepage-explore-templates"]');
  const homepageCreateMagnetic = page.locator('[data-nexora-magnetic="homepage-create-website"]').first();
  assert.equal(await homepageExploreMagnetic.count(), 1, 'homepage Explore Templates CTA has one magnetic wrapper');
  assert.ok(await homepageCreateMagnetic.count() === 1, 'homepage Create Website CTA has one magnetic wrapper');
  assert.ok(await homepageExploreMagnetic.locator('a[href="#nexora-template-library"]').count() >= 1,
    'magnetic wrapper preserves the real Explore Templates anchor and destination');
  const createHref = await homepageCreateMagnetic.locator('a[href]').getAttribute('href');
  assert.ok(['/login', '/login?auth=signup'].includes(createHref),
    'magnetic wrapper preserves the existing authenticated/signup destination');
  const exploreBox = await homepageExploreMagnetic.boundingBox();
  assert.ok(exploreBox, 'Explore Templates magnetic target is measurable');
  await page.mouse.move(exploreBox.x + exploreBox.width / 2, exploreBox.y + exploreBox.height / 2);
  await page.mouse.move(exploreBox.x + exploreBox.width - 2, exploreBox.y + exploreBox.height / 2, { steps: 4 });
  await page.waitForTimeout(30);
  const exploreOffset = await homepageExploreMagnetic.evaluate(element => {
    const transform = getComputedStyle(element).transform;
    const matrix = new DOMMatrixReadOnly(transform);
    return { x: matrix.m41, y: matrix.m42, active: element.dataset.magneticActive };
  });
  assert.ok(Math.abs(exploreOffset.x) > 0.2 || Math.abs(exploreOffset.y) > 0.2,
    'mouse movement within the button hotspot moves the selected CTA');
  assert.ok(Math.abs(exploreOffset.x) <= 8.1 && Math.abs(exploreOffset.y) <= 8.1,
    'magnetic movement stays within the configured 8px bound');
  assert.equal(exploreOffset.active, 'true', 'subtle scale feedback activates with pointer proximity');
  await page.mouse.move(8, 8);
  await page.waitForTimeout(230);
  const resetTransform = await homepageExploreMagnetic.evaluate(element => ({
    transform: getComputedStyle(element).transform,
    active: element.dataset.magneticActive,
  }));
  assert.ok(resetTransform.transform === 'none' || new DOMMatrixReadOnly(resetTransform.transform).m41 === 0,
    'the CTA smoothly returns to its original position after pointer leave');
  assert.equal(resetTransform.active, 'false');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await homepageExploreMagnetic.hover();
  await page.mouse.move(exploreBox.x + exploreBox.width - 2, exploreBox.y + exploreBox.height / 2);
  await page.waitForTimeout(30);
  assert.equal(await homepageExploreMagnetic.getAttribute('data-magnetic-active'), 'false',
    'reduced motion prevents magnetic pointer movement');
  await page.emulateMedia({ reducedMotion: 'reduce' });

  // Desktop origin-aware mega menu: route destinations, positioning, switching,
  // pointer travel, outside click, Escape and keyboard focus restoration.
  const megaMenu = page.locator('#megaMenu');
  const platformTrigger = page.locator('#megaTriggerPlatform');
  const templatesTrigger = page.locator('#megaTriggerTemplates');
  const bookingTrigger = page.locator('#megaTriggerBooking');
  const megaMetrics = async (triggerId) => {
    const [panel, trigger, motion, viewport] = await Promise.all([
      megaMenu.boundingBox(),
      page.locator('#' + triggerId).boundingBox(),
      megaMenu.evaluate((element) => ({
        originX: Number.parseFloat(element.style.getPropertyValue('--mega-origin-x')),
        originY: Number.parseFloat(element.style.getPropertyValue('--mega-origin-y')),
        placement: element.dataset.placement,
      })),
      page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight })),
    ]);
    assert.ok(panel && trigger, 'mega menu and trigger have measurable geometry');
    return {
      left: panel.x, right: panel.x + panel.width, top: panel.y, bottom: panel.y + panel.height,
      width: viewport.width, height: viewport.height,
      originX: motion.originX, originY: motion.originY,
      triggerX: trigger.x + trigger.width / 2,
      triggerY: trigger.y + trigger.height / 2,
      placement: motion.placement,
    };
  };
  const assertMegaMenuInBounds = async (triggerId) => {
    const metrics = await megaMetrics(triggerId);
    assert.ok(metrics.left >= 8, 'mega menu remains inside the left viewport edge');
    assert.ok(metrics.right <= metrics.width - 8, 'mega menu remains inside the right viewport edge');
    assert.ok(metrics.top >= 8, 'mega menu remains inside the top viewport edge');
    assert.ok(metrics.bottom <= metrics.height - 8, 'mega menu remains inside the bottom viewport edge');
    assert.ok(Math.abs(metrics.left + metrics.originX - metrics.triggerX) < 3,
      'the horizontal animation origin follows the selected navigation item');
    assert.ok(Math.abs(metrics.top + metrics.originY - metrics.triggerY) < 3,
      'the vertical animation origin follows the selected navigation item');
    assert.ok(['above', 'below'].includes(metrics.placement), 'menu records its available-space placement');
  };
  assert.equal(await megaMenu.getAttribute('aria-hidden'), 'true', 'the desktop mega menu starts hidden');
  for (const [trigger, panel] of [
    [platformTrigger, 'platform'],
    [templatesTrigger, 'templates'],
    [bookingTrigger, 'booking'],
  ]) {
    await trigger.click();
    assert.equal(await trigger.getAttribute('aria-expanded'), 'true', `${panel} trigger expands its panel`);
    assert.equal(await megaMenu.getAttribute('aria-hidden'), 'false');
    assert.equal(await megaMenu.locator('[data-mega-panel]:not([hidden])').count(), 1,
      'only one mega-menu panel is visible at a time');
    assert.equal(await megaMenu.locator(`[data-mega-panel="${panel}"]`).isVisible(), true);
    await assertMegaMenuInBounds(await trigger.getAttribute('id'));
    await trigger.click();
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false', `${panel} trigger toggles closed`);
    await page.waitForTimeout(210);
  }

  await platformTrigger.click();
  const platformMenuBox = await megaMenu.boundingBox();
  assert.ok(platformMenuBox, 'Platform menu receives a measurable fixed position');
  await page.mouse.move(platformMenuBox.x + platformMenuBox.width / 2, platformMenuBox.y + 28);
  await page.waitForTimeout(220);
  assert.equal(await megaMenu.isVisible(), true, 'moving from trigger to the menu keeps the menu open across its gap');
  await templatesTrigger.click();
  assert.equal(await platformTrigger.getAttribute('aria-expanded'), 'false');
  assert.equal(await templatesTrigger.getAttribute('aria-expanded'), 'true', 'rapid switching closes the old menu and opens the new one');
  assert.equal(await megaMenu.locator('[data-mega-panel]:not([hidden])').count(), 1);
  await bookingTrigger.click();
  assert.equal(await templatesTrigger.getAttribute('aria-expanded'), 'false');
  assert.equal(await bookingTrigger.getAttribute('aria-expanded'), 'true');
  await assertMegaMenuInBounds('megaTriggerBooking');

  await page.evaluate(() => window.dispatchEvent(new Event('scroll')));
  await assertMegaMenuInBounds('megaTriggerBooking');
  await page.setViewportSize({ width: 1100, height: 620 });
  await page.waitForTimeout(50);
  await assertMegaMenuInBounds('megaTriggerBooking');
  await page.locator('#hero').click({ position: { x: 8, y: 8 } });
  await page.waitForTimeout(210);
  assert.equal(await megaMenu.isVisible(), false, 'clicking outside closes the desktop mega menu');
  assert.equal(await bookingTrigger.getAttribute('aria-expanded'), 'false');

  await platformTrigger.focus();
  await platformTrigger.press('ArrowDown');
  assert.equal(await platformTrigger.getAttribute('aria-expanded'), 'true', 'ArrowDown opens a focused navigation dropdown');
  assert.equal(await page.locator(':focus').getAttribute('class'), 'mega-menu__card',
    'ArrowDown moves keyboard focus to the first menu link');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(10);
  assert.equal(await megaMenu.isVisible(), false, 'Escape closes an open desktop dropdown');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'megaTriggerPlatform',
    'Escape restores focus to the active navigation trigger');

  // Existing mobile drawer is reused below the same 1080px CSS breakpoint.
  await page.setViewportSize({ width: 1024, height: 850 });
  await page.waitForTimeout(50);
  const burger = page.locator('#burger');
  const mobileMenu = page.locator('#mobileMenu');
  assert.equal(await burger.isVisible(), true, 'mobile/tablet view uses the existing navigation drawer trigger');
  await burger.click();
  assert.equal(await burger.getAttribute('aria-expanded'), 'true', 'the mobile drawer opens');
  for (const href of ['/salon-os#platform', '/#nexora-template-library', '/pricing', '/customer-app', '/login', '/login?auth=signup']) {
    assert.ok(await mobileMenu.locator(`a[href="${href}"]`).count() > 0, `mobile drawer preserves ${href}`);
  }
  await page.keyboard.press('Escape');
  assert.equal(await burger.getAttribute('aria-expanded'), 'false', 'Escape closes the mobile drawer');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'burger',
    'closing the mobile drawer restores focus to its trigger');
  await burger.click();
  await page.locator('#hero').click({ position: { x: 8, y: 8 } });
  assert.equal(await burger.getAttribute('aria-expanded'), 'false', 'outside click closes the mobile drawer');

  await page.setViewportSize({ width: 1365, height: 950 });
  await page.waitForTimeout(50);

  // A separate hasTouch context verifies that a real touch tap opens the drawer
  // and that following an existing link closes it and preserves its destination.
  const touchPage = await browser.newPage({
    baseURL: origin.origin,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });
  if (localAudit) {
    await touchPage.route('https://fonts.googleapis.com/**', (route) => route.fulfill({
      status: 200, contentType: 'text/css; charset=utf-8', body: '',
    }));
  }
  await touchPage.route(
    'https://embed.tawk.to/6af928650ca0f03c41f84ba9/1k7ekbjg3',
    (route) => route.fulfill(tawkLoaderPreviewFixture),
  );
  if (vercelBypassSecret) {
    await touchPage.route('**/*', async (route) => {
      const requestUrl = new URL(route.request().url());
      const headers = { ...route.request().headers() };
      if (requestUrl.origin === origin.origin) {
        headers['x-vercel-protection-bypass'] = vercelBypassSecret;
        headers['x-vercel-set-bypass-cookie'] = 'true';
      }
      await route.continue({ headers });
    });
  }
  const touchResponse = await touchPage.goto('/', { waitUntil: 'domcontentloaded' });
  assert.equal(touchResponse?.status(), 200, 'touch-device homepage loads');
  await touchPage.locator('.hd-laneway[data-laneway-controls-ready]').waitFor({ state: 'attached' });
  const touchTiltCards = touchPage.locator('article[data-nexora-velocity-tilt="true"]');
  assert.equal(await touchTiltCards.count(), 16, 'touch homepage renders the same sixteen template cards');
  const touchTiltCard = touchPage.locator('article[data-template-id="hair_salon"]');
  assert.equal(await touchPage.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches), false,
    'touch device does not advertise a fine hover pointer');
  assert.equal(await touchTiltCard.evaluate(element => getComputedStyle(element).transform), 'none',
    'touch device keeps template cards static');
  await touchPage.setViewportSize({ width: 768, height: 1024 });
  assert.equal(await touchPage.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches), false,
    'tablet-sized touch viewport remains coarse-pointer: tilt follows input capability, not viewport width');
  assert.equal(await touchTiltCard.evaluate(element => getComputedStyle(element).transform), 'none',
    'tablet-sized touch viewport also keeps template cards static');
  await touchPage.setViewportSize({ width: 390, height: 844 });
  await touchTiltCard.locator('button[aria-label^="Open full preview"]').tap();
  const touchTemplatePreview = touchPage.locator('dialog[data-preview-mode]');
  await touchTemplatePreview.waitFor({ state: 'visible' });
  await touchTemplatePreview.getByRole('button', { name: 'Close template preview' }).tap();
  await touchTemplatePreview.waitFor({ state: 'hidden' });
  const touchMagnetic = touchPage.locator('[data-nexora-magnetic="homepage-explore-templates"]');
  assert.equal(await touchMagnetic.count(), 1, 'touch homepage has the same selected CTA wrapper');
  assert.equal(await touchMagnetic.getAttribute('data-magnetic-active'), 'false',
    'touch navigation does not enable magnetic movement');
  await touchPage.locator('#burger').tap();
  assert.equal(await touchPage.locator('#burger').getAttribute('aria-expanded'), 'true',
    'touch tap opens the mobile navigation drawer');
  await touchPage.locator('#mobileMenu a[href="/pricing"]').tap();
  await touchPage.waitForURL(url => url.pathname === '/pricing');
  assert.equal(new URL(touchPage.url()).pathname, '/pricing', 'touch navigation follows the existing Pricing destination');
  await touchPage.close();

  const cards = page.locator('article[data-template-id]');
  assert.equal(await cards.count(), 16, 'homepage exposes all 16 template cards');
  const imageStats = [];
  for (let index = 0; index < await cards.count(); index += 1) {
    const card = cards.nth(index);
    const image = card.locator('img').first();
    await image.scrollIntoViewIfNeeded();
    // Native lazy loading schedules its request asynchronously after the
    // scroll/layout step. Calling decode() before a candidate is selected
    // can reject with EncodingError even for a valid WebP. Wait for the
    // actual browser image to finish loading, then require a successful,
    // stable-source decode. Never accept a broken or missing image.
    await image.evaluate(async (element) => {
      const deadline = performance.now() + 10000;
      let lastError = '';
      while (performance.now() < deadline) {
        const source = element.currentSrc;
        if (source && element.complete && element.naturalWidth > 0) {
          try {
            await element.decode();
            if (element.currentSrc === source && element.complete && element.naturalWidth > 0) return;
          } catch (error) {
            lastError = String(error?.message || error);
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      const path = new URL(element.currentSrc || element.src, document.baseURI).pathname;
      throw new Error('Template preview did not load and decode: ' + path
        + ' (complete=' + element.complete + ', naturalWidth=' + element.naturalWidth
        + (lastError ? ', decode=' + lastError : '') + ')');
    });
    const stats = await image.evaluate((element) => ({
      templateId: element.closest('[data-template-id]')?.getAttribute('data-template-id') || '',
      src: new URL(element.currentSrc || element.src).pathname,
      width: element.naturalWidth,
      height: element.naturalHeight,
      alt: element.getAttribute('alt') || '',
      reservedWidth: Number(element.getAttribute('width')),
      reservedHeight: Number(element.getAttribute('height')),
    }));
    assert.ok(stats.src.endsWith('.webp'), stats.templateId + ' card requests a WebP preview');
    assert.ok(stats.width >= 280 && stats.height >= 176,
      stats.templateId + ' WebP image decodes to usable intrinsic dimensions');
    assert.ok(stats.alt.trim().length > 0, stats.templateId + ' preview image has descriptive alt text');
    assert.equal(stats.reservedWidth, 280, stats.templateId + ' reserves image width to prevent layout shift');
    assert.equal(stats.reservedHeight, 176, stats.templateId + ' reserves image height to prevent layout shift');
    imageStats.push(stats);
  }
  await page.waitForTimeout(100);
  for (const image of imageStats) {
    const result = webpResponses.get(image.src);
    assert.ok(result, image.templateId + ' has a captured first-party WebP response');
    assert.equal(result.status, 200, image.templateId + ' WebP response is HTTP 200');
    assert.match(result.contentType, /^image\/webp(?:;|$)/i, image.templateId + ' is served with image/webp content type');
  }

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  // Velocity Tilt: every template (including the featured/first card) opts in,
  // but its artwork, dimensions and clickable preview/customize actions remain.
  const tiltCards = page.locator('article[data-nexora-velocity-tilt="true"]');
  assert.equal(await tiltCards.count(), 16, 'all sixteen template cards, including the featured card, use the tilt interaction');
  const tiltCard = page.locator('article[data-template-id="hair_salon"]');
  await tiltCard.scrollIntoViewIfNeeded();
  const layoutBeforeTilt = await tiltCard.evaluate(element => ({
    width: element.offsetWidth,
    height: element.offsetHeight,
    parentWidth: element.parentElement?.clientWidth || 0,
  }));
  const tiltBox = await tiltCard.boundingBox();
  assert.ok(tiltBox, 'featured template card has a measurable hit area');
  await page.mouse.move(tiltBox.x + tiltBox.width / 2, tiltBox.y + tiltBox.height / 2);
  await page.mouse.move(tiltBox.x + tiltBox.width * 0.9, tiltBox.y + tiltBox.height * 0.16, { steps: 8 });
  await page.waitForFunction(() => {
    const card = document.querySelector('article[data-template-id="hair_salon"]');
    return Boolean(card?.style.getPropertyValue('--nx-velocity-tilt-x')
      && card?.style.getPropertyValue('--nx-velocity-tilt-y'));
  }, null, { timeout: 3000 });
  const tiltAngles = await tiltCard.evaluate(element => ({
    x: Number.parseFloat(element.style.getPropertyValue('--nx-velocity-tilt-x')),
    y: Number.parseFloat(element.style.getPropertyValue('--nx-velocity-tilt-y')),
    active: element.getAttribute('data-tilt-active'),
    width: element.offsetWidth,
    height: element.offsetHeight,
    parentWidth: element.parentElement?.clientWidth || 0,
    transform: getComputedStyle(element).transform,
  }));
  assert.ok(Number.isFinite(tiltAngles.x) && Math.abs(tiltAngles.x) > 0.2,
    'vertical pointer position contributes to rotateX');
  assert.ok(Number.isFinite(tiltAngles.y) && Math.abs(tiltAngles.y) > 0.2,
    'horizontal pointer position and velocity contribute to rotateY');
  assert.ok(Math.abs(tiltAngles.x) <= 3.71 && Math.abs(tiltAngles.y) <= 3.71,
    'both rotation axes remain within the 3.7-degree cap');
  assert.equal(tiltAngles.active, 'true', 'tilt activation is exposed on the active card');
  assert.notEqual(tiltAngles.transform, 'none', 'fine-pointer desktop receives a real 3D transform');
  assert.equal(tiltAngles.width, layoutBeforeTilt.width, 'tilt does not change card layout width');
  assert.equal(tiltAngles.height, layoutBeforeTilt.height, 'tilt does not change card layout height');
  assert.equal(tiltAngles.parentWidth, layoutBeforeTilt.parentWidth,
    'tilt does not change the template grid width or cause a layout shift');
  assert.equal(await tiltCard.locator('button[aria-label^="Open full preview"]').isEnabled(), true,
    'the existing template preview action remains clickable while tilted');
  await page.mouse.move(8, 8);
  await page.waitForFunction(() => {
    const card = document.querySelector('article[data-template-id="hair_salon"]');
    return card?.getAttribute('data-tilt-active') === 'false'
      && !card.style.getPropertyValue('--nx-velocity-tilt-x')
      && !card.style.getPropertyValue('--nx-velocity-tilt-y')
      && getComputedStyle(card).transform === 'none';
  }, null, { timeout: 3000 });
  // Keyboard activation must continue to use the existing real preview button.
  const keyboardPreviewButton = tiltCard.locator('button[aria-label^="Open full preview"]');
  await keyboardPreviewButton.focus();
  assert.equal(await tiltCard.getAttribute('data-tilt-active'), 'false',
    'keyboard focus does not activate pointer tilt');
  assert.equal(await tiltCard.evaluate(element => element.style.getPropertyValue('--nx-velocity-tilt-x')), '',
    'keyboard navigation leaves the card transform unchanged');
  await page.keyboard.press('Enter');
  const keyboardPreview = page.locator('dialog[data-preview-mode]');
  await keyboardPreview.waitFor({ state: 'visible' });
  await keyboardPreview.getByRole('button', { name: 'Close template preview' }).click();
  await keyboardPreview.waitFor({ state: 'hidden' });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await tiltCard.hover({ position: { x: 12, y: 12 } });
  await page.mouse.move(tiltBox.x + tiltBox.width * 0.88, tiltBox.y + tiltBox.height * 0.18, { steps: 4 });
  assert.equal(await tiltCard.evaluate(element => element.style.getPropertyValue('--nx-velocity-tilt-x')), '',
    'reduced motion leaves the card static');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.mouse.move(8, 8);

  const search = page.getByRole('searchbox', { name: /search templates/i });
  const categoryButtons = page.locator('[data-category-filter]');
  const categoryButton = (id) => page.locator(`[data-category-filter="${id}"]`);
  const assertGlideAligned = async (categoryId) => {
    await page.waitForFunction((id) => {
      const row = document.querySelector('[data-category-glide-row]');
      const selected = row?.querySelector(`[data-category-filter="${id}"][aria-pressed="true"]`);
      const glide = row?.querySelector('[data-category-glide]');
      if (!selected || !glide || glide.getAttribute('data-glide-ready') !== 'true') return false;
      const pill = selected.getBoundingClientRect();
      const indicator = glide.getBoundingClientRect();
      return Math.abs(pill.left - indicator.left) < 1
        && Math.abs(pill.top - indicator.top) < 1
        && Math.abs(pill.width - indicator.width) < 1
        && Math.abs(pill.height - indicator.height) < 1;
    }, categoryId, { timeout: 5000 });
  };

  await search.fill('barber');
  await page.locator('article[data-template-id="barber"]').waitFor({ state: 'visible' });
  assert.equal(await page.locator('article[data-template-id]:visible').count(), 1,
    'template search filters the visible cards without blocking the page');
  assert.equal(await page.locator('article[data-template-id="barber"]').count(), 1,
    'search returns the matching Barber template');
  assert.equal(Number(await page.locator('[data-category-filter="all"] .nx-home-filter-count').innerText()), 1,
    'All Templates count reflects the active search');
  assert.equal(Number(await page.locator('[data-category-filter="barber-shop"] .nx-home-filter-count').innerText()), 1,
    'Barber Shop count reflects the active search');

  const barberPillWidthBefore = await categoryButton('barber-shop').evaluate((element) => element.offsetWidth);
  await categoryButton('barber-shop').click();
  const barberPillWidthAfter = await categoryButton('barber-shop').evaluate((element) => element.offsetWidth);
  assert.equal(barberPillWidthAfter, barberPillWidthBefore,
    'selecting a category does not change its text/pill width');
  assert.equal(await categoryButton('barber-shop').getAttribute('aria-pressed'), 'true',
    'category filter exposes its selected state to assistive technology');
  assert.equal(await page.locator('article[data-template-id]:visible').count(), 1,
    'search and category filtering work together');
  await assertGlideAligned('barber-shop');

  await search.fill('nails');
  assert.equal(await categoryButton('barber-shop').getAttribute('aria-pressed'), 'true',
    'search changes do not reset the selected category');
  assert.equal(Number(await categoryButton('barber-shop').locator('.nx-home-filter-count').innerText()), 0,
    'a category pill reports zero when the active search has no matching template');
  assert.equal(Number(await page.locator('[data-category-filter="all"] .nx-home-filter-count').innerText()), 2,
    'All Templates reports the actual matching result count');
  assert.equal(await page.locator('article[data-template-id]:visible').count(), 0,
    'search/category intersection does not leak other-category cards');
  await categoryButton('all').click();
  assert.equal(await page.locator('article[data-template-id]:visible').count(), 2,
    'switching categories keeps the search query and restores its matching cards');

  await search.fill('');
  const totalFilters = await categoryButtons.count();
  assert.equal(totalFilters, 16, 'the filter bar uses the single All Templates + 15 category catalogue');
  for (let index = 0; index < totalFilters; index += 1) {
    const pill = categoryButtons.nth(index);
    const categoryId = await pill.getAttribute('data-category-filter');
    assert.ok(categoryId, 'every category is a real filter button');
    await pill.click();
    assert.equal(await pill.getAttribute('aria-pressed'), 'true',
      categoryId + ' exposes the selected state');
    const visibleCount = await page.locator('article[data-template-id]:visible').count();
    const matchingCount = Number(await pill.locator('.nx-home-filter-count').innerText());
    assert.equal(matchingCount, visibleCount,
      categoryId + ' count equals its actual visible templates');
    await assertGlideAligned(categoryId);
  }

  const glide = page.locator('[data-category-glide]');
  const glideTransition = await glide.evaluate((element) => getComputedStyle(element).transitionDuration);
  assert.match(glideTransition, /0\.24s/,
    'the active pill uses the requested 200–300 ms glide transition');

  // Arrow/Home/End keys move focus and selection using the existing category buttons.
  await categoryButtons.first().focus();
  await page.keyboard.press('End');
  const lastCategoryId = await categoryButtons.last().getAttribute('data-category-filter');
  assert.equal(await categoryButtons.last().getAttribute('aria-pressed'), 'true',
    'End selects the final category from the keyboard');
  await assertGlideAligned(lastCategoryId);
  await page.keyboard.press('Home');
  assert.equal(await categoryButtons.first().getAttribute('aria-pressed'), 'true',
    'Home returns selection to All Templates');
  await assertGlideAligned('all');
  await page.keyboard.press('ArrowRight');
  assert.equal(await categoryButtons.nth(1).getAttribute('aria-pressed'), 'true',
    'ArrowRight advances to the next category');
  await assertGlideAligned(await categoryButtons.nth(1).getAttribute('data-category-filter'));
  await page.keyboard.press('ArrowLeft');
  assert.equal(await categoryButtons.first().getAttribute('aria-pressed'), 'true',
    'ArrowLeft returns to the previous category');
  await assertGlideAligned('all');

  // Tablet: keep the row adaptive without forcing a second wrapped category list.
  await page.setViewportSize({ width: 768, height: 1024 });
  const tabletFilterGeometry = await page.locator('[data-category-glide-row]').evaluate((row) => ({
    clientWidth: row.clientWidth,
    scrollWidth: row.scrollWidth,
  }));
  assert.ok(tabletFilterGeometry.scrollWidth >= tabletFilterGeometry.clientWidth,
    'tablet category filters remain contained in their adaptive horizontal row');

  // Mobile: the selected final pill is scrolled into the horizontal filter viewport.
  await page.setViewportSize({ width: 390, height: 844 });
  await categoryButtons.last().click();
  await page.waitForFunction(() => {
    const row = document.querySelector('[data-category-glide-row]');
    const selected = row?.querySelector('[data-category-filter][aria-pressed="true"]');
    if (!row || !selected || row.scrollWidth <= row.clientWidth) return false;
    const rowBox = row.getBoundingClientRect();
    const pillBox = selected.getBoundingClientRect();
    return row.scrollLeft > 0 && pillBox.left >= rowBox.left - 1 && pillBox.right <= rowBox.right + 1;
  }, null, { timeout: 5000 });
  await assertGlideAligned(lastCategoryId);

  // A same-document hash/back navigation must not discard the selected category.
  await page.setViewportSize({ width: 1365, height: 950 });
  await page.locator('a[href="#nexora-template-library"]').first().click();
  await page.waitForFunction(() => location.hash === '#nexora-template-library');
  await page.goBack();
  await page.waitForFunction(() => location.hash === '');
  assert.equal(await categoryButton(lastCategoryId).getAttribute('aria-pressed'), 'true',
    'browser Back preserves the selected category in the still-mounted homepage');
  await assertGlideAligned(lastCategoryId);

  await categoryButton('all').click();
  await search.fill('');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reducedGlideTransition = await glide.evaluate((element) => getComputedStyle(element).transitionDuration);
  assert.ok(reducedGlideTransition.split(',').every((duration) => Number.parseFloat(duration) < 0.001),
    'reduced-motion preference disables the glide transition');
  assert.equal(await page.locator('article[data-template-id]:visible').count(), 16,
    'resetting to All Templates restores all 16 cards');

  const ziyaCard = page.locator('article[data-template-id="hair_salon"]');
  // The card carries exactly one preview control. Its accessible name is
  // "Open full preview of <template>", the name the static template-card and
  // homepage gates assert, so the live gate targets the same contract instead
  // of the retired duplicate "View full preview" trigger.
  await ziyaCard.getByRole('button', { name: /open full preview of/i }).click();
  const previewDialog = page.locator('dialog[data-preview-mode]');
  await previewDialog.waitFor({ state: 'visible' });
  const selector = previewDialog.getByRole('combobox', { name: 'Preview template' });
  assert.equal(await selector.inputValue(), 'hair_salon', 'template preview opens the selected template');
  const frame = page.frameLocator('iframe[title*="live desktop preview"]');
  const bookButton = frame.getByRole('button', { name: /^Book Appointment$/i }).first();
  await bookButton.waitFor({ state: 'visible' });
  const liveFrame = page.frameLocator('iframe[title*="live desktop preview"]');
  await installInteractionObserver(liveFrame.locator('body'));

  // Template previews must be fully illustrative: opening the booking modal
  // should not query live specialists/slots or contact the payment service.
  const templateBookingRequests = [];
  const observeTemplateBookingRequest = (request) => {
    const url = new URL(request.url());
    if ((url.hostname.toLowerCase() === supabaseHost || /\.supabase\.co$/i.test(url.hostname)) && [
      '/functions/v1/studioflow-payments',
      '/rest/v1/rpc/studioflow_booking_specialists',
      '/rest/v1/rpc/studioflow_available_slots',
    ].includes(url.pathname)) templateBookingRequests.push(request.method() + ' ' + url.pathname);
  };
  page.on('request', observeTemplateBookingRequest);
  await bookButton.click();
  const bookingDialog = frame.getByTestId('booking-modal');
  await bookingDialog.waitFor({ state: 'visible' });
  assert.equal(await bookingDialog.getAttribute('aria-modal'), 'true',
    'template booking modal opens as an accessible modal dialog without submitting a booking');
  assert.match(await bookingDialog.innerText(), /Template demo.*No real slot, appointment or payment/i);

  // Continue through the locally generated example slots, never live availability.
  const continueToDate = bookingDialog.getByTestId('booking-next-datetime');
  await continueToDate.waitFor({ state: 'visible' });
  await page.waitForFunction(() => {
    const button = document.querySelector('iframe[title*="live desktop preview"]')
      ?.contentDocument?.querySelector('[data-testid="booking-next-datetime"]');
    return Boolean(button && !button.disabled);
  }, null, { timeout: 10000 }).catch(async () => {
    assert.equal(await continueToDate.isDisabled(), false,
      'booking can continue after the local specialist eligibility check');
  });
  await continueToDate.click();
  const bookingDateInput = bookingDialog.getByTestId('booking-date-input');
  await bookingDateInput.waitFor({ state: 'visible' });
  await bookingDialog.getByRole('button', { name: 'Tomorrow' }).click();
  assert.match(await bookingDialog.innerText(), /Example times/i,
    'changing the date retains an explicit example-times label');
  const availableSlot = bookingDialog.locator('[data-testid="booking-slot-btn"][data-slot-available="true"]').first();
  await availableSlot.waitFor({ state: 'visible' });
  await availableSlot.click();
  const selectedSlotTime = await availableSlot.getAttribute('data-slot-time');
  assert.equal(selectedSlotTime, '10:00', 'customer can select an illustrative example slot');
  const continueToGuest = bookingDialog.getByTestId('booking-next-guest');
  await continueToGuest.waitFor({ state: 'visible' });
  assert.equal(await continueToGuest.isDisabled(), false, 'selected slot enables the guest-details step');
  await continueToGuest.click();
  const bookingGuestName = bookingDialog.getByTestId('booking-guest-name');
  const bookingGuestPhone = bookingDialog.getByTestId('booking-guest-phone');
  await bookingGuestName.fill('Preview QA Guest');
  await bookingGuestPhone.fill('9876543210');
  assert.equal(await bookingGuestName.inputValue(), 'Preview QA Guest', 'booking guest name input responds');
  assert.equal(await bookingGuestPhone.inputValue(), '9876543210', 'booking guest phone input responds');
  assert.equal(await bookingDialog.getByTestId('booking-guest-email').count(), 0, 'a preview does not collect a receipt email');
  await bookingDialog.getByTestId('booking-next-payment').click();
  const previewSubmit = bookingDialog.getByTestId('booking-pay-submit');
  assert.equal(await previewSubmit.isDisabled(), true, 'template preview cannot reserve or take payment');
  assert.match(await previewSubmit.innerText(), /Demo preview.*no payment/i);

  const frameEventEntries = await liveFrame.locator('body').evaluate(() => window.__nexoraInteractionEntries || []);
  await bookingDialog.getByRole('button', { name: 'Close booking dialog' }).click();
  await bookingDialog.waitFor({ state: 'hidden' });
  page.off('request', observeTemplateBookingRequest);
  assert.deepEqual(templateBookingRequests, [], 'template booking preview performs no live slot, specialist or payment lookups');

  // Resolve every requested image inside the preview iframe before page navigation.
  // Navigating with these lazy images still in flight creates benign ERR_ABORTED noise.
  const previewImageResults = await frame.locator('img').evaluateAll(async (images) => {
    const requested = images.filter((image) => Boolean(image.currentSrc || image.src));
    return Promise.all(requested.map(async (image) => {
      // The live preview iframe contains lazy-loaded gallery/staff images. Make
      // each requested image eager and bring it into the iframe viewport before
      // decoding, so the browser doesn't abort it when the preview is closed.
      image.loading = 'eager';
      image.fetchPriority = 'low';
      image.scrollIntoView({ block: 'center', behavior: 'instant' });
      const decodeState = await Promise.race([
        image.decode().then(() => 'decoded').catch(() => 'decode-error'),
        new Promise((resolve) => setTimeout(() => resolve('timeout'), 10000)),
      ]);
      return {
        src: new URL(image.currentSrc || image.src, document.baseURI).pathname,
        complete: image.complete,
        naturalWidth: image.naturalWidth,
        decodeState,
      };
    }));
  });
  const brokenPreviewImages = previewImageResults.filter((image) =>
    !image.complete || image.naturalWidth <= 0 || image.decodeState !== 'decoded'
  );
  assert.equal(brokenPreviewImages.length, 0,
    'all requested preview-frame images must decode before navigation: '
    + brokenPreviewImages.map((image) => image.src).join(', '));

  await waitForDocumentFonts(frame.locator('body'));
  await drainVersionReads();
  await previewDialog.getByRole('button', { name: /close template preview/i }).click();
  await previewDialog.waitFor({ state: 'hidden' });
  await drainVersionReads();
  await waitForDocumentFonts(page.locator('body'));
  const homepageEventEntries = await page.evaluate(() => window.__nexoraInteractionEntries || []);

  // Product landing CTAs: check hero and closing conversion targets without
  // changing their destinations, then verify keyboard activation on the hero.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const salonResponse = await page.goto('/salon-os', { waitUntil: 'domcontentloaded' });
  assert.equal(salonResponse?.status(), 200, 'SalonOS product landing route loads');
  const productHeroMagnetic = page.locator('[data-nexora-magnetic="salonos-hero-create-website"]');
  await productHeroMagnetic.waitFor({ state: 'visible' });
  const productHeroLink = productHeroMagnetic.locator('a[href]');
  assert.equal(await productHeroLink.getAttribute('href'), '/login?auth=signup',
    'product hero CTA keeps the original sign-up destination');
  const assertMagneticMotion = async (target, label) => {
    const box = await target.boundingBox();
    assert.ok(box, label + ' wrapper is measurable');
    const beforeSize = await target.evaluate(element => ({ width: element.offsetWidth, height: element.offsetHeight }));
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 4 });
    await page.waitForTimeout(35);
    const moved = await target.evaluate(element => {
      const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform);
      return { x: matrix.m41, y: matrix.m42, active: element.dataset.magneticActive };
    });
    assert.ok(Math.abs(moved.x) > .2 || Math.abs(moved.y) > .2, label + ' responds to mouse proximity');
    assert.ok(Math.abs(moved.x) <= 8.1 && Math.abs(moved.y) <= 8.1, label + ' stays inside the 8px movement cap');
    assert.equal(moved.active, 'true', label + ' exposes subtle active feedback');
    const afterSize = await target.evaluate(element => ({ width: element.offsetWidth, height: element.offsetHeight }));
    assert.deepEqual(afterSize, beforeSize, label + ' keeps its original width and height while moving');
    await page.mouse.move(8, 8);
    await page.waitForTimeout(210);
    const reset = await target.evaluate(element => ({
      matrix: new DOMMatrixReadOnly(getComputedStyle(element).transform),
      active: element.dataset.magneticActive,
    }));
    assert.ok(Math.abs(reset.matrix.m41) < .01 && Math.abs(reset.matrix.m42) < .01,
      label + ' returns to its origin when the pointer leaves');
    assert.equal(reset.active, 'false');
  };
  await assertMagneticMotion(productHeroMagnetic, 'SalonOS hero conversion CTA');

  const productFinalMagnetic = page.locator('[data-nexora-magnetic="salonos-final-create-website"]');
  await productFinalMagnetic.scrollIntoViewIfNeeded();
  await productFinalMagnetic.waitFor({ state: 'visible' });
  assert.equal(await productFinalMagnetic.locator('a[href]').getAttribute('href'), '/login?auth=signup',
    'product closing CTA keeps the original sign-up destination');
  await assertMagneticMotion(productFinalMagnetic, 'SalonOS closing conversion CTA');

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.mouse.move(8, 8);
  await productHeroLink.focus();
  assert.equal(await productHeroLink.getAttribute('href'), '/login?auth=signup',
    'keyboard focus remains on the real native product CTA link');
  await page.keyboard.press('Enter');
  await page.waitForURL(url => url.pathname === '/login' && url.searchParams.get('auth') === 'signup');
  assert.equal(new URL(page.url()).searchParams.get('auth'), 'signup',
    'keyboard activation follows the existing product CTA destination');

  // Pricing plan CTA: the existing selection callback still persists the
  // chosen plan and billing interval, then routes to account setup for guests.
  const pricingResponse = await page.goto('/pricing', { waitUntil: 'domcontentloaded' });
  assert.equal(pricingResponse?.status(), 200, 'pricing page loads');
  const liteMagnetic = page.locator('[data-nexora-magnetic="pricing-plan-lite"]');
  await liteMagnetic.waitFor({ state: 'visible' });
  assert.equal(await page.locator('[data-nexora-magnetic^="pricing-plan-"]').count(), 4,
    'all four existing plan selection actions are opted into the magnetic wrapper');
  const liteButton = liteMagnetic.locator('button');
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-nexora-magnetic="pricing-plan-lite"] button');
    return Boolean(button && !button.disabled);
  }, null, { timeout: 10000 });
  await assertMagneticMotion(liteMagnetic, 'pricing Lite plan selection CTA');
  await liteButton.click();
  await page.waitForURL(url => url.pathname === '/login'
    && url.searchParams.get('auth') === 'signup'
    && url.searchParams.get('pricing_plan') === 'lite');
  assert.equal(new URL(page.url()).searchParams.get('pricing_plan'), 'lite',
    'the existing plan selection callback keeps the chosen plan');
  assert.equal(new URL(page.url()).searchParams.get('billing_interval'), 'annual',
    'the current yearly billing interval is preserved through plan selection');

  // Exercise both owner and customer registration forms without submitting.
  // Synthetic values remain in the browser only; no authentication or database
  // mutation is initiated by this audit.
  const ownerSignupUrl = new URL('/login?auth=signup', origin).toString();
  await drainVersionReads();
  const ownerSignupResponse = await page.goto(ownerSignupUrl, { waitUntil: 'domcontentloaded' });
  assert.equal(ownerSignupResponse?.status(), 200, 'owner signup form route loads with HTTP 200');
  await page.locator('form').first().waitFor({ state: 'visible' });
  await installInteractionObserver(page);
  // Subscribe before editing: owner name validation is debounced by the app.
  // Verify the actual read-only RPC response for the final form values before
  // navigating away, rather than cancelling an in-flight validation request.
  const ownerNameAvailabilityResponse = page.waitForResponse(response => {
    const request = response.request();
    const url = new URL(request.url());
    if (url.hostname.toLowerCase() !== supabaseHost
      || url.pathname !== '/rest/v1/rpc/studioflow_owner_signup_name_availability'
      || request.method() !== 'POST') return false;
    try {
      const body = request.postDataJSON();
      return body?.p_full_name === 'Preview QA Owner'
        && body?.p_salon_name === 'Preview QA Salon';
    } catch { return false; }
  }, { timeout: 15000 });
  // Attach a rejection handler immediately, then await the original promise
  // below so an early timeout still fails the audit.
  void ownerNameAvailabilityResponse.catch(() => {});
  await page.getByTestId('auth-full-name').fill('Preview QA Owner');
  await page.getByTestId('auth-salon-name').fill('Preview QA Salon');
  await page.getByTestId('auth-email').fill('owner-audit@example.invalid');
  await page.getByTestId('auth-password').fill('PreviewAuditPass123!');
  await page.getByRole('button', { name: 'Show password' }).click();
  assert.equal(await page.getByTestId('auth-password').getAttribute('type'), 'text',
    'owner signup password visibility toggle responds to interaction');
  await page.getByRole('button', { name: 'Hide password' }).click();
  assert.equal(await page.getByTestId('auth-password').getAttribute('type'), 'password',
    'owner signup password visibility toggle restores masking');
  const ownerFormValues = await page.locator('form').first().evaluate((form) => ({
    fields: [...form.querySelectorAll('input')].filter((input) => input.value.trim()).length,
    submitButtons: form.querySelectorAll('[data-testid="auth-submit"]').length,
  }));
  assert.ok(ownerFormValues.fields >= 4, 'owner signup name, salon, email and password fields accept input');
  assert.ok(ownerFormValues.submitButtons >= 1, 'owner signup exposes a submit control but is not submitted');
  const availabilityResponse = await ownerNameAvailabilityResponse;
  assert.equal(availabilityResponse.status(), 200, 'owner signup name availability RPC responds successfully');
  assert.equal(await availabilityResponse.finished(), null, 'owner signup name availability response completes before navigation');
  const availability = await availabilityResponse.json();
  assert.equal(typeof availability?.full_name_taken, 'boolean', 'owner full-name availability is a boolean');
  assert.equal(typeof availability?.salon_name_taken, 'boolean', 'owner salon-name availability is a boolean');
  await waitForDocumentFonts(page.locator('body'));
  const ownerEventEntries = await page.evaluate(() => window.__nexoraInteractionEntries || []);

  const customerSignupUrl = new URL('/login?customer=1&auth=signup', origin).toString();
  await drainVersionReads();
  const customerSignupResponse = await page.goto(customerSignupUrl, { waitUntil: 'domcontentloaded' });
  assert.equal(customerSignupResponse?.status(), 200, 'customer signup form route loads with HTTP 200');
  await page.locator('form').first().waitFor({ state: 'visible' });
  await installInteractionObserver(page);
  await page.getByTestId('auth-full-name').fill('Preview QA Customer');
  await page.getByTestId('auth-dob').fill('1995-01-01');
  await page.getByTestId('auth-whatsapp').fill('9876543210');
  await page.getByTestId('auth-email').fill('customer-audit@example.invalid');
  await page.getByTestId('auth-password').fill('PreviewAuditPass123!');
  const customerFormValues = await page.locator('form').first().evaluate((form) => ({
    fullName: form.querySelector('[data-testid="auth-full-name"]')?.value || '',
    birthDate: form.querySelector('[data-testid="auth-dob"]')?.value || '',
    whatsapp: form.querySelector('[data-testid="auth-whatsapp"]')?.value || '',
    email: form.querySelector('[data-testid="auth-email"]')?.value || '',
    submitButtons: form.querySelectorAll('[data-testid="auth-submit"]').length,
  }));
  assert.equal(customerFormValues.fullName, 'Preview QA Customer', 'customer signup name input responds');
  assert.equal(customerFormValues.birthDate, '1995-01-01', 'customer DOB input responds');
  assert.equal(customerFormValues.whatsapp, '9876543210', 'customer WhatsApp input responds');
  assert.equal(customerFormValues.email, 'customer-audit@example.invalid', 'customer email input responds');
  assert.ok(customerFormValues.submitButtons >= 1, 'customer signup exposes a submit control but is not submitted');
  await waitForDocumentFonts(page.locator('body'));
  const customerEventEntries = await page.evaluate(() => window.__nexoraInteractionEntries || []);

  await drainVersionReads();
  const eventEntries = [
    ...homepageEventEntries,
    ...ownerEventEntries,
    ...customerEventEntries,
  ];
  const interactionDurations = [...eventEntries, ...frameEventEntries]
    .map((entry) => Number(entry.duration))
    .filter((duration) => Number.isFinite(duration) && duration > 0)
    .sort((a, b) => a - b);
  const p75Index = interactionDurations.length
    ? Math.min(interactionDurations.length - 1, Math.ceil(interactionDurations.length * 0.75) - 1)
    : -1;
  const p75 = p75Index >= 0 ? interactionDurations[p75Index] : null;
  const longTasks = await page.evaluate(() => window.__nexoraLongTasks || []);
  const unverifiedAbortedPreviewImages = [...abortedPreviewImagePaths].filter((path) => {
    const response = webpResponses.get(path);
    return !response || response.status !== 200 || !/^image\/webp(?:;|$)/i.test(response.contentType);
  });
  const result = {
    templatesChecked: imageStats.length,
    webpResponses: webpResponses.size,
    ownerSignupFormFieldsChecked: 4,
    customerSignupFormFieldsChecked: 5,
    bookingGuestFormFieldsChecked: 2,
    bookingSlotSelected: selectedSlotTime,
    bookingSubmitted: false,
    templateBookingRemoteRequests: templateBookingRequests.length,
    previewFrameImagesChecked: previewImageResults.length,
    interactionEventEntries: interactionDurations.length,
    syntheticInteractionP75Ms: p75 === null ? 'not supported by this Chromium runtime' : Number(p75.toFixed(2)),
    longestObservedTaskMs: longTasks.length ? Number(Math.max(...longTasks).toFixed(2)) : 0,
    blockedMutations: writeRequests.length,
    previewThirdPartyFixtures: ['Tawk support widget loader (isolated from Vercel Preview test)'],
    allowedReadOnlyPostRequests: readOnlyPostRequests.length,
    syntheticSupabaseReads: syntheticSupabaseReads.length,
    unexpectedSupabaseRequests: unexpectedSupabaseRequests.length,
    readOnlyPostRequestTypes: readOnlyPostRequests.map((entry) => entry.replace(/^POST [^ ]+/, 'POST <Supabase endpoint>')),
    failedRequests: failedRequests.length,
    abortedResponsiveWebpRequests: abortedPreviewImagePaths.size,
    abortedResponsiveWebpRequestsLaterVerified: abortedPreviewImagePaths.size - unverifiedAbortedPreviewImages.length,
    unverifiedAbortedPreviewImages,
    pageErrors: pageErrors.length,
    pageErrorDetails: pageErrors.map(safePageError),
  };
  // Emit safe diagnostics before assertions so a failed CI run still shows
  // the exact failed host/path and blocked mutation endpoints without tokens.
  console.log(JSON.stringify({
    status: 'DIAGNOSTICS',
    ...result,
    failedRequestDetails: failedRequests,
    blockedMutationDetails: writeRequests,
    blockedBeforeBackendDetails: blockedMutationRequests,
    allowedReadOnlyPostDetails: readOnlyPostRequests,
    syntheticSupabaseReadDetails: syntheticSupabaseReads,
    unexpectedSupabaseRequestDetails: unexpectedSupabaseRequests,
  }, null, 2));
  if (p75 !== null) assert.ok(p75 <= 200, 'synthetic browser interaction p75 is within the 200 ms responsiveness target (' + p75.toFixed(2) + ' ms)');
  assert.deepEqual(unexpectedSupabaseRequests, [], 'all Supabase reads are explicitly fixture-backed: ' + unexpectedSupabaseRequests.join(', '));
  assert.equal(blockedMutationRequests.length, 0,
    'unexpected app/Supabase writes were blocked locally before reaching a backend: ' + blockedMutationRequests.join(', '));
  assert.equal(writeRequests.length, 0,
    'the preview interaction audit performs no app/Supabase mutations or test transactions: ' + writeRequests.join(', '));
  assert.deepEqual(unverifiedAbortedPreviewImages, [],
    'every superseded responsive WebP request must be backed by a successful HTTP 200 image/webp response');
  assert.equal(failedRequests.length, 0, 'all non-superseded browser requests succeed');
  assert.equal(pageErrors.length, 0, 'browser reports no unhandled page errors');
  console.log(JSON.stringify({ status: 'PASS', ...result }, null, 2));
  console.log('NOTE: Event Timing is a synthetic preview measurement, not field INP from real production users.');
} catch (error) {
  // Publish a bounded failure identity so the PR check carries the failing
  // assertion without the unreadable job log: the source line and error class
  // only — never page text, URLs, tokens or request headers.
  try {
    const line = Number(String(error?.stack || '').match(/verify-nexora-interaction-responsiveness\.mjs:(\d+):\d+/)?.[1] || 0);
    const report = {
      status: 'FAIL',
      kind: error?.code === 'ERR_ASSERTION' ? 'assertion'
        : error?.name === 'TimeoutError' ? 'timeout' : 'other',
      line: Number.isInteger(line) && line > 0 && line < 10000 ? line : null,
      staticMessage: String(error?.message || '')
        // Drop anything value-like before publishing: quoted values, URLs,
        // emails, numbers and host names could carry page or account data.
        .replace(/https?:\/\/\S+/g, '<url>')
        .replace(/[\w.+-]+@[\w.-]+/g, '<email>')
        .replace(/'[^']*'/g, "'<value>'")
        .replace(/[\w-]+\.vercel\.app/gi, '<host>')
        .replace(/\b\d{3,}\b/g, '<n>')
        .slice(0, 160),
    };
    const dir = process.env.E2E_ARTIFACTS_DIR;
    if (dir) {
      const { mkdirSync, writeFileSync } = await import('node:fs');
      const { join } = await import('node:path');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'interaction-report.json'), JSON.stringify(report) + '\n');
    }
  } catch {}
  throw error;
} finally {
  await browser.close();
}
