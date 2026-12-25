import assert from 'node:assert/strict';
import { collectBrowserDiagnostics, writeBrowserDiagnostics } from './browser-failure-details.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const previewUrl = (process.env.PREVIEW_URL || '').trim().replace(/\/+$/, '');
const vercelBypassSecret = (process.env.VERCEL_AUTOMATION_BYPASS_SECRET || '').trim();
const offlineOriginOnly = process.env.E2E_OFFLINE_ORIGIN_ONLY === '1';
const strictAudits = process.env.STUDIOFLOW_REQUIRE_BROWSER_AUDITS === '1';
const pwRoot = process.env.PLAYWRIGHT_PACKAGE_ROOT;
const artifactsDir = resolve(process.env.E2E_ARTIFACTS_DIR || 'test-results/preview-browser-e2e');
const screenshotsDir = join(artifactsDir, 'screenshots');
const tracesDir = join(artifactsDir, 'traces');
const missingPrerequisites = [
  ...(!previewUrl ? ['PREVIEW_URL'] : []),
  ...(!pwRoot || !existsSync(join(pwRoot, 'node_modules/playwright/package.json')) ? ['PLAYWRIGHT_PACKAGE_ROOT (pinned Playwright package)'] : []),
];
if (missingPrerequisites.length && !strictAudits) {
  console.log(`SKIPPED: Preview browser E2E requires ${missingPrerequisites.join(', ')}; no browser run or artifacts were created.`);
  process.exit(0);
}
mkdirSync(screenshotsDir, { recursive: true });
mkdirSync(tracesDir, { recursive: true });
const report = {
  overallStatus: 'FAIL',
  testMode: offlineOriginOnly ? 'read-only-preview-smoke (offline-origin-only)' : 'read-only-preview-smoke',
  backendIntegration: 'synthetic SSR, public-catalogue and RPC fixtures; hosted Supabase is never contacted and no backend writes are allowed',
  previewUrl: previewUrl || null,
  blockedWriteRequests: [],
  stubbedExternalRequests: [],
  stubbedAuraRpcRequests: [],
  stubbedCheckoutRequests: [],
  stubbedAppVersionRequests: [],
  abortedAppVersionRequests: [],
  unexpectedCheckoutStatusRequests: [],
  checkoutLaunches: [],
  checkoutLifecycleChecks: [],
  subscriptionConfirmationChecks: [],
  activeSubscriptionLockChecks: [],
  processedOrderChecks: [],
  expectedCheckoutConflictResponses: 0,
  expectedHandledCheckoutConflicts: [],
  ownerBillingSnapshotRequests: [],
  allowedReadOnlyRpcRequests: [],
  publicTableReadRequests: [],
  publicTableReadIdentityChecks: [],
  unexpectedSupabaseRequests: [],
  stubbedAuthUserRequests: [],
  failedRequests: [],
  consoleErrors: [],
  pageErrors: [],
  viewports: [],
  pricingViewports: [],
  storefrontSsrProbe: null,
  storefrontDirectApiProbe: null,
  existingApiProbe: null,
  storefrontPublishedProbe: null,
};
const summaryPath = join(artifactsDir, 'summary.md');
const reportPath = join(artifactsDir, 'report.json');
function saveReport() {
  writeFileSync(reportPath, JSON.stringify(report, null, 2));
  const summary = [
    `## Preview Browser E2E (${report.overallStatus})`,
    '',
    `- Test mode: ${report.testMode}`,
    `- Backend integration: ${report.backendIntegration}`,
    `- Preview URL: ${report.previewUrl || 'missing'}`,
    `- Blocked backend write requests: ${report.blockedWriteRequests.length}`,
    `- Failed requests: ${report.failedRequests.length}`,
    `- App-version fixture requests: ${report.stubbedAppVersionRequests.length}`,
    `- Aborted app-version requests: ${report.abortedAppVersionRequests.length}`,
    `- Unexpected Supabase requests: ${report.unexpectedSupabaseRequests.length}`,
    `- Synthetic Auth user fixtures: ${report.stubbedAuthUserRequests.length}`,
    `- Anonymous public table reads: ${report.publicTableReadRequests.length}`,
    `- Console errors: ${report.consoleErrors.length}`,
    `- Page errors: ${report.pageErrors.length}`,
  ].join('\n') + '\n';
  writeFileSync(summaryPath, summary);
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, summary, { flag: 'a' });
}
if (!previewUrl) {
  report.reason = 'PREVIEW_URL was empty; the deployed preview could not be tested.';
  saveReport();
  console.error(report.reason);
  process.exit(1);
}

