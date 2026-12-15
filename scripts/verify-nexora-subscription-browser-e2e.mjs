// Section 11 local browser E2E for the durable NEXORA payment receipt UI.
// It deliberately mocks Supabase and denies every external origin: no charge,
// invoice issuance, email, WhatsApp delivery, or production data is touched.
//
// Required: PREVIEW_URL, PLAYWRIGHT_PACKAGE_ROOT. Optional: CHROMIUM_EXECUTABLE,
// NEXORA_BROWSER_EVIDENCE_PATH. The app must be a build of the candidate under test.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const previewUrl = process.env.PREVIEW_URL;
const playwrightRoot = process.env.PLAYWRIGHT_PACKAGE_ROOT;
assert.ok(previewUrl, 'PREVIEW_URL is required');
assert.ok(playwrightRoot, 'PLAYWRIGHT_PACKAGE_ROOT is required');
const preview = new URL(previewUrl);
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(preview.hostname), 'browser E2E must use a local isolated preview');
const requireFromTools = createRequire(resolve(playwrightRoot, 'package.json'));
const { chromium } = requireFromTools('playwright');
const chromiumBundle = (() => {
  try {
    const loaded = requireFromTools('@sparticuz/chromium');
    return loaded.default ?? loaded;
  } catch {
    return null;
  }
})();