if (!pwRoot || !existsSync(join(pwRoot, 'node_modules/playwright/package.json'))) {
  report.reason = 'Pinned Playwright installation was not found.';
  saveReport();
  console.error(report.reason);
  process.exit(1);
}
const require = createRequire(join(pwRoot, 'package.json'));
const { chromium } = require('playwright');
let sparticuzPackage = null;
try {
  sparticuzPackage = require('@sparticuz/chromium');
} catch {
  // Optional: standard Playwright-managed Chromium is used in CI.
}
const sparticuzChromium = sparticuzPackage?.default ?? sparticuzPackage;
const libraryArchive = join(pwRoot, 'node_modules/@sparticuz/chromium/bin/al2023.tar.br');
const libraryDirectory = join(tmpdir(), 'al2023', 'lib');
if (sparticuzPackage?.inflate && existsSync(libraryArchive) && !existsSync(join(libraryDirectory, 'libnspr4.so'))) {
  await sparticuzPackage.inflate(libraryArchive);
}
if (sparticuzPackage && existsSync(join(libraryDirectory, 'libnspr4.so'))) {
  process.env.LD_LIBRARY_PATH = [libraryDirectory, process.env.LD_LIBRARY_PATH]
    .filter(Boolean)
    .join(':');
}
const launchOptions = { headless: true };
if (sparticuzChromium) {
  // Drop --single-process so sequential browser contexts across viewports
  // do not terminate the shared Chromium headless shell.
  launchOptions.args = sparticuzChromium.args.filter((arg) => arg !== '--single-process');
  launchOptions.executablePath = process.env.CHROMIUM_EXECUTABLE ?? await sparticuzChromium.executablePath();
} else if (process.env.CHROMIUM_EXECUTABLE) {
  launchOptions.executablePath = process.env.CHROMIUM_EXECUTABLE;
}
const browser = await chromium.launch(launchOptions);
const safeEndpoint = (raw) => { try { const url = new URL(raw); return url.origin + url.pathname; } catch { return 'invalid-url'; } };
const previewOrigin = new URL(previewUrl).origin;
let activeStage = 'startup';
let activePage;
const detailedEvents = [];
const previewOriginUrl = new URL(previewUrl);
const previewHostname = previewOriginUrl.hostname.toLowerCase();
const localAudit = process.env.STUDIOFLOW_LOCAL_AUDIT === '1';
const expectedSsrLookup = offlineOriginOnly ? 'local-fixture' : 'preview-fixture';
const ssrFixtureQuery = offlineOriginOnly ? '' : '&__studioflow_ssr_fixture=1';
const previewOwnerId = '00000000-0000-4000-8000-000000000001';
const previewOwnerProfile = { full_name: 'Preview Billing Owner', salon_name: 'Preview Billing Workspace' };
if (offlineOriginOnly) assert.ok(localAudit, 'offline-origin-only browser audits require the local SSR fixture guard');
if (localAudit) {
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(previewHostname),
    'local subscription checkout E2E is restricted to loopback hosts');
  assert.equal(previewOriginUrl.protocol, 'http:',
    'local subscription checkout E2E must use the local HTTP preview server');
} else {
  assert.match(
    previewHostname,
    /^studioflow-[a-z0-9-]+-templateapp67-oss-projects\.vercel\.app$/i,
    'subscription checkout E2E must run only on a scoped StudioFlow Vercel Preview origin',
  );
}
const publicTableReadPaths = new Set([
  '/rest/v1/business_categories',
  '/rest/v1/features',
  '/rest/v1/landing_sections',
  '/rest/v1/site_settings',
  '/rest/v1/faqs',
  '/rest/v1/navigation_items',
  '/rest/v1/promotional_creatives',
  '/rest/v1/pricing_plans',
  '/rest/v1/plan_features',
  '/rest/v1/feature_categories',
  '/rest/v1/testimonials',
]);
try {
  for (const viewport of [{ width: 1440, height: 960 }, { width: 390, height: 844 }]) {
    // Keep service-worker fetches visible to the route interceptor so the
    // deployment-protection bypass header reaches every Preview request.
    const context = await browser.newContext({ viewport, serviceWorkers: 'block', baseURL: previewOrigin });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: previewOrigin });
    // Keep Supabase Realtime on the same offline boundary as its HTTP fixtures.
    // Without connectToServer(), Playwright handles this socket entirely in-browser.
    await context.routeWebSocket(
      url => url.hostname.endsWith('.supabase.co') && url.pathname === '/realtime/v1/websocket',
      () => {},
    );
    // A saved language preference must be applied after hydration, not while
    // React is producing the first client tree.
    await context.addInitScript(() => {
      // Playwright creates an initial about:blank page with an opaque origin;
      // localStorage access there throws SecurityError. Seed only real web origins.
      if (window.location.protocol === 'https:' || window.location.protocol === 'http:') {
        try { window.localStorage.setItem('nexora-website-language', 'hi'); } catch { /* storage may be disabled */ }
      }
    });
    await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
    const page = await context.newPage();
    // Every pricing document must finish the read-only app-version fixture before
    // the test starts another navigation. Keep each page.goto destination literal
    // so test data can never become a browser navigation target.
    const waitForAppVersionFixture = () => page.waitForResponse((response) => {
      try {
        const target = new URL(response.url());
        return response.request().method().toUpperCase() === 'GET'
          && target.origin === previewOrigin
          && target.pathname === '/app-version.json'
          && response.status() === 200
          && response.headers()['x-studioflow-preview-fixture'] === 'app-version';
      } catch {
        return false;
      }
    }, { timeout: 15000 });
    const testPaymentId = 'pay_PreviewSandbox01';
    const testPayment = {
      payment_id: testPaymentId, order_id: 'order_preview_stub', amount_paise: 2499000,
      currency: 'INR', paid_at: '2026-12-04T10:00:00Z', payment_method: 'upi',
    };
    const livePaymentId = 'pay_PreviewLive01';
    activePage = page;
    detailedEvents.push(collectBrowserDiagnostics(page));
    let releaseFirstCreateOrder;
    const firstCreateOrderGate = new Promise(resolve => { releaseFirstCreateOrder = resolve; });
    let firstCreateOrderHeld = false;
    let releaseVerificationResponse;
    const verificationResponseGate = new Promise(resolve => { releaseVerificationResponse = resolve; });
    const activeTermStartsAt = new Date(Date.now());
    const activeTermEndsAt = new Date(activeTermStartsAt.getTime() + (365 * 86_400_000));
    const activeSummaryDate = (value) => new Intl.DateTimeFormat('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata',
    }).format(value);
    const confirmationDate = (value) => new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium', timeZone: 'Asia/Kolkata',
    }).format(value);
    // Start checkout coverage without an active term, then switch to an active fixture for lock assertions.
    let ownerBillingSnapshotMode = 'none';
    let checkoutCreateOrderResponseMode = 'success';
    const expectedFixtureConflictConsoleCounts = new Map();
    page.on('response', (response) => {
      if (response.status() !== 409 || response.request().method().toUpperCase() !== 'POST') return;
      try {
        const source = new URL(response.url());
        if (source.origin !== 'https://zilwgiuiygqqardzutxi.supabase.co'
          || source.pathname !== '/functions/v1/studioflow-subscriptions'
          || response.headers()['x-studioflow-preview-fixture'] !== 'subscription-order-conflict') return;
        const key = source.origin + source.pathname;
        expectedFixtureConflictConsoleCounts.set(key, (expectedFixtureConflictConsoleCounts.get(key) || 0) + 1);
      } catch {
        // Malformed or non-fixture responses are never treated as expected.
      }
    });
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      const location = msg.location();
      let isSubscriptionEndpoint = false;
      try {
        const source = new URL(location.url);
        isSubscriptionEndpoint = source.hostname === 'zilwgiuiygqqardzutxi.supabase.co'
          && source.pathname === '/functions/v1/studioflow-subscriptions';
      } catch {
        isSubscriptionEndpoint = false;
      }
      // The duplicate-order path deliberately returns HTTP 409. That is a
      // handled business response, not an unhandled browser console failure.
      const fixtureConflictKey = location.url
        ? (() => { try { const source = new URL(location.url); return source.origin + source.pathname; } catch { return ''; } })()
        : '';
      const fixtureConflictCount = expectedFixtureConflictConsoleCounts.get(fixtureConflictKey) || 0;
      if (checkoutCreateOrderResponseMode === 'processed'
        && isSubscriptionEndpoint
        && fixtureConflictCount > 0
        && msg.text().includes('409 (Conflict)')) {
        expectedFixtureConflictConsoleCounts.set(fixtureConflictKey, fixtureConflictCount - 1);
        report.expectedHandledCheckoutConflicts.push({ width: viewport.width, status: 409 });
        return;
      }
      report.consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => report.pageErrors.push(err.message));
    page.on('requestfailed', (req) => {
      const host = (() => { try { return new URL(req.url()).hostname.toLowerCase(); } catch { return ''; } })();
      // Clarity analytics is intentionally blocked in this read-only browser
      // test; its client-aborted telemetry is not an application network error.
      if (host === 'clarity.ms' || host.endsWith('.clarity.ms') || host === 'c.bing.com') return;
      const failure = req.failure()?.errorText || 'request failed';
      let requestUrl = null;
      try { requestUrl = new URL(req.url()); } catch { /* malformed URLs remain failures below */ }
      if (req.method().toUpperCase() === 'GET'
        && requestUrl?.origin === previewOrigin
        && requestUrl.pathname === '/app-version.json') {
        report.abortedAppVersionRequests.push({
          endpoint: safeEndpoint(req.url()),
          error: failure,
        });
      }
      report.failedRequests.push({ endpoint: safeEndpoint(req.url()), error: failure });
    });
    await page.route('**/*', async (route) => {
      const req = route.request();
      const method = req.method().toUpperCase();
      const requestUrl = new URL(req.url());
      if (method === 'GET'
        && requestUrl.origin === previewOrigin
        && requestUrl.pathname === '/app-version.json') {
        const previewCommit = String(process.env.GITHUB_SHA || process.env.RENDER_GIT_COMMIT || '').trim();
        const version = `local-${previewCommit ? previewCommit.slice(0, 16) : 'preview-fixture'}`;
        report.stubbedAppVersionRequests.push({ endpoint: safeEndpoint(req.url()), version, width: viewport.width });
        await route.fulfill({
          status: 200,
          contentType: 'application/json; charset=utf-8',
          headers: {
            'cache-control': 'no-store',
            'x-studioflow-preview-fixture': 'app-version',
          },
          body: JSON.stringify({ version }),
        });
        return;
      }
      const isClarityTelemetry = method === 'POST'
        && (requestUrl.hostname === 'clarity.ms' || requestUrl.hostname.endsWith('.clarity.ms'))
        && requestUrl.pathname === '/collect';
      if (isClarityTelemetry) {
        // The test is read-only: block external analytics beacons silently,
        // without treating them as backend data mutations.
        await route.abort('blockedbyclient');
        return;
      }
      if (method === 'GET'
        && requestUrl.hostname === 'checkout.razorpay.com'
        && requestUrl.pathname === '/v1/checkout.js') {
        // Pricing-page SDK preloading is exercised without contacting Razorpay
        // or creating an order/payment in this read-only preview smoke.
        report.stubbedExternalRequests.push(safeEndpoint(req.url()));
        await route.fulfill({
          status: 200,
          contentType: 'application/javascript; charset=utf-8',
          body: `window.__razorpayCheckoutInstances = []; window.Razorpay = window.Razorpay || function RazorpayPreviewStub(options) { const instance = { options, open: function () { if (window.__razorpayDismissDuringOpen) { window.__razorpayDismissDuringOpen = false; this.options.modal?.ondismiss?.(); } window.__razorpayModalOpenedAt = performance.now(); window.__razorpayModalOpenCount = (window.__razorpayModalOpenCount || 0) + 1; } }; window.__razorpayCheckoutInstances.push(instance); return instance; };`,
        });
        return;
      }
      if (requestUrl.origin === 'https://zilwgiuiygqqardzutxi.supabase.co'
        && requestUrl.pathname === '/functions/v1/studioflow-subscriptions') {
        if (method === 'OPTIONS') {
          const requestedHeaders = req.headers()['access-control-request-headers']
            || 'authorization, apikey, content-type, x-client-info';
          await route.fulfill({
            status: 204,
            headers: {
              'access-control-allow-origin': previewOrigin,
              'access-control-allow-methods': 'POST, OPTIONS',
              'access-control-allow-headers': requestedHeaders,
              'access-control-max-age': '600',
              vary: 'Origin',
            },
          });
          return;
        }
        if (method === 'POST') {
          const payload = req.postDataJSON() || {};
          if (payload.action === 'status') {
            report.unexpectedCheckoutStatusRequests.push('status');
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              headers: { 'access-control-allow-origin': previewOrigin },
              body: JSON.stringify({
                success: true, mode: 'test', configured: true,
                gateway_configured: true, webhook_configured: true,
                database_safe: true, checkout_enabled: true, auth_verified: true,
              }),
            });
            return;
          }
          if (payload.action === 'order_status') {
            report.stubbedCheckoutRequests.push({ action: 'order_status' });
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              headers: { 'access-control-allow-origin': previewOrigin },
              body: JSON.stringify({
                success: true,
                order: {
                  order_id: 'order_previewStub',
                  status: 'cancelled',
                  payment_attempt_status: null,
                  payment_id: null,
                },
              }),
            });
            return;
          }
          if (payload.action === 'create_order') {
            report.stubbedCheckoutRequests.push({
              action: payload.action,
              plan: payload.plan,
              period: payload.period,
            });
            if (!firstCreateOrderHeld) {
              firstCreateOrderHeld = true;
              await firstCreateOrderGate;
            }
            if (checkoutCreateOrderResponseMode === 'processed') {
              report.expectedCheckoutConflictResponses += 1;
              await route.fulfill({
                status: 409,
                contentType: 'application/json',
                headers: {
                  'access-control-allow-origin': previewOrigin,
                  'x-studioflow-preview-fixture': 'subscription-order-conflict',
                },
                body: JSON.stringify({
                  error: 'ORDER_ALREADY_PROCESSED',
                  message: 'This subscription order is already processed or is no longer open. Please do not pay again using this same order. Check your active plan and billing history first. This is different from choosing a new plan while your current subscription is active.',
                  request_id: 'req_preview_processed_123456',
                  order_id: 'order_previewprocessed123456',
                  subscription_order_id: 'a2a72e5e-4c6c-46f7-9e2f-e7de5acfa321',
                  order_status: 'paid',
                  requested_plan: String(payload.plan || 'standard'),
                  requested_period: String(payload.period || 'annual'),
                }),
              });
              return;
            }
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              headers: { 'access-control-allow-origin': previewOrigin },
              body: JSON.stringify({
                success: true,
                mode: 'test',
                key_id: 'rzp_test_preview_stub',
                order_id: 'order_previewStub',
                amount: 2499000,
                currency: 'INR',
              }),
            });
            return;
          }
          if (payload.action === 'verify_payment') {
            report.stubbedCheckoutRequests.push({ action: payload.action });
            await verificationResponseGate;
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              headers: { 'access-control-allow-origin': previewOrigin },
              body: JSON.stringify({
                success: true,
                result: {
                  test_payment_recorded: true,
                  ...(viewport.width === 1440 ? { receipt: testPayment } : {}),
                  live_subscription_activated: false,
                  live_invoice_issued: false,
                },
              }),
            });
            return;
          }
        }
      }
      if (method === 'POST'
        && requestUrl.hostname === 'zilwgiuiygqqardzutxi.supabase.co'
        && requestUrl.pathname === '/rest/v1/rpc/get_subscription_payment_receipt_context') {
        report.allowedReadOnlyRpcRequests.push({ method, endpoint: safeEndpoint(req.url()) });
        const requestedPaymentId = req.postDataJSON()?.p_provider_payment_id;
        if (requestedPaymentId !== livePaymentId) {
          await route.fulfill({ status: 200, json: null });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json; charset=utf-8',
          headers: { 'access-control-allow-origin': previewOrigin, 'access-control-allow-credentials': 'true', vary: 'Origin' },
          body: JSON.stringify({
            payment_id: livePaymentId,
            order_id: 'order_PreviewLive01',
            payment_source: 'prepaid_order',
            plan_version: 1,
            price_paise: 2499000,
            remaining_days: 365,
            manual_renewal_due_at: activeTermEndsAt.toISOString(),
            recurring_mandate_verified: false,
            next_scheduled_debit_at: null,
            entitlements: {
              features: { 'mini-website': true, 'online-booking': true, 'service-billing': true, 'whatsapp-api': true },
              limits: { active_staff: { configured: true, maximum: 8, unlimited: false, unit: 'seats', used: 3 } },
              commission_bps: 0,
            },
            amount_paise: 2499000,
            currency: 'INR',
            paid_at: activeTermStartsAt.toISOString(),
            plan_key: 'standard',
            billing_period: 'annual',
            starts_at: activeTermStartsAt.toISOString(),
            ends_at: activeTermEndsAt.toISOString(),
            tax_invoice: { status: 'not_issued' },
          }),
        });
        return;
      }
      if (method === 'POST'
        && requestUrl.hostname === 'zilwgiuiygqqardzutxi.supabase.co'
        && requestUrl.pathname === '/rest/v1/rpc/studioflow_owner_billing') {
        report.ownerBillingSnapshotRequests.push(safeEndpoint(req.url()));
        // The checkout lifecycle uses a no-active snapshot first. The mode
        // switches to an active Standard term before lock/confirmation assertions.
        const snapshot = ownerBillingSnapshotMode === 'active'
          ? {
            status: 'active',
            current_term: {
              id: 'term_preview_active_standard',
              plan_key: 'standard',
              version: 1,
              billing_period: 'annual',
              price_paise: 2499000,
              currency: 'INR',
              starts_at: activeTermStartsAt.toISOString(),
              ends_at: activeTermEndsAt.toISOString(),
              remaining_days: Math.max(0, Math.ceil((activeTermEndsAt.getTime() - Date.now()) / 86_400_000)),
            },
            entitlements: {
              features: {
                'mini-website': true,
                'online-booking': true,
                'service-billing': true,
                'whatsapp-api': true,
                'priority-support': false,
                branches: false,
              },
              limits: {
                ai_credits: { configured: false },
                active_staff: { maximum: 8 },
                whatsapp_credits: { configured: false },
              },
              commission_bps: 0,
            },
            trial_eligible: false,
            history: [],
            payments: [{
              id: 'fixture-live-capture', provider: 'razorpay', provider_reference: livePaymentId,
              entry_kind: 'capture', workspace_term_id: 'term_preview_active_standard',
            }],
            billing_profile: null,
            usage: { active_staff: 3, staff_limit: 8 },
            commission_bps: 0,
          }
          : {
            status: 'none',
            current_term: null,
            entitlements: { features: {}, limits: {}, commission_bps: 0 },
            trial_eligible: true,
            history: [],
            payments: [],
            billing_profile: null,
            usage: { active_staff: 0, staff_limit: null },
            commission_bps: 0,
          };
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(snapshot),
        });
        return;
      }
      if (method === 'POST' && requestUrl.hostname === 'zilwgiuiygqqardzutxi.supabase.co') {
        const auraFixtures = {
          '/rest/v1/rpc/get_aura_template_sections': {},
          '/rest/v1/rpc/studioflow_aura_public_offers': { found: true, templateId: 'unisex_salon', offers: [] },
        };
        if (Object.hasOwn(auraFixtures, requestUrl.pathname)) {
          // The optional Aura RPCs are outside this storefront smoke contract.
          // In particular, the offers RPC can seed demo rows on a read.
          report.stubbedAuraRpcRequests.push(safeEndpoint(req.url()));
          await route.fulfill({ status: 200, json: auraFixtures[requestUrl.pathname] });
          return;
        }
      }
      const reviewedReadOnlyRpc = method === 'POST'
        && requestUrl.hostname === 'zilwgiuiygqqardzutxi.supabase.co'
        && [
          '/rest/v1/rpc/studioflow_list_reviews',
          '/rest/v1/rpc/studioflow_tawk_public_config',
          '/rest/v1/rpc/studioflow_public_commercial_catalog',
          '/rest/v1/rpc/studioflow_owner_route_history',
        ].includes(requestUrl.pathname);
      if (reviewedReadOnlyRpc) {
        // These stable read RPCs use fixed fixtures in every browser run so
        // Preview validation never reads production reviews, configuration,
        // commercial catalogues or owner settlement history.
        const previewRpcFixtures = {
          '/rest/v1/rpc/studioflow_list_reviews': { reviews: [], ownReview: null, canReview: false },
          '/rest/v1/rpc/studioflow_tawk_public_config': {},
          '/rest/v1/rpc/studioflow_public_commercial_catalog': [],
          '/rest/v1/rpc/studioflow_owner_route_history': [],
        };
        report.stubbedExternalRequests.push(safeEndpoint(req.url()));
        await route.fulfill({
          status: 200,
          contentType: 'application/json; charset=utf-8',
          headers: {
            'access-control-allow-origin': previewOrigin,
            'access-control-allow-credentials': 'true',
            vary: 'Origin',
          },
          body: JSON.stringify(previewRpcFixtures[requestUrl.pathname]),
        });
        return;
      }
      const isProjectRequest = requestUrl.origin === 'https://zilwgiuiygqqardzutxi.supabase.co';
      if (isProjectRequest && method === 'OPTIONS') {
        // Answer every Supabase preflight locally. The subsequent request is
        // fulfilled by a fixture or rejected as unexpected; no project is contacted.
        const requestedHeaders = req.headers()['access-control-request-headers']
          || 'apikey,authorization,content-type,x-client-info';
        await route.fulfill({
          status: 204,
          headers: {
            'access-control-allow-origin': previewOrigin,
            'access-control-allow-methods': 'GET, POST, HEAD, OPTIONS',
            'access-control-allow-headers': requestedHeaders,
            'access-control-allow-credentials': 'true',
            'access-control-max-age': '600',
            vary: 'Origin',
          },
        });
        return;
      }
      if (isProjectRequest && method === 'POST'
        && requestUrl.pathname === '/rest/v1/rpc/studioflow_public_branches') {
        report.stubbedExternalRequests.push(safeEndpoint(req.url()));
        await route.fulfill({
          status: 200,
          contentType: 'application/json; charset=utf-8',
          headers: {
            'access-control-allow-origin': previewOrigin,
            'access-control-allow-credentials': 'true',
            vary: 'Origin',
          },
          body: '[]',
        });
        return;
      }
      if (isProjectRequest && method === 'POST'
        && requestUrl.pathname === '/rest/v1/rpc/studioflow_ziya_public_offers_and_loyalty') {
        report.stubbedExternalRequests.push(safeEndpoint(req.url()));
        await route.fulfill({
          status: 200,
          contentType: 'application/json; charset=utf-8',
          headers: {
            'access-control-allow-origin': previewOrigin,
            'access-control-allow-credentials': 'true',
            vary: 'Origin',
          },
          body: JSON.stringify({
            found: true,
            slug: 'nexora-ssr-preview-published-fixture',
            promotions: [],
            loyalty: { settings: null, rewards: [] },
            customer: null,
          }),
        });
        return;
      }
      if (isProjectRequest && method === 'GET'
        && requestUrl.pathname === '/rest/v1/public_salon_websites') {
        // A real published-site read is never allowed in this PR browser test.
        // Answer only for the synthetic fixture slug returned by the guarded
        // SSR route; all other requested slugs return an empty result.
        const requestHeaders = { ...req.headers() };
        delete requestHeaders.authorization;
        assert.ok(requestHeaders.apikey, 'Synthetic public-site reads retain only the publishable API key');
        const slugFilter = requestUrl.searchParams.get('slug') || '';
        const matchesFixture = !slugFilter || slugFilter === 'eq.nexora-ssr-preview-published-fixture';
        const fixtureRow = {
          slug: 'nexora-ssr-preview-published-fixture',
          content: {
            profile: {
              businessName: 'NEXORA Offline SSR Fixture Salon',
              businessType: 'hair_salon',
              city: 'Jaipur',
              address: 'Offline SSR fixture only',
              tagline: 'A synthetic salon used by isolated preview verification.',
              serviceCatalogueInitialized: true,
            },
            services: [{
              id: 'offline-ssr-service-1',
              name: 'Offline Signature Haircut',
              description: 'A deterministic renderer test service.',
              category: 'Haircut',
              price: 500,
              durationMinutes: 45,
            }],
            stylists: [],
            gallery: [],
            policies: {},
            branding: {},
            loyaltyConfig: {},
            clients: [],
          },
          published_at: '2026-12-01T00:00:00.000Z',
        };
        const objectResponse = (requestHeaders.accept || '').includes('application/vnd.pgrst.object+json');
        const body = matchesFixture
          ? objectResponse ? JSON.stringify(fixtureRow) : JSON.stringify([fixtureRow])
          : objectResponse ? 'null' : '[]';
        const endpoint = safeEndpoint(req.url());
        report.publicTableReadRequests.push(endpoint);
        report.publicTableReadIdentityChecks.push({
          endpoint,
          authorizationRemoved: true,
          publishableKeyPresent: true,
          fixtureBacked: true,
          offlineFixture: offlineOriginOnly,
        });
        await route.fulfill({
          status: 200,
          contentType: 'application/json; charset=utf-8',
          headers: {
            'access-control-allow-origin': previewOrigin,
            'access-control-allow-credentials': 'true',
            vary: 'Origin',
          },
          body,
        });
        return;
      }
      const publicTableRead = method === 'GET'
        && isProjectRequest
        && publicTableReadPaths.has(requestUrl.pathname);
      if (publicTableRead) {
        // The test seeds a synthetic owner token only to exercise the pricing
        // checkout hand-off. It is not a real Supabase JWT and must never be
        // attached to public marketing reads. Preserve the publishable-key
        // identity, but fulfill all catalogue reads from fixtures in both modes.
        const headers = { ...req.headers() };
        delete headers.authorization;
        assert.equal(headers.authorization, undefined,
          'Public landing table reads must never carry the synthetic owner authorization');
        assert.ok(headers.apikey, 'Public landing table reads retain the publishable API key');
        const endpoint = safeEndpoint(req.url());
        report.publicTableReadRequests.push(endpoint);
        report.publicTableReadIdentityChecks.push({
          endpoint,
          authorizationRemoved: true,
          publishableKeyPresent: true,
          fixtureBacked: true,
          offlineFixture: offlineOriginOnly,
        });
        {
          // Four synthetic plan rows exercise the dependent plan_features
          // read. The landing provider still owns the approved visible prices.
          const offlinePlanRows = [
            { id: 'offline-plan-lite', plan_key: 'lite', name: 'Lite', tagline: null, description: null, price_monthly: '832.29', price_yearly: '7990.00', currency: 'INR', monthly_billing_label: null, yearly_billing_label: null, yearly_discount_label: '20%', cta_label: 'Continue with Lite', cta_href: null, is_recommended: false, display_order: 1, is_active: true, is_published: true },
            { id: 'offline-plan-grow', plan_key: 'grow', name: 'Grow', tagline: null, description: null, price_monthly: '1665.56', price_yearly: '14990.00', currency: 'INR', monthly_billing_label: null, yearly_billing_label: null, yearly_discount_label: '25%', cta_label: 'Continue with Grow', cta_href: null, is_recommended: false, display_order: 2, is_active: true, is_published: true },
            { id: 'offline-plan-standard', plan_key: 'standard', name: 'Standard', tagline: null, description: null, price_monthly: '2975.00', price_yearly: '24990.00', currency: 'INR', monthly_billing_label: null, yearly_billing_label: null, yearly_discount_label: '30%', cta_label: 'Continue with Standard', cta_href: null, is_recommended: true, display_order: 3, is_active: true, is_published: true },
            { id: 'offline-plan-premium', plan_key: 'premium', name: 'Premium', tagline: null, description: null, price_monthly: '6943.06', price_yearly: '49990.00', currency: 'INR', monthly_billing_label: null, yearly_billing_label: null, yearly_discount_label: '40%', cta_label: 'Continue with Premium', cta_href: null, is_recommended: false, display_order: 4, is_active: true, is_published: true },
          ];
          const offlineRows = {
            '/rest/v1/site_settings': null,
            '/rest/v1/pricing_plans': offlinePlanRows,
            '/rest/v1/business_categories': [],
            '/rest/v1/features': [],
            '/rest/v1/landing_sections': [],
            '/rest/v1/navigation_items': [],
            '/rest/v1/feature_categories': [],
            '/rest/v1/promotional_creatives': [],
            '/rest/v1/testimonials': [],
            '/rest/v1/faqs': [],
            '/rest/v1/plan_features': [],
          };
          await route.fulfill({
            status: 200,
            contentType: 'application/json; charset=utf-8',
            headers: {
              'access-control-allow-origin': previewOrigin,
              'access-control-allow-credentials': 'true',
              vary: 'Origin',
            },
            body: JSON.stringify(offlineRows[requestUrl.pathname] ?? []),
          });
          return;
        }
        return;
      }
      if (isProjectRequest && method === 'GET'
        && requestUrl.pathname === '/rest/v1/notification_preferences') {
        // Subscription billing may read the owner's renewal preferences while
        // the public pricing route hydrates a seeded fixture session. Keep this
        // optional read isolated from any hosted Supabase project.
        report.stubbedExternalRequests.push(safeEndpoint(req.url()));
        await route.fulfill({
          status: 200,
          contentType: 'application/json; charset=utf-8',
          headers: {
            'access-control-allow-origin': previewOrigin,
            'access-control-allow-credentials': 'true',
            vary: 'Origin',
          },
          body: 'null',
        });
        return;
      }
      if (isProjectRequest && method === 'POST' &&
          requestUrl.pathname === '/rest/v1/rpc/studioflow_owner_subscription_test_receipts' &&
          [null, testPaymentId].includes(req.postDataJSON()?.p_provider_payment_id)) {
        await route.fulfill({ status: 200, json: [testPayment] });
        return;
      }

      if (isProjectRequest && method === 'GET' && requestUrl.pathname === '/auth/v1/user') {
        report.stubbedAuthUserRequests.push(safeEndpoint(req.url()));
        const createdAt = '2026-12-01T00:00:00.000Z';
        await route.fulfill({
          status: 200,
          contentType: 'application/json; charset=utf-8',
          headers: {
            'access-control-allow-origin': previewOrigin,
            'access-control-allow-credentials': 'true',
            vary: 'Origin',
          },
          body: JSON.stringify({
            id: previewOwnerId,
            aud: 'authenticated',
            role: 'authenticated',
            email: 'preview-owner@example.invalid',
            app_metadata: { provider: 'email', providers: ['email'] },
            user_metadata: {},
            identities: [],
            created_at: createdAt,
            updated_at: createdAt,
            is_anonymous: false,
          }),
        });
        return;
      }
      if (isProjectRequest && method === 'GET' && requestUrl.pathname === '/rest/v1/profiles'
        && requestUrl.searchParams.get('id') === `eq.${previewOwnerId}`
        && requestUrl.searchParams.get('select') === 'full_name,salon_name'
        && /^Bearer [\w.-]+\.preview-only-signature$/.test(req.headers().authorization || '')) {
        report.stubbedExternalRequests.push(safeEndpoint(req.url()));
        await route.fulfill({
          status: 200,
          headers: {
            'access-control-allow-origin': previewOrigin,
            'access-control-allow-credentials': 'true',
            vary: 'Origin',
          },
          json: [previewOwnerProfile],
        });
        return;
      }
      if (isProjectRequest) {
        report.unexpectedSupabaseRequests.push({ method, endpoint: safeEndpoint(req.url()) });
        await route.fulfill({
          status: 503,
          contentType: 'application/json; charset=utf-8',
          headers: {
            'access-control-allow-origin': previewOrigin,
            'access-control-allow-credentials': 'true',
          },
          body: JSON.stringify({ error: 'Unmocked Supabase traffic is blocked in the PR browser audit.' }),
        });
        return;
      }
      if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
        report.blockedWriteRequests.push({ method, endpoint: safeEndpoint(req.url()) });
        await route.abort('blockedbyclient');
        return;
      }
      const reqOrigin = new URL(req.url()).origin;
      if (offlineOriginOnly && reqOrigin !== previewOrigin) {
        report.stubbedExternalRequests.push(safeEndpoint(req.url()));
        await route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: '' });
        return;
      }
      const headers = { ...req.headers() };
      if (vercelBypassSecret && reqOrigin === previewOrigin) {
        headers['x-vercel-protection-bypass'] = vercelBypassSecret;
        headers['x-vercel-set-bypass-cookie'] = 'true';
      }
      await route.continue({ headers });
    });

    const isAppVersionRequest = (request) => {
      try {
        const requestUrl = new URL(request.url());
        return request.method().toUpperCase() === 'GET'
          && requestUrl.origin === previewOrigin
          && requestUrl.pathname === '/app-version.json';
      } catch {
        return false;
      }
    };
    const pendingAppVersionRequests = new Map();
    page.on('request', (request) => {
      if (!isAppVersionRequest(request)) return;
      let resolveSettled;
      const settled = new Promise((resolve) => { resolveSettled = resolve; });
      pendingAppVersionRequests.set(request, { settled, resolveSettled });
    });
    const settleAppVersionRequest = (request) => {
      const pending = pendingAppVersionRequests.get(request);
      if (!pending) return;
      pendingAppVersionRequests.delete(request);
      pending.resolveSettled();
    };
    page.on('requestfinished', settleAppVersionRequest);
    page.on('requestfailed', settleAppVersionRequest);
    const drainAppVersionRequests = async () => {
      while (pendingAppVersionRequests.size) {
        await Promise.all([...pendingAppVersionRequests.values()].map((item) => item.settled));
      }
    };
    const gotoPricingWithVersionFixture = async (destination, options) => {
      await drainAppVersionRequests();
      const before = report.stubbedAppVersionRequests.length;
      const versionResponse = waitForAppVersionFixture();
      const versionRequestFinished = page.waitForEvent('requestfinished', isAppVersionRequest, { timeout: 15000 });
      let navigation;
      switch (destination) {
        case 'initial-pricing':
          navigation = page.goto('/pricing#pricing', options);
          break;
        case 'cancelled-order-retry':
          // A hash-only navigation from /pricing#pricing does not create a new
          // document. Use a fixed query to exercise a fresh SDK/fixture lifecycle.
          navigation = page.goto('/pricing?preview_checkout_retry=1#pricing', options);
          break;
        case 'subscription-confirmation':
          navigation = page.goto('/pricing?subscription_confirmed=1&confirmed_plan=standard&billing_interval=annual&subscription_payment_id=pay_PreviewLive01', options);
          break;
        case 'processed-order':
          navigation = page.goto('/pricing#pricing', options);
          break;
        default:
          throw new Error('Unknown fixed pricing navigation in the preview browser audit');
      }
      const [navigationResponse] = await Promise.all([
        navigation, versionResponse, versionRequestFinished,
      ]);
      await drainAppVersionRequests();
      assert.ok(
        report.stubbedAppVersionRequests.length > before,
        'Each pricing document must complete its local read-only app-version fixture before another navigation',
      );
      return navigationResponse;
    };
    const smokeUrl = new URL('/sign-in', previewUrl).toString();
    activeStage = 'sign-in-document';
    const response = await page.goto(smokeUrl, { waitUntil: 'networkidle', timeout: 60000 });
    assert.ok(response && response.ok(), `Preview returned ${response?.status() ?? 'no response'} at ${viewport.width}px`);
    assert.equal(new URL(page.url()).origin, new URL(previewUrl).origin, 'Preview redirected away from its deployment URL (possibly a protection/login page)');
    assert.doesNotMatch(await page.locator('body').innerText(), /vercel deployment protection|authentication required/i, 'Preview returned a deployment protection interstitial instead of the application');
    await page.screenshot({ path: join(screenshotsDir, `preview-${viewport.width}.png`), fullPage: true });
    report.viewports.push({ ...viewport, status: response.status(), title: await page.title() });

    // Exercise the actual Vercel rewrite and SSR function, not only the SPA
    // shell. A deliberately unpublished slug must return the function's
    // noindex 404 document; a client-side fallback (200) or function crash
    // (500) means the published-salon SSR route is not wired correctly.
    if (viewport.width === 1440) {
      // The legacy /api/sitemap endpoint reads the production published-site
      // catalogue. Sitemap validation belongs to the SEO workflow, not this
      // isolated browser audit; deliberately do not call it here.
      report.existingApiProbe = { skipped: true, reason: 'production-backed sitemap catalogue is tested by the SEO workflow' };

      // Call the serverless function directly before testing root middleware.
      // This separates API startup/registration from a middleware rewrite issue.
      // The probe is a read-only lookup for a deliberately unpublished slug.
      const directApiSlug = 'nexora-ssr-direct-api-probe-not-published';
      const directApiUrl = new URL('/api/storefront?path=%2F&site=' + encodeURIComponent(directApiSlug) + ssrFixtureQuery, previewUrl).toString();
      const bypassHeaders = vercelBypassSecret ? {
        'x-vercel-protection-bypass': vercelBypassSecret,
        'x-vercel-set-bypass-cookie': 'true',
      } : {};
      // Unauthenticated POST must stop before any paid AI call or write. This
      // verifies the Vercel function is deployed as well as fail-closed.
      const copyProbe = await context.request.post(new URL('/api/onboarding-copy', previewUrl).toString(), {
        timeout: 60000, headers: bypassHeaders, data: { kind: 'about' },
      });
      assert.equal(copyProbe.status(), 401, 'onboarding copy API rejects requests without a verified session');
      report.onboardingCopyAuthProbe = { status: copyProbe.status() };
      const directApiResponse = await context.request.get(directApiUrl, {
        timeout: 60000,
        headers: bypassHeaders,
      });
      const directApiBody = await directApiResponse.text();
      const directApiHeaders = directApiResponse ? {
        handler: directApiResponse.headers()['x-nexora-ssr-handler'] || '',
        stage: directApiResponse.headers()['x-nexora-ssr-stage'] || '',
        slug: directApiResponse.headers()['x-nexora-ssr-slug'] || '',
        lookup: directApiResponse.headers()['x-nexora-ssr-lookup'] || '',
        requestId: directApiResponse.headers()['x-vercel-id'] || '',
      } : {};
      assert.equal(directApiResponse?.status(), 404, `Direct SSR API probe should return 404, got ${directApiResponse?.status() ?? 'no response'}; headers=${JSON.stringify(directApiHeaders)}; body=${directApiBody.slice(0, 1200)}`);
      assert.equal(directApiHeaders.handler, 'entered', 'Direct SSR API probe must enter the storefront function handler');
      assert.equal(directApiHeaders.stage, 'unpublished', 'Direct SSR API probe must complete the public database lookup');
      assert.equal(directApiHeaders.lookup, expectedSsrLookup, 'Direct SSR probes must use the isolated synthetic fixture, not hosted Supabase');
      report.storefrontDirectApiProbe = { status: directApiResponse.status(), ...directApiHeaders };

      const probeUrlObject = new URL('/?site=nexora-ssr-preview-probe-not-published', previewUrl);
      if (!offlineOriginOnly) probeUrlObject.searchParams.set('__studioflow_ssr_fixture', '1');
      const probeUrl = probeUrlObject.toString();
      const probeResponse = await context.request.get(probeUrl, {
        timeout: 60000,
        headers: bypassHeaders,
      });
      const probeBody = await probeResponse.text();
      const probeHeaders = {
        contentType: probeResponse.headers()['content-type'] || '',
        requestId: probeResponse.headers()['x-vercel-id'] || '',
        middleware: probeResponse.headers()['x-nexora-ssr-middleware'] || '',
        handler: probeResponse.headers()['x-nexora-ssr-handler'] || '',
        stage: probeResponse.headers()['x-nexora-ssr-stage'] || '',
        lookup: probeResponse.headers()['x-nexora-ssr-lookup'] || '',
        slug: probeResponse.headers()['x-nexora-ssr-slug'] || '',
      };
      assert.equal(probeResponse.status(), 404, `SSR probe should return the not-published 404, got ${probeResponse.status()}; headers=${JSON.stringify(probeHeaders)}; body=${probeBody.slice(0, 1200)}`);
      assert.equal(probeHeaders.lookup, expectedSsrLookup, 'Unpublished SSR route must use only the synthetic fixture');
      assert.match(probeBody, /<title>Salon website not found<\/title>/i, 'SSR route did not return its server-rendered not-found document');
      assert.match(probeBody, /<meta name="robots" content="noindex">/i, 'Unpublished salon response must not be indexed');
      assert.match(probeBody, /This salon website is not published/i);
      report.storefrontSsrProbe = { status: probeResponse.status(), title: 'Salon website not found', robots: 'noindex' };

      // Exercise both externally routed query and vanity forms, not just a
      // direct function call. HEAD must expose noindex without an HTML body.
      report.unpublishedRouteProbes = [];
      for (const route of ['/?site=nexora-ssr-preview-probe-not-published', '/nexora-ssr-vanity-probe-not-published', '/apiary-ssr-probe-not-published']) {
        for (const method of ['GET', 'HEAD']) {
          const routeUrl = new URL(route, previewUrl);
          if (!offlineOriginOnly) routeUrl.searchParams.set('__studioflow_ssr_fixture', '1');
          const response = await context.request.fetch(routeUrl.toString(), { method, timeout: 60000, headers: bypassHeaders });
          const body = await response.text();
          assert.equal(response.status(), 404, `${method} ${route}: unpublished SSR must return 404`);
          assert.match(response.headers()['x-robots-tag'] || '', /noindex/i, `${method} ${route}: missing noindex header`);
          assert.equal(response.headers()['x-nexora-ssr-stage'], 'unpublished', `${method} ${route}: must reach the public lookup`);
          assert.equal(response.headers()['x-nexora-ssr-lookup'], expectedSsrLookup, `${method} ${route}: must use the synthetic SSR fixture`);
          if (method === 'GET') assert.match(body, /<meta name="robots" content="noindex">/i, `${route}: HTML noindex`);
          else assert.equal(body, '', `${route}: HEAD body must be empty`);
          report.unpublishedRouteProbes.push({ route, method, status: response.status() });
        }
      }

      // Vanity rewrites must not discard flags that intentionally open the app.
      // These read-only requests check the handler stage, not UI authentication.
      report.vanityAppProbes = [];
      for (const flag of ['app', 'customer', 'customer_ref']) {
        const route = `/nexora-ssr-vanity-probe-not-published?site=nexora-ssr-vanity-probe-not-published&${flag}=`;
        const response = await context.request.get(new URL(route, previewUrl).toString(), { timeout: 60000, headers: bypassHeaders });
        assert.equal(response.status(), 200, `${flag}: app flow must return the platform shell`);
        assert.equal(response.headers()['x-nexora-ssr-stage'], 'platform-shell', `${flag}: SSR must not treat the app as a public storefront`);
        report.vanityAppProbes.push({ flag, status: response.status() });
      }

      // Prove the positive SSR path with one deterministic synthetic salon.
      // Local audit and scoped Vercel Preview both resolve this fixture without
      // reading the production published-site catalogue.
      const publishedSlug = 'nexora-ssr-preview-published-fixture';
      activeStage = 'published-storefront-ssr-document';
      // The browser context's baseURL is the validated preview origin, so keep
      // navigation a fixed relative path rather than composing a URL from env data.
      // A published storefront can continue read-only background refreshes after its
      // document is ready; the assertions below verify SSR HTML and hydration.
      const publishedNavigationOptions = {
        waitUntil: 'domcontentloaded',
        timeout: 60000,
      };
      // Keep both destinations literal and allowlisted. Do not compose a
      // Playwright navigation target from env, request, or test-data values.
      const publishedResponse = offlineOriginOnly
        ? await page.goto('/?site=nexora-ssr-preview-published-fixture', publishedNavigationOptions)
        : await page.goto('/?site=nexora-ssr-preview-published-fixture&__studioflow_ssr_fixture=1', publishedNavigationOptions);
      const publishedHtml = publishedResponse ? await publishedResponse.text() : '';
      const publishedHeaders = publishedResponse ? {
        handler: publishedResponse.headers()['x-nexora-ssr-handler'] || '',
        stage: publishedResponse.headers()['x-nexora-ssr-stage'] || '',
        lookup: publishedResponse.headers()['x-nexora-ssr-lookup'] || '',
        slug: publishedResponse.headers()['x-nexora-ssr-slug'] || '',
        requestId: publishedResponse.headers()['x-vercel-id'] || '',
      } : {};
      report.storefrontPublishedProbe = {
        status: publishedResponse?.status() ?? 0,
        ...publishedHeaders,
        responseSample: publishedHtml.slice(0, 1200),
      };
      assert.equal(publishedResponse?.status(), 200, `Published salon SSR should return 200, got ${publishedResponse?.status() ?? 'no response'}; headers=${JSON.stringify(publishedHeaders)}; body=${publishedHtml.slice(0, 1200)}`);
      assert.equal(publishedHeaders.lookup, expectedSsrLookup, 'Positive SSR path must use only the synthetic salon fixture');
      const payloadMatch = publishedHtml.match(/<script id="nexora-published-site-data" type="application\/json">([\s\S]*?)<\/script>/);
      assert.ok(payloadMatch, 'Published salon response must contain the server-rendered hydration payload');
      const publishedPayload = JSON.parse(payloadMatch[1]);
      assert.equal(publishedPayload.slug, publishedSlug, 'SSR hydration payload must belong to the requested published salon');
      const businessName = String(publishedPayload.site?.profile?.businessName || '').trim();
      assert.ok(businessName, 'Published salon SSR payload must include its own business name');
      assert.equal(businessName, 'NEXORA Offline SSR Fixture Salon', 'Both local and Vercel Preview audits render only the reviewed synthetic salon fixture');
      const vanityUrl = new URL('/' + encodeURIComponent(publishedSlug), previewUrl);
      if (!offlineOriginOnly) vanityUrl.searchParams.set('__studioflow_ssr_fixture', '1');
      const vanity = await context.request.get(vanityUrl.toString(), { timeout: 60000, headers: bypassHeaders });
      const vanityBody = await vanity.text();
      assert.equal(vanity.status(), 200, 'published vanity must return 200');
      assert.equal(vanity.headers()['x-nexora-ssr-stage'], 'published-render', 'published vanity must use SSR');
      assert.equal(vanity.headers()['x-nexora-ssr-lookup'], expectedSsrLookup, 'Published vanity SSR must use the synthetic fixture');
      assert.ok(vanityBody.includes(businessName), 'published vanity SSR must contain the salon name');
      assert.match(vanityBody, /<meta name="robots" content="index,follow">/, 'published vanity HTML must be indexable');
      report.storefrontPublishedVanityProbe = { status: vanity.status(), slug: publishedSlug };
      assert.ok(publishedHtml.includes(businessName), 'Raw HTTP HTML must contain the published salon business name before client JavaScript');
      assert.match(publishedHtml, /<meta name="robots" content="index,follow">/, 'Published salon HTML must be indexable');
      assert.match(publishedHtml, /<link rel="canonical" href="/, 'Published salon HTML must contain a canonical URL');
      activeStage = 'published-storefront-client-jsonld-hydration';
      const hydratedJsonLd = page.locator('script#studioflow-seo-jsonld[type="application/ld+json"]');
      await hydratedJsonLd.waitFor({ state: 'attached', timeout: 10000 });
      const hydratedJsonLdCount = await hydratedJsonLd.count();
      assert.equal(hydratedJsonLdCount, 1, 'Hydration must reuse the server JSON-LD node instead of adding a duplicate');
      const hydratedSchema = JSON.parse((await hydratedJsonLd.first().textContent()) || '{}');
      assert.equal(hydratedSchema.name, businessName, 'Hydrated JSON-LD must retain the published salon name');
      assert.equal(hydratedSchema['@context'], 'https://schema.org', 'Hydrated JSON-LD must retain its Schema.org context');
      assert.ok(typeof hydratedSchema['@type'] === 'string' && hydratedSchema['@type'].length > 0, 'Hydrated JSON-LD must preserve the salon business subtype');
      assert.match(publishedHtml, /application\/ld\+json/, 'Published salon HTML must contain structured data');
      const serverJsonLdScriptCount = (publishedHtml.match(/<script\b[^>]*\bid="studioflow-seo-jsonld"[^>]*>/gi) || []).length;
      assert.equal(serverJsonLdScriptCount, 1, 'Published salon HTML must contain exactly one identified business JSON-LD script');
      report.storefrontPublishedProbe = {
        status: publishedResponse.status(),
        slug: publishedSlug,
        businessName,
        title: (publishedHtml.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '',
        robots: 'index,follow',
        serverRendered: true,
        serverJsonLdScriptCount,
        hydratedJsonLdCount,
      };
    }

    // Simulated authenticated owner: the test never contacts Supabase Auth.
    // The checkout Edge Function and Razorpay SDK are intercepted below.
    await page.addInitScript((userId) => {
      const now = Math.floor(Date.now() / 1000);
      const base64url = value => btoa(JSON.stringify(value))
        .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
      const accessToken = [
        base64url({ alg: 'HS256', typ: 'JWT' }),
        base64url({ sub: userId, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 3600 }),
        'preview-only-signature',
      ].join('.');
      const createdAt = new Date().toISOString();
      const session = {
        access_token: accessToken,
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: now + 3600,
        refresh_token: 'preview-only-refresh-token',
        user: {
          id: userId,
          aud: 'authenticated',
          role: 'authenticated',
          email: 'preview-owner@example.invalid',
          email_confirmed_at: createdAt,
          app_metadata: { provider: 'email', providers: ['email'] },
          user_metadata: {},
          identities: [],
          created_at: createdAt,
          updated_at: createdAt,
          is_anonymous: false,
        },
      };
      window.sessionStorage.setItem('studioflow_supabase_session', JSON.stringify(session));
    }, previewOwnerId);

    activeStage = 'pricing-document-hydration';
    const pricingResponse = await gotoPricingWithVersionFixture('initial-pricing', { waitUntil: 'domcontentloaded' });
    assert.ok(pricingResponse?.ok(), 'Pricing preview must load');
    assert.equal(new URL(page.url()).origin, previewOrigin, 'Pricing must stay on the preview origin');
    const pricing = page.getByRole('region', { name: 'Pricing plans' });
    const cards = pricing.locator('article.sl-compact-card');
    await cards.first().waitFor();
    activeStage = 'razorpay-checkout-sdk-lazy-loading';
    assert.equal(typeof await page.evaluate(() => window.Razorpay), 'undefined',
      'Public pricing must not download the Razorpay SDK before a plan is selected');
    assert.equal(await page.locator('script[src="https://checkout.razorpay.com/v1/checkout.js"]').count(), 0,
      'Public pricing must not insert the Razorpay SDK script before plan selection');
    assert.equal(await page.locator('link[rel="preconnect"][href="https://checkout.razorpay.com"]').count(), 0,
      'Public pricing must not preconnect to Razorpay before plan selection');
    assert.equal(await cards.count(), 4);
    assert.equal(await pricing.getByRole('table').count(), 0, 'Savings must appear inside the cards');
    assert.equal(await pricing.getByRole('button', { name: 'Yearly', exact: true }).getAttribute('aria-pressed'), 'true');
    const yearlyAmounts = ['7,990', '14,990', '24,990', '49,990'];
    const originalAmounts = ['9,987.48', '19,986.72', '35,700', '83,316.72'];
    const savings = ['1,997.48', '4,996.72', '10,710', '33,326.72'];
    const equivalents = ['666', '1,249', '2,083', '4,166'];
    const discounts = [20, 25, 30, 40];
    for (const [i, amount] of yearlyAmounts.entries()) {
      const card = cards.nth(i);
      assert.equal(await card.locator('s').innerText(), '₹' + originalAmounts[i]);
      assert.ok(await card.getByText('SAVE ' + discounts[i] + '%', { exact: true }).isVisible());
      assert.ok(await card.getByText('Save ₹' + savings[i] + ' · ' + discounts[i] + '% OFF', { exact: true }).isVisible());
      assert.ok(await card.getByText('₹' + equivalents[i] + '/mo equivalent', { exact: true }).isVisible());
      const purchaseButton = card.getByRole('button', { name: /^Pay ₹[\d,]+ with Razorpay$/ });
      await purchaseButton.waitFor({ state: 'visible' });
      assert.ok(await purchaseButton.isEnabled(), 'A verified owner without an active term can select a paid plan');
    }
    assert.ok(await cards.nth(2).getByText('Recommended', { exact: true }).isVisible());

    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const boxes = await cards.evaluateAll(nodes => nodes.map(node => {
      const { x, y, height } = node.getBoundingClientRect();
      return { x, y, height };
    }));
    if (viewport.width === 1440) {
      assert.ok(boxes.every(box => Math.abs(box.y - boxes[0].y) < 1 && Math.abs(box.height - boxes[0].height) < 1), 'Desktop cards must fill an equal-height row');
    } else {
      assert.ok(boxes.every((box, i) => Math.abs(box.x - boxes[0].x) < 1 && (!i || box.y >= boxes[i - 1].y + boxes[i - 1].height)), 'Mobile cards must stack without overlap');
    }
    const standardCard = cards.filter({ has: page.getByRole('heading', { name: 'Standard', exact: true }) });
    // Keep the locator stable while the CTA changes its accessible name to
    // "Checking account…" during order creation.
    const subscribe = standardCard.getByRole('button');
    assert.match(await subscribe.getAttribute('aria-label') || '', /^Pay ₹[\d,.]+ with Razorpay$/);
    await pricing.getByRole('button', { name: 'Monthly', exact: true }).click();
    await subscribe.waitFor();
    assert.equal(await pricing.locator('s, .sl-compact-card__discount, .sl-compact-card__saving').count(), 0);
    assert.ok(await standardCard.getByText('/month', { exact: true }).isVisible());
    await pricing.getByRole('button', { name: 'Yearly', exact: true }).click();
    await subscribe.waitFor();
    assert.ok(await standardCard.getByText('SAVE 30%', { exact: true }).isVisible());
    report.pricingViewports.push({ width: viewport.width, yearly: true, monthly: true, layout: viewport.width === 1440 ? 'equal-height row' : 'stacked' });

    // Hold the first mocked create_order response so the UI can be checked
    // while checkout is preparing and the Razorpay modal has not opened yet.
    const ordersCreatedBeforeClick = report.stubbedCheckoutRequests.filter(item => item.action === 'create_order').length;
    const initialOrderRequest = page.waitForRequest(request => {
      if (request.method() !== 'POST' || !request.url().includes('/functions/v1/studioflow-subscriptions')) return false;
      try { return request.postDataJSON()?.action === 'create_order'; } catch { return false; }
    });
    await page.evaluate(() => {
      window.__razorpayClickStartedAt = performance.now();
      // The SDK fixture emits a synchronous dismiss while open() is still initializing.
      window.__razorpayDismissDuringOpen = true;
    });
    const planGrid = page.getByRole('region', { name: 'Pricing plans' });
    await subscribe.click();
    const firstOrder = await initialOrderRequest;
    const firstRequestKey = firstOrder.postDataJSON().request_key;
    assert.ok(firstRequestKey, 'The initial order request carries an idempotency key');
    assert.match(new URL(page.url()).pathname, /\/pricing$/, 'Checkout starts without leaving the pricing route');
    assert.equal(await planGrid.isVisible(), true, 'The plans grid remains rendered while the order is being prepared');
    assert.equal(await subscribe.getAttribute('aria-busy'), 'true', 'The clicked Subscribe button shows its inline loading state');

    activeStage = 'razorpay-checkout-sdk-loaded-after-selection';
    await page.waitForFunction(() => typeof window.Razorpay === 'function');
    assert.equal(
      await page.locator('script[src="https://checkout.razorpay.com/v1/checkout.js"]').getAttribute('fetchpriority'),
      'high',
      'Razorpay SDK is warmed with high priority after checkout is selected',
    );
    assert.equal(
      await page.locator('link[rel="preconnect"][href="https://checkout.razorpay.com"]').count(),
      1,
      'Razorpay checkout origin is preconnected after checkout is selected',
    );
    assert.equal(await page.locator('section.sl-subscription-checkout').count(), 0, 'No intermediate checkout screen is rendered');
    // The fixture is still holding the order response. Exclude only the audit screenshot pause.
    const screenshotStartedAt = await page.evaluate(() => performance.now());
    await page.screenshot({ path: join(screenshotsDir, `checkout-preopen-${viewport.width}.png`), fullPage: true });
    const screenshotDurationMs = await page.evaluate(() => performance.now()) - screenshotStartedAt;
    releaseFirstCreateOrder();
    activeStage = 'razorpay-first-modal-open';
    await page.waitForFunction(() => window.__razorpayModalOpenCount === 1);
    const observedCheckoutLaunchMs = await page.evaluate(
      () => window.__razorpayModalOpenedAt - window.__razorpayClickStartedAt,
    );
    const checkoutLaunchMs = observedCheckoutLaunchMs - screenshotDurationMs;
    assert.ok(checkoutLaunchMs <= 3000, `Razorpay modal launch exceeded 3 seconds: ${checkoutLaunchMs.toFixed(1)}ms`);
    report.checkoutLaunches.push({
      width: viewport.width,
      phase: 'initial',
      elapsedMs: Math.round(checkoutLaunchMs),
      fixtureScreenshotMs: Math.round(screenshotDurationMs),
    });
    const ordersCreatedBeforeDismiss = report.stubbedCheckoutRequests.filter(item => item.action === 'create_order').length;
    assert.equal(ordersCreatedBeforeDismiss, ordersCreatedBeforeClick + 1, 'Launching the modal creates exactly one order');
    assert.equal(await planGrid.isVisible(), true, 'The pricing grid stays mounted behind the official Razorpay modal');

    // A dismissed modal is unresolved until the owner-scoped order status says
    // cancelled. The UI must move to recovery, withhold a duplicate checkout,
    // and only permit a fresh attempt after that canonical cancellation.
    await page.evaluate(() => window.__razorpayCheckoutInstances[0].options.modal.ondismiss());
    await page.getByRole('heading', { name: 'This payment attempt was cancelled', exact: true }).waitFor();
    await page.getByText('The server order record confirms this attempt was cancelled; no subscription access was granted.', { exact: true }).waitFor();
    assert.equal(await page.locator('section[aria-label="Pricing plans"]').count(), 0,
      'The unresolved/cancelled checkout must not leave an enabled duplicate payment CTA on the recovery screen');
    assert.equal(report.stubbedCheckoutRequests.filter(item => item.action === 'create_order').length, ordersCreatedBeforeDismiss,
      'No duplicate order is created while the dismissed order is being reconciled');

    // Reset only the isolated browser fixture after server-confirmed cancellation;
    // a new checkout attempt gets a fresh idempotency key and fixture order.
    await page.evaluate(() => {
      sessionStorage.removeItem('nexora_subscription_confirmation');
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith('nexora:subscription-order:')) sessionStorage.removeItem(key);
      }
    });
    await gotoPricingWithVersionFixture('cancelled-order-retry', { waitUntil: 'domcontentloaded' });
    await planGrid.waitFor({ state: 'visible' });

    const retryOrderRequest = page.waitForRequest(request => {
      if (request.method() !== 'POST' || !request.url().includes('/functions/v1/studioflow-subscriptions')) return false;
      try { return request.postDataJSON()?.action === 'create_order'; } catch { return false; }
    });
    await page.evaluate(() => { window.__razorpayClickStartedAt = performance.now(); });
    await subscribe.click();
    const retriedOrder = await retryOrderRequest;
    assert.notEqual(retriedOrder.postDataJSON().request_key, firstRequestKey,
      'A new checkout after confirmed cancellation uses a fresh idempotency key');
    activeStage = 'razorpay-retry-modal-open';
    await page.waitForFunction(() => window.__razorpayModalOpenCount === 1 && window.__razorpayCheckoutInstances?.length === 1);
    // Navigation above creates a new document and resets the SDK fixture. The
    // retry is the first instance in this document, not the second instance.
    assert.equal(await page.evaluate(() => window.__razorpayCheckoutInstances.length), 1, 'Retry creates exactly one checkout instance in the fresh document');
    const retryLaunchMs = await page.evaluate(
      () => window.__razorpayModalOpenedAt - window.__razorpayClickStartedAt,
    );
    assert.ok(retryLaunchMs <= 3000, `Razorpay retry modal launch exceeded 3 seconds: ${retryLaunchMs.toFixed(1)}ms`);
    report.checkoutLaunches.push({ width: viewport.width, phase: 'retry', elapsedMs: Math.round(retryLaunchMs) });
    assert.equal(await planGrid.isVisible(), true, 'Retry opens Razorpay directly while keeping the pricing grid mounted');

    // Pause verification, then deliver a late SDK dismiss. Payment progress
    // must win and should not open another checkout or show an intermediary screen.
    const verificationRequest = page.waitForRequest(request => {
      if (request.method() !== 'POST' || !request.url().includes('/functions/v1/studioflow-subscriptions')) return false;
      try { return request.postDataJSON()?.action === 'verify_payment'; } catch { return false; }
    });
    await page.evaluate((testPaymentId) => {
      window.__razorpayHandlerPromise = window.__razorpayCheckoutInstances[0].options.handler({
        razorpay_order_id: window.__razorpayCheckoutInstances[0].options.order_id,
        razorpay_payment_id: testPaymentId,
        razorpay_signature: 'preview-only-signature',
      });
    }, testPaymentId);
    await verificationRequest;
    activeStage = 'razorpay-payment-verification-status';
    assert.equal(await planGrid.isVisible(), true, 'Payment verification keeps pricing rendered');
    await page.evaluate(() => window.__razorpayCheckoutInstances[0].options.modal.ondismiss());
    assert.equal(await page.locator('section.sl-subscription-checkout').count(), 0, 'A dismiss after payment verification must not show a checkout interstitial');
    releaseVerificationResponse();
    const testReceipt = page.locator('section[aria-labelledby="test-receipt-title"]');
    await testReceipt.getByRole('heading', { name: 'Welcome to NEXORA SalonOS!' }).waitFor();
    await testReceipt.getByText('Test Mode', { exact: true }).waitFor();
    await testReceipt.getByText(testPaymentId, { exact: true }).waitFor();
    const testDownload = page.waitForEvent('download');
    await testReceipt.getByRole('button', { name: 'Save PDF', exact: true }).click();
    const testPdf = await testDownload;
    assert.equal(testPdf.suggestedFilename(), 'nexora-test-receipt-' + testPaymentId + '.pdf');
    const testPdfData = readFileSync(await testPdf.path(), 'utf8');
    assert.ok(testPdfData.startsWith('%PDF-1.4'));
    assert.ok(testPdfData.includes('Test payment receipt') && testPdfData.includes(testPaymentId));

    await testReceipt.getByText(previewOwnerProfile.full_name, { exact: true }).waitFor();
    await testReceipt.getByText(previewOwnerProfile.salon_name, { exact: true }).waitFor();
    await testReceipt.getByText('Your test payment was recorded. Your live subscription and billing are unchanged.', { exact: true }).waitFor();
    await testReceipt.getByRole('button', { name: 'Continue to billing dashboard' }).click();
    await page.evaluate(() => window.__razorpayHandlerPromise);
    assert.equal(await planGrid.isVisible(), true, 'Verified sandbox payment leaves the user on the pricing grid');
    await page.getByRole('button', { name: 'Open billing history', exact: true }).click();
    const billingHistory = page.getByRole('region', { name: 'Billing history' });
    await billingHistory.getByRole('button', { name: 'Load Test receipts', exact: true }).click();
    const historyDownload = page.waitForEvent('download');
    await billingHistory.getByRole('button', { name: 'Download Test receipt', exact: true }).click();
    assert.equal((await historyDownload).suggestedFilename(), 'nexora-test-receipt-' + testPaymentId + '.pdf');
    await page.getByRole('button', { name: 'Close billing history', exact: true }).click();


    // Change the server fixture to a confirmed active Standard term, then
    // exercise the same focus refresh used when an owner returns to the tab.
    ownerBillingSnapshotMode = 'active';
    const orderCountBeforeActiveLock = report.stubbedCheckoutRequests.filter(item => item.action === 'create_order').length;
    const snapshotRequestsBeforeActiveLock = report.ownerBillingSnapshotRequests.length;
    await page.bringToFront();
    const activeBillingResponse = page.waitForResponse(response =>
      response.request().method() === 'POST'
      && new URL(response.url()).pathname === '/rest/v1/rpc/studioflow_owner_billing'
      && response.status() === 200,
    );
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await drainAppVersionRequests();
    const activeBillingResult = await activeBillingResponse;
    assert.ok(activeBillingResult.ok(), 'Active subscription refresh RPC must return HTTP 200');
    assert.ok(
      report.ownerBillingSnapshotRequests.length > snapshotRequestsBeforeActiveLock,
      'Returning to the pricing tab must refresh the authenticated owner billing snapshot',
    );
    const activeSummary = page.locator('aside[aria-label="Your active subscription"]');
    await activeSummary.waitFor({ state: 'visible' });
    await activeSummary.getByText('Your current plan is active', { exact: true }).waitFor();
    await activeSummary.getByText('Standard (Yearly)', { exact: true }).waitFor();
    await activeSummary.getByText(activeSummaryDate(activeTermStartsAt), { exact: true }).waitFor();
    await activeSummary.getByText(activeSummaryDate(activeTermEndsAt), { exact: true }).waitFor();
    await activeSummary.getByText('365 days remaining', { exact: true }).waitFor();
    assert.match(await activeSummary.innerText(), /not queued/i, 'A new plan is never described as queued');
    assert.match(await activeSummary.innerText(), /will not activate automatically/i, 'A new plan is not promised automatic activation');
    assert.match(await activeSummary.innerText(), /unused days are not credited/i, 'No unused-day credit or proration is promised');
    const lockedPricing = page.getByRole('region', { name: 'Pricing plans' });
    const lockedCards = lockedPricing.locator('article.sl-compact-card');
    assert.ok(await lockedCards.nth(2).getByText('Active Plan', { exact: true }).isVisible(), 'The active Standard card is visibly marked');
    assert.ok(await lockedCards.nth(2).getByRole('button', { name: 'Current Active Plan', exact: true }).isDisabled());
    for (const index of [0, 1, 3]) {
      assert.ok(
        await lockedCards.nth(index).getByRole('button', { name: 'Available after current plan expires', exact: true }).isDisabled(),
        'Other paid plans remain unavailable until the active term expires',
      );
    }
    assert.ok(await lockedPricing.getByRole('button', { name: 'Monthly', exact: true }).isDisabled());
    assert.ok(await lockedPricing.getByRole('button', { name: 'Yearly', exact: true }).isDisabled());
    assert.equal(
      report.stubbedCheckoutRequests.filter(item => item.action === 'create_order').length,
      orderCountBeforeActiveLock,
      'Active-term pricing lock never creates another checkout order',
    );
    report.activeSubscriptionLockChecks.push({
      width: viewport.width,
      activePlanSummaryVisible: true,
      purchasedAndExpiryDatesVisible: true,
      remainingTimeVisible: true,
      activeCardMarkedAndDisabled: true,
      alternativePlansAndBillingToggleDisabled: true,
      noDuplicateOrderCreated: true,
    });

    // Simulate a later authenticated owner visit/reload after webhook or status
    // reconciliation. The marker restores the view, but the active plan and
    // benefits come only from the owner billing RPC fixture above.
    await page.evaluate(() => {
      sessionStorage.setItem('nexora_subscription_confirmation', JSON.stringify({
        planId: 'standard',
        billingInterval: 'annual',
        savedAt: Date.now(),
      }));
    });
    // Use a relative path so browser navigation cannot be redirected to an
    // arbitrary origin through PREVIEW_URL or test data.
    await gotoPricingWithVersionFixture(
      'subscription-confirmation',
      { waitUntil: 'domcontentloaded' },
    );
    await page.getByRole('heading', { name: 'Welcome to NEXORA SalonOS!', exact: true }).waitFor();
    const confirmationCard = page.locator('section[aria-labelledby="subscription-confirmation-heading"]');
    await confirmationCard.getByText(previewOwnerProfile.full_name, { exact: true }).waitFor();
    await confirmationCard.getByText(previewOwnerProfile.salon_name, { exact: true }).waitFor();
    await confirmationCard.getByText(livePaymentId, { exact: true }).waitFor();
    const liveDownload = page.waitForEvent('download');
    await confirmationCard.getByRole('button', { name: 'Save PDF', exact: true }).click();
    const livePdf = await liveDownload;
    assert.equal(livePdf.suggestedFilename(), 'nexora-live-receipt-' + livePaymentId + '.pdf');
    const livePdfData = readFileSync(await livePdf.path(), 'utf8');
    assert.ok(livePdfData.startsWith('%PDF-1.4'));
    assert.ok(livePdfData.includes('Subscription payment receipt') && livePdfData.includes(livePaymentId));
    assert.equal(await confirmationCard.getByRole('button', { name: 'View Tax Invoice' }).count(), 0);
    await confirmationCard.getByText('Annual', { exact: true }).waitFor();
    await confirmationCard.getByText(confirmationDate(activeTermStartsAt), { exact: true }).waitFor();
    await confirmationCard.getByText(confirmationDate(activeTermEndsAt), { exact: true }).waitFor();
    await confirmationCard.getByText('365 calendar days', { exact: true }).waitFor();
    await confirmationCard.getByText('Mini Website', { exact: true }).waitFor();
    await confirmationCard.getByText('Online Booking', { exact: true }).waitFor();
    await confirmationCard.getByText('Service Billing', { exact: true }).waitFor();
    await confirmationCard.getByText('WhatsApp API', { exact: true }).waitFor();
    await confirmationCard.getByText('8 seats', { exact: true }).waitFor();
    assert.equal(await confirmationCard.getByText('Not configured', { exact: true }).count(), 2, 'Unconfigured AI and WhatsApp quotas are not presented as unlimited');
    await confirmationCard.getByText('NEXORA subscription commission: 0%.', { exact: true }).waitFor();
    assert.equal(await confirmationCard.getByText('Priority Support', { exact: true }).count(), 0, 'Excluded capabilities must not appear in the included benefits list');
    const excludedFeature = page.locator('section[aria-label="Plan entitlements"]').getByText('Priority Support', { exact: true });
    await excludedFeature.waitFor();
    assert.match(await excludedFeature.locator('xpath=../..').innerText(), /Not included/, 'Excluded capabilities remain explicitly marked as not included in the access matrix');
    assert.ok(await confirmationCard.getByText('3 of 8 staff seats currently in use.', { exact: true }).isVisible(), 'Workspace usage matches the server-provided staff quota');
    assert.match(await confirmationCard.locator('#subscription-confirmation-summary').innerText(), /Thank you for subscribing to the Standard \(Annual\) plan\. Your workspace is now active\./, 'The plan must be shown as active only after the owner billing snapshot and matching payment receipt agree');
    assert.ok(report.ownerBillingSnapshotRequests.length >= (viewport.width === 1440 ? 1 : 2), 'Reload resolves the active term and entitlements from the owner billing RPC');
    report.subscriptionConfirmationChecks.push({
      width: viewport.width,
      reloadRestoredConfirmation: true,
      serverSnapshotGatesActiveState: true,
      validityDatesAndDurationVisible: true,
      includedFeaturesAndQuotasVisible: true,
      excludedFeaturesNotGranted: true,
      activeWorkspaceMessageVisible: true,
      confirmationRenderedAfterVerifiedActivation: true,
    });

    // Separately test the already-processed order response. This must show a
    // do-not-pay-again warning, copyable Order ID and a working support action.
    ownerBillingSnapshotMode = 'none';
    checkoutCreateOrderResponseMode = 'processed';
    await gotoPricingWithVersionFixture('processed-order', { waitUntil: 'domcontentloaded' });
    const duplicatePlanCard = page.locator('article.sl-compact-card').nth(2);
    const duplicateOrderCta = duplicatePlanCard.getByRole('button', { name: /^Pay ₹[\d,]+ with Razorpay$/ });
    await duplicateOrderCta.waitFor({ state: 'visible' });
    await duplicateOrderCta.click();
    const processedNotice = page.locator('.nx-checkout-issue--processed');
    await processedNotice.waitFor({ state: 'visible' });
    await processedNotice.getByRole('heading', { name: 'This payment order has already been processed', exact: true }).waitFor();
    await processedNotice.getByText('Please do not pay again using this same order.', { exact: true }).waitFor();
    await processedNotice.getByText('order_previewprocessed123456', { exact: true }).waitFor();
    await processedNotice.getByText(/Request ID: req_preview_processed_123456/).waitFor();
    const copyOrderButton = processedNotice.getByRole('button', { name: 'Copy ID', exact: true });
    await copyOrderButton.click();
    await processedNotice.getByRole('button', { name: 'Copied', exact: true }).waitFor();
    await processedNotice.getByRole('button', { name: 'Contact NEXORA Support', exact: true }).click();
    const supportDisclosure = page.locator('details.nexora-support');
    assert.equal(await supportDisclosure.evaluate(element => element.open), true, 'The support action opens the NEXORA support options');
    assert.equal(
      report.stubbedCheckoutRequests.filter(item => item.action === 'verify_payment').length,
      viewport.width === 1440 ? 1 : 2,
      'An already-processed order must not trigger another payment verification',
    );
    report.processedOrderChecks.push({
      width: viewport.width,
      duplicatePaymentWarningVisible: true,
      orderIdVisibleAndCopyable: true,
      requestIdVisible: true,
      contactSupportActionOpens: true,
      noPaymentVerificationStarted: true,
    });
    report.checkoutLifecycleChecks.push({
      width: viewport.width,
      inlineSubscribeSpinner: true,
      pricingRemainsVisibleWhileOrderIsPrepared: true,
      synchronousInitializationDismissIgnored: true,
      explicitDismissShowsCancelledRecovery: true,
      noDuplicateOrderBeforeServerCancellation: true,
      retryAfterCancellationUsesFreshIdempotencyKey: true,
      lateDismissIgnoredDuringVerification: true,
      verifiedTestPaymentKeepsPricingVisible: true,
    });

    await context.tracing.stop({ path: join(tracesDir, `preview-${viewport.width}.zip`) });
    await context.close();
  }
  assert.deepEqual(report.blockedWriteRequests, [], `Preview attempted ${report.blockedWriteRequests.length} backend write request(s)`);
  assert.ok(report.stubbedAppVersionRequests.length >= 2,
    'Both desktop and mobile pricing sessions must resolve app-version.json from the local read-only fixture');
  assert.deepEqual(report.abortedAppVersionRequests, [],
    'The local app-version fixture must complete before route navigation; aborts are not waived');
  assert.ok(
    report.allowedReadOnlyRpcRequests.every((item) =>
      item.method === 'POST' && (
        item.endpoint.endsWith('/rpc/studioflow_list_reviews')
        || item.endpoint.endsWith('/rpc/studioflow_tawk_public_config')
        || item.endpoint.endsWith('/rpc/studioflow_public_commercial_catalog')
        || item.endpoint.endsWith('/rpc/studioflow_owner_route_history')
        || item.endpoint.endsWith('/rpc/get_subscription_payment_receipt_context')
      )
    ),
    'Only reviewed read-only public or owner-scoped Supabase RPCs may use POST during the storefront smoke test',
  );
  assert.ok(
    report.publicTableReadRequests.filter(endpoint => endpoint.endsWith('/rest/v1/pricing_plans')).length >= 2,
    'Initial and confirmation pricing-plan reads must use the anonymous role in both browser viewports',
  );
  assert.ok(
    report.publicTableReadRequests.filter(endpoint => endpoint.endsWith('/rest/v1/plan_features')).length >= 2,
    'Initial and confirmation plan-feature reads must use the anonymous role in both browser viewports',
  );
  assert.equal(report.publicTableReadIdentityChecks.length, report.publicTableReadRequests.length,
    'Every public table request must record its authorization boundary');
  assert.ok(report.publicTableReadIdentityChecks.every(check =>
    check.authorizationRemoved && check.publishableKeyPresent && check.fixtureBacked),
    'Every public landing read uses the publishable key only and is served from a local fixture');
  assert.deepEqual(report.unexpectedSupabaseRequests, [],
    'Every Supabase endpoint must be an explicit browser fixture; no hosted Supabase request may escape');
  assert.deepEqual(report.unexpectedCheckoutStatusRequests, [], 'Direct checkout must not request gateway status before creating the payment order');
  assert.equal(report.stubbedCheckoutRequests.filter(item => item.action === 'create_order').length, 6, 'Initial checkout, retry and processed-order warning each make one mocked order request per viewport');
  assert.equal(report.stubbedCheckoutRequests.filter(item => item.action === 'verify_payment').length, 2, 'Payment verification callback is exercised in both viewports');
  assert.equal(report.checkoutLaunches.length, 4, 'Initial and retry modal launch latency is measured in desktop and mobile');
  assert.equal(report.checkoutLifecycleChecks.length, 2, 'Modal close/retry/payment lifecycle is verified in both viewports');
  assert.equal(report.subscriptionConfirmationChecks.length, 2, 'Active subscription confirmation and reload are verified on desktop and mobile');
  assert.equal(report.activeSubscriptionLockChecks.length, 2, 'Active subscription pricing lock is verified on desktop and mobile');
  assert.equal(report.processedOrderChecks.length, 2, 'Already-processed payment warning, copy ID and support action are verified on desktop and mobile');
  assert.equal(report.expectedCheckoutConflictResponses, 2, 'One intentional HTTP 409 is returned for the processed-order fixture in each viewport');
  assert.equal(report.expectedHandledCheckoutConflicts.length, 2, 'Both intentional processed-order 409 console messages are classified as handled responses');
  assert.ok(report.ownerBillingSnapshotRequests.length >= 2, 'The active plan is resolved from the authenticated owner billing snapshot in both viewports');
  assert.ok(report.checkoutLaunches.every(result => result.elapsedMs <= 3000), 'Every measured checkout modal launch must stay within three seconds');
  assert.deepEqual(report.failedRequests, [], `Browser network failures: ${JSON.stringify(report.failedRequests)}`);
  assert.deepEqual(report.pageErrors, [], `Browser page errors: ${report.pageErrors.join(' | ')}`);
  assert.deepEqual(report.consoleErrors, [], `Browser console errors: ${report.consoleErrors.join(' | ')}`);
  report.overallStatus = 'PASS';
} catch (error) {
  report.reason = error instanceof Error ? error.message : String(error);
  let browserState = null;
  try {
    browserState = await Promise.race([
      activePage?.evaluate(() => ({
      pathname: window.location.pathname,
      href: window.location.href,
      recoveryText: document.querySelector('[aria-labelledby="subscription-confirmation-heading"]')?.innerText || '',
      pageText: (document.body.innerText || '').slice(0, 1200),
      readyState: document.readyState,
      rootChildren: document.getElementById('root')?.childElementCount ?? 0,
      headerClassName: document.querySelector('.nexora-site-header')?.className ?? '',
      razorpayGlobal: typeof window.Razorpay,
      razorpayScriptCount: document.querySelectorAll('script[src*="checkout.razorpay.com"]').length,
      subscriptionCheckoutPresent: Boolean(document.querySelector('.sl-subscription-checkout')),
      pageErrorCount: 0,
      })),
      new Promise((resolve) => setTimeout(() => resolve({ timedOut: true }), 2500)),
    ]);
  } catch {
    browserState = { unavailable: true };
  }
  console.error('[PREVIEW_BROWSER_DIAGNOSTIC]', JSON.stringify({
    stage: activeStage,
    errorName: error instanceof Error ? error.name : 'unknown',
    errorMessage: report.reason.slice(0, 240),
    errorStack: String(error?.stack || '').split('\\n').slice(0, 5).join(' | '),
    browserState,
    pageErrors: report.pageErrors.slice(0, 8),
    consoleErrors: report.consoleErrors.slice(0, 8),
    failedRequests: report.failedRequests.slice(0, 8),
    viewports: report.viewports,
    storefrontPublishedProbe: report.storefrontPublishedProbe
      ? { status: report.storefrontPublishedProbe.status, handler: report.storefrontPublishedProbe.handler, stage: report.storefrontPublishedProbe.stage }
      : null,
  }));
  console.error('Preview browser smoke failed:', report.reason);
} finally {
  await browser.close();
  saveReport();
  writeBrowserDiagnostics(join(artifactsDir, 'network-details.json'), detailedEvents.flat(), 'Preview Browser E2E request and console details');
}
if (report.overallStatus !== 'PASS') process.exitCode = 1;