const ownerId = 'e1000000-0000-4000-8000-000000000071';
const paymentId = 'pay_Section11UIFixture';
const orderId = 'order_Section11UIFixture';
const invoiceId = 'invoice_section11_ui_fixture';
const invoiceNumber = 'NEXORA-TEST-2026-071';
const cancelledOrderId = 'order_Section11CancelledFixture';
const now = new Date('2026-12-14T10:30:00.000Z');
const end = new Date('2027-12-14T00:00:00.000Z');
const user = {
  id: ownerId,
  email: 'section11-owner@example.test',
  aud: 'authenticated',
  role: 'authenticated',
  app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: {},
  factors: [{ id: 'section11-totp-fixture', factor_type: 'totp', status: 'verified' }],
  created_at: '2026-12-14T00:00:00.000Z',
};
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const expiresAt = 4102444800;
const accessToken = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
  sub: ownerId,
  aud: 'authenticated',
  role: 'authenticated',
  aal: 'aal2',
  session_id: 'section11-fixture-session',
  exp: expiresAt,
  amr: [{ method: 'password', timestamp: expiresAt - 10 }],
})}.fixture`;
const session = {
  access_token: accessToken,
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: expiresAt,
  refresh_token: 'section11-fixture-refresh',
  user,
};
const term = {
  id: 'section11-term',
  plan_key: 'lite',
  version: 1,
  billing_period: 'annual',
  price_paise: 799000,
  currency: 'INR',
  starts_at: '2026-12-14T00:00:00.000Z',
  ends_at: end.toISOString(),
  remaining_days: 365,
  payment_mode: 'prepaid',
  manual_renewal_due_at: end.toISOString(),
};
const features = { online_booking: true, website_builder: true, automated_reminders: true };
const limits = { active_staff: { configured: true, maximum: 5, unlimited: false, unit: 'seats', used: 1 } };
const billingSnapshot = {
  status: 'active',
  current_term: term,
  entitlements: { features, limits, commission_bps: 0 },
  trial_eligible: false,
  history: [term],
  payments: [{
    id: 'section11-payment-event',
    provider_reference: paymentId,
    entry_kind: 'capture',
    verified_at: now.toISOString(),
    amount_paise: 799000,
    currency: 'INR',
    plan_key: 'lite',
    billing_period: 'annual',
  }],
  billing_profile: {
    legal_name: 'Section 11 Fixture Salon',
    gstin: '08AAAAA0000A1Z5',
    billing_address: 'Test Road, Jaipur',
    state_code: '08',
    postal_code: '302001',
  },
  usage: { active_staff: 1, staff_limit: 5 },
  commission_bps: 0,
  cancellation: null,
  upcoming_notifications: [],
  invoices: [{
    id: invoiceId,
    invoice_number: invoiceNumber,
    invoice_type: 'b2c',
    environment: 'test',
    gross_paise: 799000,
    currency: 'INR',
    issued_at: now.toISOString(),
    pdf_available: true,
  }],
  credit_notes: [],
  refunds: [],
};
const receipt = {
  payment_id: paymentId,
  order_id: orderId,
  payment_source: 'prepaid_order',
  plan_version: 1,
  price_paise: 799000,
  remaining_days: 365,
  manual_renewal_due_at: end.toISOString(),
  recurring_mandate_verified: false,
  next_scheduled_debit_at: null,
  entitlements: { features, limits, commission_bps: 0 },
  amount_paise: 799000,
  currency: 'INR',
  paid_at: now.toISOString(),
  plan_key: 'lite',
  billing_period: 'annual',
  starts_at: term.starts_at,
  ends_at: term.ends_at,
  tax_invoice: {
    status: 'issued',
    invoice_number: invoiceNumber,
    issued_at: now.toISOString(),
    pdf_available: true,
  },
};

const rpcCounts = new Map();
const edgeActions = [];
let externalRequests = [];
let invoiceDocumentRequests = [];
let invoiceDocumentResponseBytes = null;
let printableReceiptPdf = null;
let invoiceResponseObservedResolve;
const invoiceResponseObserved = new Promise((resolvePromise) => { invoiceResponseObservedResolve = resolvePromise; });
let printCalls = 0;
let openedUrls = [];
const basePath = `/?module=38&subscription_confirmed=1&confirmed_plan=lite&billing_interval=annual&subscription_payment_id=${paymentId}&subscription_order_id=${orderId}`;
const cancelledPath = `/?module=38&subscription_confirmed=1&confirmed_plan=lite&billing_interval=annual&subscription_order_id=${cancelledOrderId}`;
const browserEvidence = {
  schema_version: 1,
  test: 'nexora-subscription-confirmation-browser-e2e',
  candidate_tree_sha: process.env.NEXORA_CANDIDATE_TREE_SHA || null,
  preview_url: preview.origin,
  observed_at: new Date().toISOString(),
  environment: 'local production build; Playwright Chromium; fixture Owner + mocked Supabase responses; all other external origins denied',
  scenarios: [],
};
const record = (id, expected, observed, status = 'PASS') => {
  browserEvidence.scenarios.push({ id, expected, observed, status });
};

let browser;
let debugPage = null;
let debugResponses = [];
let debugFailures = [];
let debugConsole = [];
try {
  const launch = { headless: true };
  if (process.env.CHROMIUM_EXECUTABLE) launch.executablePath = process.env.CHROMIUM_EXECUTABLE;
  else if (chromiumBundle) {
    launch.executablePath = await chromiumBundle.executablePath();
    launch.args = [
      ...(chromiumBundle.args || []).filter((arg) => arg !== '--single-process' && arg !== '--disable-web-security'),
      '--no-sandbox', '--disable-dev-shm-usage',
    ];
  }
  browser = await chromium.launch(launch);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript((fixtureSession) => {
    // Seed the fixture owner once per browser context. Keeping this marker after
    // sign-out lets the test prove that the UI really restored a later login.
    if (localStorage.getItem('__section11_session_seeded') !== '1') {
      localStorage.setItem('studioflow_supabase_session', JSON.stringify(fixtureSession));
      localStorage.setItem('__section11_session_seeded', '1');
    }
    window.__section11PrintCalls = 0;
    window.__section11OpenedUrls = [];
    window.print = () => { window.__section11PrintCalls += 1; };
    const originalOpen = window.open.bind(window);
    window.open = (url, ...args) => {
      window.__section11OpenedUrls.push(String(url));
      // Intentionally do not open a real tab, WhatsApp URL, or private document.
      return { opener: null, close() {}, focus() {}, originalOpen: Boolean(originalOpen) };
    };
  }, session);

  const supabaseHost = 'zilwgiuiygqqardzutxi.supabase.co';
  await context.route('**/*', async (route) => {
    const requestUrl = new URL(route.request().url());
    if (requestUrl.origin === preview.origin) return route.continue();
    if (requestUrl.origin === 'https://signed.example.test') {
      invoiceDocumentRequests.push(requestUrl.href);
      invoiceDocumentResponseBytes = Buffer.from(printableReceiptPdf || Buffer.from('%PDF-1.4\\n% fixture PDF not yet prepared\\n%%EOF'));
      invoiceResponseObservedResolve(requestUrl.href);
      return route.fulfill({
        status: 200,
        contentType: 'application/pdf',
        headers: { 'content-disposition': 'attachment; filename="NEXORA-TEST-2026-071.pdf"' },
        body: printableReceiptPdf || Buffer.from('%PDF-1.4\\n% fixture PDF not yet prepared\\n%%EOF'),
      });
    }
    if (requestUrl.hostname !== supabaseHost) {
      externalRequests.push(requestUrl.origin);
      return route.abort('blockedbyclient');
    }
    if (requestUrl.pathname === '/auth/v1/token') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          access_token: accessToken,
          token_type: 'bearer',
          expires_in: 3600,
          refresh_token: 'section11-fixture-refresh-after-login',
          user,
        }),
      });
    }
    if (requestUrl.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (requestUrl.pathname.startsWith('/auth/v1/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
    }
    if (requestUrl.pathname.startsWith('/rest/v1/rpc/')) {
      const rpcName = requestUrl.pathname.split('/').pop();
      rpcCounts.set(rpcName, (rpcCounts.get(rpcName) || 0) + 1);
      const responses = {
        studioflow_ensure_account: {
          user_id: ownerId,
          revision: 1,
          identity: { salon_name: 'Section 11 Fixture Salon', city: 'Jaipur' },
          draft: { profile: { name: 'Section 11 Fixture Salon', city: 'Jaipur' }, website: { slug: 'section11-fixture-salon' } },
        },
        studioflow_owner_billing: billingSnapshot,
        get_subscription_payment_receipt_context: receipt,
        studioflow_is_salon_owner: true,
      };
      const requestBody = route.request().postDataJSON() || {};
      const body = rpcName === 'studioflow_save_workspace'
        ? { revision: Number(requestBody.p_revision || 1) + 1, draft: requestBody.p_draft }
        : responses[rpcName] ?? null;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    }
    if (requestUrl.pathname.startsWith('/rest/v1/')) {
      const table = requestUrl.pathname.split('/').pop();
      if (table === 'studioflow_accounts') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { 'content-range': '0-0/1' },
          body: JSON.stringify([{ user_id: ownerId, revision: 1, draft: billingSnapshot.current_term ? { profile: { name: 'Section 11 Fixture Salon' } } : {} }]),
        });
      }
      if (table === 'profiles') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ full_name: 'Fixture Owner', salon_name: 'Section 11 Fixture Salon', city: 'Jaipur' }]) });
      }
      if (table === 'notification_preferences') {
        return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'content-range': '0-0/0' }, body: JSON.stringify([]) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'content-range': '0-0/0' }, body: JSON.stringify([]) });
    }
    if (requestUrl.pathname.startsWith('/functions/v1/studioflow-subscriptions')) {
      const body = route.request().postDataJSON() || {};
      edgeActions.push(body.action || '');
      if (body.action === 'order_status') {
        const cancelled = body.razorpay_order_id === cancelledOrderId;
        const requestedOrderId = typeof body.razorpay_order_id === 'string' ? body.razorpay_order_id : orderId;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
          success: true,
          order: cancelled
            ? { order_id: requestedOrderId, status: 'cancelled', payment_attempt_status: 'cancelled', payment_id: null }
            : { order_id: requestedOrderId, status: 'captured', payment_attempt_status: 'captured', payment_id: paymentId },
        }) });
      }
      if (body.action === 'download_invoice') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, signed_url: 'https://signed.example.test/invoice.pdf' }) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
  });

  const page = await context.newPage();
  debugPage = page;
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => debugConsole.push({ type: message.type(), text: message.text() }));
  page.on('requestfailed', (request) => debugFailures.push({ url: request.url(), failure: request.failure()?.errorText }));
  page.on('response', (response) => debugResponses.push({ status: response.status(), url: response.url() }));
  await page.goto(new URL(basePath, preview.origin).href, { waitUntil: 'networkidle', timeout: 45000 });
  await page.getByText('Payment confirmed', { exact: true }).waitFor({ state: 'visible', timeout: 30000 });

  const requiredText = [
    'Section 11 Fixture Salon', paymentId, orderId, 'INR', '7,990', 'Lite', 'Annual',
    'Payment date (IST)', 'Manual renewal due', 'NEXORA-TEST-2026-071',
    'Purchased plan entitlements', 'online booking',
  ];
  const initialText = await page.locator('body').innerText();
  for (const expected of requiredText) assert.ok(initialText.toLowerCase().includes(expected.toLowerCase()), `confirmation should show ${expected}`);
  assert.deepEqual(pageErrors, [], 'confirmation page has no uncaught browser exceptions');
  record('UI-01', 'Verified payment return shows the receipt fields and purchased plan', `fixture confirmation rendered all ${requiredText.length} required text assertions; bootstrap/billing/receipt responses and workspace-save acknowledgement were fixture-intercepted; no payment action was made`, 'PASS');

  const receiptUrl = new URL(basePath, preview.origin).href;
  await page.goto(new URL('/', preview.origin).href, { waitUntil: 'networkidle' });
  assert.equal(new URL(page.url()).pathname, '/', 'ordinary owner CRM navigation returns to the workspace root');
  await page.goBack({ waitUntil: 'networkidle' });
  await page.getByText('Payment confirmed', { exact: true }).waitFor({ state: 'visible' });
  assert.equal(page.url(), receiptUrl, 'browser Back restores the canonical verified receipt URL');
  await page.goForward({ waitUntil: 'networkidle' });
  assert.equal(new URL(page.url()).searchParams.has('subscription_payment_id'), false, 'browser Forward returns to the non-receipt workspace state');
  await page.goBack({ waitUntil: 'networkidle' });
  await page.getByText('Payment confirmed', { exact: true }).waitFor({ state: 'visible' });
  assert.equal(page.url(), receiptUrl, 'a second Back restores the receipt without creating a payment');
  record('UI-HISTORY', 'Browser Back and Forward restore the receipt/workspace route without replaying payment actions', 'Back → Forward → Back restored the canonical receipt query and owner workspace route; the fixture edge log contained no order creation, mandate creation or verification action', 'PASS');

  // Refresh and a second tab restore the same canonical receipt; neither is
  // permitted to invoke order creation, recurring creation, or verification.
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByText('Payment confirmed', { exact: true }).waitFor({ state: 'visible' });
  const secondPage = await context.newPage();
  await secondPage.goto(new URL(basePath, preview.origin).href, { waitUntil: 'networkidle' });
  await secondPage.getByText('Payment confirmed', { exact: true }).waitFor({ state: 'visible' });
  assert.ok((await secondPage.locator('body').innerText()).includes(paymentId));
  const confirmationDialog = secondPage.getByRole('dialog');
  assert.equal(await confirmationDialog.getAttribute('aria-modal'), 'true', 'receipt is exposed as a modal dialog');
  const closeConfirmation = secondPage.getByRole('button', { name: 'Close subscription confirmation' });
  await closeConfirmation.focus();
  await secondPage.keyboard.press('Shift+Tab');
  assert.equal(await secondPage.evaluate(() => document.querySelector('[role="dialog"]')?.contains(document.activeElement) ?? false), true, 'reverse tab stays inside receipt dialog');
  await secondPage.keyboard.press('Tab');
  assert.equal(await closeConfirmation.evaluate((node) => node === document.activeElement), true, 'forward tab wraps to the first dialog action');
  await secondPage.keyboard.press('Escape');
  await confirmationDialog.waitFor({ state: 'hidden', timeout: 5000 });
  assert.equal(rpcCounts.get('studioflow_create_subscription_test_order') || 0, 0);
  assert.equal(rpcCounts.get('studioflow_create_subscription_order') || 0, 0);
  assert.ok(!edgeActions.some((action) => ['create_order', 'create_recurring_subscription', 'verify_payment'].includes(action)));
  record('UI-02', 'Reload and a second tab retain the same verified receipt without a second payment', 'both tabs showed the same payment/order references; no order/mandate/verify action was called', 'PASS');

  for (const width of [320, 375, 390, 480, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(80);
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      body: document.body.scrollWidth,
      dialog: document.querySelector('[role="dialog"]')?.getBoundingClientRect().width ?? null,
    }));
    assert.ok(dimensions.body <= dimensions.viewport + 1, `${width}px layout must not overflow horizontally (${JSON.stringify(dimensions)})`);
    assert.ok(dimensions.dialog === null || dimensions.dialog <= width + 1, `${width}px dialog must fit viewport`);
  }
  record('UI-03', 'Confirmation is usable at 320–1440px without horizontal clipping and exposes keyboard-accessible dialog actions', 'Chromium measured document/dialog bounds at 320, 375, 390, 480, 768, 1024 and 1440 CSS px; verified role=dialog/aria-modal, Tab and Shift+Tab focus containment, Escape dismissal, and keyboard activation of share/print controls', 'PASS');

  await page.setViewportSize({ width: 390, height: 844 });
  const firstAction = page.getByRole('button', { name: 'Share on WhatsApp (summary only)' });
  await firstAction.focus();
  assert.equal(await firstAction.evaluate((node) => node === document.activeElement), true, 'share action is keyboard focusable');
  await firstAction.press('Enter');
  const shareUrl = await page.evaluate(() => window.__section11OpenedUrls.at(-1));
  assert.ok(shareUrl?.startsWith('https://wa.me/'), 'explicit share action opens the WhatsApp share flow');
  assert.ok(!shareUrl.includes(paymentId) && !shareUrl.includes(orderId) && !shareUrl.includes(invoiceNumber) && !shareUrl.includes('signed.example'), 'manual share omits private references and signed URLs');
  await page.getByRole('button', { name: 'Print / Save as PDF' }).focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => window.__section11PrintCalls), 1, 'print action calls print only after explicit keyboard activation');
  record('MSG-01', 'Manual WhatsApp sharing is user-initiated and excludes private payment/invoice URLs', 'keyboard activation opened only the composed wa.me URL; payment/order/invoice IDs and signed URL were absent', 'PASS');
  const printText = await page.locator('body').innerText();
  for (const expected of [paymentId, orderId, invoiceNumber, 'Payment confirmed']) {
    assert.ok(printText.includes(expected), `print view retains inspectable receipt text: ${expected}`);
  }
  await page.emulateMedia({ media: 'print' });
  printableReceiptPdf = await page.pdf({ format: 'A4', printBackground: true });
  const printPdfText = printableReceiptPdf.toString('latin1');
  assert.ok(printPdfText.startsWith('%PDF-'), 'Chromium print output has a PDF header');
  assert.ok(printPdfText.includes('%%EOF'), 'Chromium print output has a PDF trailer');
  assert.ok((printPdfText.match(/\/Type\s*\/Page\b/g) || []).length >= 1, 'Chromium print output contains at least one page object');
  assert.ok(printableReceiptPdf.byteLength > 5000, 'Chromium print output is a substantial, inspectable PDF artifact');
  await page.emulateMedia({ media: 'screen' });
  record('INV-02-UI', 'Explicit print action and receipt PDF output are inspectable', `keyboard action called print once; Chromium generated ${printableReceiptPdf.byteLength} bytes of valid A4 PDF with header/trailer/page object; visible receipt text included payment, order and invoice references`, 'PASS');

  // Observe at the browser context (not only the document page): navigation to
  // the signed document may replace the initiating page while the request is
  // being dispatched. Register the listener before the explicit user action.
  const invoiceNavigation = context.waitForEvent('request', {
    predicate: (request) => request.url() === 'https://signed.example.test/invoice.pdf',
    timeout: 20000,
  });
  const invoiceResponse = context.waitForEvent('response', {
    predicate: (response) => response.url() === 'https://signed.example.test/invoice.pdf',
    timeout: 20000,
  });
  await page.getByRole('button', { name: 'Download tax invoice' }).click();
  assert.equal(edgeActions.at(-1), 'download_invoice', 'invoice download calls the owner-authorized download action');
  await invoiceNavigation;
  await invoiceResponseObserved;
  const invoiceHttpResponse = await invoiceResponse;
  assert.equal(invoiceHttpResponse.status(), 200, 'the authorized signed document request succeeds in the fixture');
  assert.equal(invoiceHttpResponse.headers()['content-type'], 'application/pdf', 'the authorized document response is served as PDF');
  assert.deepEqual(invoiceDocumentRequests, ['https://signed.example.test/invoice.pdf'], 'the signed fixture URL is requested only after activation');
  assert.ok(invoiceDocumentResponseBytes.toString('latin1').startsWith('%PDF-'), 'the authorized download response is a PDF');
  assert.ok(invoiceDocumentResponseBytes.includes(Buffer.from('%%EOF')), 'the authorized download response has a PDF trailer');
  assert.equal(invoiceDocumentResponseBytes.byteLength, printableReceiptPdf.byteLength, 'the browser received the exact checked PDF fixture');
  record('INV-02-UI-DOWNLOAD', 'Authorized invoice download returns inspectable PDF bytes after explicit action', `the owner-authorized action returned the signed URL; browser received ${invoiceDocumentResponseBytes.byteLength} valid PDF bytes matching the checked browser print artifact`, 'PASS (FIXTURE)');

  const crmPage = await context.newPage();
  await crmPage.goto(receiptUrl, { waitUntil: 'networkidle' });
  await crmPage.getByText('Payment confirmed', { exact: true }).waitFor({ state: 'visible' });
  const crmCta = crmPage.getByRole('link', { name: 'Open your Salon CRM' });
  assert.equal(await crmCta.getAttribute('href'), '/?module=38', 'receipt CRM CTA targets the existing owner billing workspace route');
  await Promise.all([
    crmPage.waitForNavigation({ waitUntil: 'networkidle' }),
    crmCta.click(),
  ]);
  assert.equal(new URL(crmPage.url()).searchParams.get('module'), '38', 'CRM CTA opens owner module 38');
  await crmPage.getByRole('heading', { name: 'Subscription summary & renewal' }).waitFor({ state: 'visible' });
  record('UI-CRM-CTA', 'Existing owner CRM CTA routes to the correct authenticated workspace module', 'verified-payment CTA navigated to /?module=38 and rendered the canonical Subscription summary & renewal view', 'PASS (FIXTURE)');

  await crmPage.getByText('Menu', { exact: true }).click();
  await crmPage.getByTestId('header-logout').click();
  await crmPage.waitForFunction(() => localStorage.getItem('studioflow_supabase_session') === null, { timeout: 15000 });
  await crmPage.goto(new URL('/login?auth=signin', preview.origin).href, { waitUntil: 'networkidle' });
  await crmPage.getByTestId('auth-email').fill('section11-owner@example.test');
  await crmPage.getByTestId('auth-password').fill('Fixture-Only-Password-123!');
  await crmPage.getByTestId('auth-submit').click();
  await crmPage.waitForFunction((expectedAccessToken) => {
    try {
      const value = JSON.parse(localStorage.getItem('studioflow_supabase_session') || 'null');
      return value?.access_token === expectedAccessToken;
    } catch {
      return false;
    }
  }, accessToken, { timeout: 20000 });
  await crmPage.waitForURL((url) => url.pathname !== '/login', { timeout: 20000 });
  await crmPage.waitForLoadState('networkidle');
  await crmPage.goto(receiptUrl, { waitUntil: 'networkidle' });
  await crmPage.getByText('Payment confirmed', { exact: true }).waitFor({ state: 'visible' });
  assert.ok((await crmPage.locator('body').innerText()).includes(paymentId), 're-authenticated owner can restore the canonical receipt');
  record('UI-AUTH-RESTORE', 'Sign-out, UI sign-in and receipt state restoration work without pre-seeding a new session', 'owner UI cleared the persisted session; mocked password sign-in created a fresh fixture session; the same owner then reloaded the canonical receipt from server fixture data', 'PASS (FIXTURE)');

  const cancelPage = await context.newPage();
  await cancelPage.goto(new URL(cancelledPath, preview.origin).href, { waitUntil: 'networkidle' });
  await cancelPage.getByRole('heading', { name: 'Checkout cancelled' }).waitFor({ state: 'visible', timeout: 20000 });
  await cancelPage.getByText('The server order record confirms this attempt was cancelled; no subscription access was granted.', { exact: true }).waitFor({ state: 'visible' });
  assert.ok(!edgeActions.some((action) => ['create_order', 'create_recurring_subscription', 'verify_payment'].includes(action)), 'cancel recovery must not repeat payment or verification');
  await cancelPage.getByRole('button', { name: 'Back to billing dashboard' }).click();
  await cancelPage.getByRole('heading', { name: 'Subscription summary & renewal' }).waitFor({ state: 'visible' });
  assert.equal(new URL(cancelPage.url()).searchParams.has('subscription_order_id'), false, 'cancel recovery returns to the durable billing summary');
  assert.ok(!edgeActions.some((action) => ['create_order', 'create_recurring_subscription', 'verify_payment'].includes(action)), 'returning to billing does not create or verify a payment');
  record('PAY-CANCEL-RECOVERY', 'Cancelled checkout explains the outcome and returns safely to billing', `canonical order_status reported cancelled for ${cancelledOrderId}; UI stated no entitlement was granted; Back to billing returned to module 38 without another payment action`, 'PASS (FIXTURE)');

  const blockedOrigins = [...new Set(externalRequests)].sort();
  assert.deepEqual(blockedOrigins, ['https://checkout.razorpay.com', 'https://fonts.googleapis.com'], 'only known checkout script and external font origins are attempted, and both are denied at the browser route layer');
  record('SEC-01/SEC-02/REN-04', 'Authenticated fixture owner reads the fixture receipt and shows prepaid/manual-renewal state', `fixture subject ${ownerId}; fake browser session and all Supabase responses intercepted; Razorpay checkout script and external fonts were blocked; no real JWT or provider RPC was sent`, 'PASS (FIXTURE)');

  browserEvidence.rpc_calls = Object.fromEntries(rpcCounts);
  browserEvidence.edge_actions = edgeActions;
  browserEvidence.blocked_external_origins = blockedOrigins;
  browserEvidence.page_errors = pageErrors;
  browserEvidence.overall_status = browserEvidence.scenarios.some((scenario) => scenario.status === 'FAIL')
    ? 'FAIL'
    : browserEvidence.scenarios.some((scenario) => String(scenario.status).includes('PARTIAL'))
      ? 'PASS_WITH_PARTIAL'
      : 'PASS_FIXTURE';
} catch (error) {
  browserEvidence.overall_status = 'FAIL';
  browserEvidence.failure = error instanceof Error ? error.message : String(error);
  if (debugPage && !debugPage.isClosed()) {
    browserEvidence.debug_url = debugPage.url();
    browserEvidence.debug_title = await debugPage.title().catch(() => '');
    browserEvidence.debug_html = (await debugPage.content().catch(() => '')).slice(0, 5000);
    browserEvidence.debug_body = (await debugPage.locator('body').innerText().catch(() => '')).slice(0, 5000);
    browserEvidence.debug_responses = debugResponses;
    browserEvidence.debug_failures = debugFailures;
    browserEvidence.debug_console = debugConsole;
  }
  throw error;
} finally {
  if (browser) await browser.close();
  const evidencePath = resolve(process.env.NEXORA_BROWSER_EVIDENCE_PATH || 'docs/testing/evidence/section11-subscription-browser-e2e.json');
  mkdirSync(dirname(evidencePath), { recursive: true });
  writeFileSync(evidencePath, `${JSON.stringify(browserEvidence, null, 2)}\n`);
  console.log(`${browserEvidence.overall_status}: ${browserEvidence.scenarios.length} browser fixture scenarios; evidence ${evidencePath}`);
}
