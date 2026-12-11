import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isProductionSubscriptionOrigin, isScopedSubscriptionPreviewOrigin, subscriptionModeRequestError, resolveSubscriptionDatabaseTarget, resolveSubscriptionGatewayState } from '../supabase/functions/_shared/subscriptionEnvironment.mjs';
import { sanitizeRazorpayFailure } from '../supabase/functions/_shared/razorpayProviderDiagnostics.mjs';

const edge = readFileSync('supabase/functions/studioflow-subscriptions/index.ts', 'utf8').replace(/\r\n/g, '\n');
const webhook = readFileSync('supabase/functions/studioflow-subscriptions/webhook.ts', 'utf8');
const webhookQueue = readFileSync('supabase/migrations/20261211112544_studioflow_subscription_webhook_queue.sql', 'utf8');
const config = readFileSync('supabase/config.toml', 'utf8');
const ownerBilling = readFileSync('src/components/OwnerPlanBilling.tsx', 'utf8');
const pricingLanding = readFileSync('src/components/nexora-landing/NexoraPricingLandingPage.tsx', 'utf8');
const pricing = readFileSync('src/lib/nexoraPricing.ts', 'utf8');
const testLedger = readFileSync('supabase/migrations/20261204070000_studioflow_subscription_test_checkout_ledger.sql', 'utf8');
const productionRelease = readFileSync('.github/workflows/production.yml', 'utf8');
const sanitizedProviderFailure = sanitizeRazorpayFailure(
  401,
  new Headers({ 'x-razorpay-request-id': 'rzp-request-123456' }),
  { error: { code: 'BAD_REQUEST_ERROR', description: 'Credentials and body must not be logged' } },
);
assert.deepEqual(sanitizedProviderFailure, {
  providerStatus: 401,
  providerCode: 'BAD_REQUEST_ERROR',
  providerRequestId: 'rzp-request-123456',
}, 'Razorpay diagnostics retain only HTTP status, safe machine code and provider request ID');
const hostileProviderFailure = sanitizeRazorpayFailure(
  401,
  new Headers({ 'x-razorpay-request-id': 'Bearer secret-token' }),
  { error: { code: 'Bearer secret-token', description: 'must never escape' } },
);
assert.deepEqual(hostileProviderFailure, {
  providerStatus: 401,
  providerCode: 'UNKNOWN_PROVIDER_ERROR',
  providerRequestId: null,
}, 'provider codes and request IDs are allowlisted before they can reach logs or the browser');


assert.match(config, /\[functions\.studioflow-subscriptions\]\s*\nverify_jwt\s*=\s*false/m);
assert.match(edge, /authDb\.auth\.getUser\(token\)/, 'owner bearer must be checked by the Auth project');
assert.match(edge, /sanitizeRazorpayFailure/, 'provider diagnostics must be sanitized before use');
assert.match(edge, /class RazorpayProviderError/, 'provider errors retain only a safe diagnostic tuple');
assert.match(edge, /provider_status: diagnostics\.providerStatus/, 'provider HTTP status is logged');
assert.match(edge, /provider_code: diagnostics\.providerCode/, 'only a sanitized provider machine code is logged');
assert.match(edge, /provider_request_id: diagnostics\.providerRequestId/, 'provider request reference is logged');
assert.match(edge, /stage: diagnosticStage/, 'failing order-creation stage is recorded');
assert.match(edge, /X-Request-ID/, 'function response exposes a correlation ID');
assert.match(edge, /error: "RAZORPAY_PROVIDER_REJECTED"/, 'provider failures return a typed diagnostic response');
assert.doesNotMatch(edge, /error\.description/, 'provider response descriptions are never logged');
assert.match(edge, /studioflow_is_salon_owner/, 'valid user sessions must pass salon-owner authorization');
assert.match(edge, /ownerDb\.rpc\(\s*"studioflow_is_salon_owner"/, 'owner authorization RPC must run with the user JWT');
assert.match(edge, /SUPABASE_PUBLISHABLE_KEYS/, 'owner-scoped client must use the Supabase publishable API key');
assert.doesNotMatch(edge, /SUBSCRIPTION_STAGING_SERVICE_ROLE_KEY|SUBSCRIPTION_STAGING_PROJECT_URL/, 'cross-project credentials must not be used');
assert.match(edge, /const databaseTarget = resolveSubscriptionDatabaseTarget\(\{/);
assert.match(edge, /const databaseSafe = databaseTarget\.allowed/);
assert.match(edge, /const db = databaseSafe \? authDb : null/, 'commercial database must reuse the authenticated project');
const prod = 'https://zilwgiuiygqqardzutxi.supabase.co';
const retiredStaging = 'https://nuwhwhlbhirzcrwzquzg.supabase.co';
const target = (url, mode, id, extra = {}) => resolveSubscriptionDatabaseTarget({
  authProjectUrl: url, authServiceKey: 'fixture-service-key',
  gatewayMode: mode, gatewayKeyId: id, ...extra
});
const live = target(prod, 'live', 'rzp_live_fixture');
assert.equal(live.allowed, true);
assert.equal(live.mode, 'production-live');
assert.equal(live.databaseUrl, prod);
assert.equal(live.serviceRoleKey, 'fixture-service-key');
const test = target(prod, 'test', 'rzp_test_fixture');
assert.equal(test.allowed, true, 'sandbox mode remains available to non-production/internal requests');
assert.equal(test.mode, 'production-test');
assert.equal(test.databaseUrl, prod);
assert.equal(isProductionSubscriptionOrigin('https://nexorasalon.online'), true);
assert.equal(isProductionSubscriptionOrigin('https://www.nexorasalon.online'), true);
assert.equal(isProductionSubscriptionOrigin('https://studioflow-preview-templateapp67-oss-projects.vercel.app'), false);
assert.equal(isProductionSubscriptionOrigin('https://nexorasalon.online.attacker.example'), false);
assert.equal(target(prod, 'test', 'rzp_test_fixture', {requestOrigin:'https://nexorasalon.online'}).allowed, true,
  'the exact production origin may use Test Mode through the isolated test ledger');
assert.equal(target(prod, 'test', 'rzp_test_fixture', {requestOrigin:'https://www.nexorasalon.online'}).allowed, true,
  'the www production origin may use Test Mode through the isolated test ledger');
assert.equal(target(prod, 'live', 'rzp_live_fixture', {requestOrigin:'https://nexorasalon.online'}).allowed, true,
  'production Live Mode remains bound to the Live API key');
assert.equal(target(prod, 'test', 'rzp_test_fixture', {requestOrigin:'https://studioflow-preview-templateapp67-oss-projects.vercel.app'}).allowed, true,
  'scoped preview builds retain isolated Test Mode');
const scopedPreviewOrigin = 'https://studioflow-preview-templateapp67-oss-projects.vercel.app';
assert.equal(isScopedSubscriptionPreviewOrigin(scopedPreviewOrigin), true);
for (const action of ['create_order', 'verify_payment']) {
  assert.equal(subscriptionModeRequestError({action, gatewayMode:'test', requestOrigin:scopedPreviewOrigin}), null,
    'scoped Preview must retain isolated Test Mode for order creation and verification');
  assert.equal(subscriptionModeRequestError({action, gatewayMode:'test', requestOrigin:'https://nexorasalon.online'}), null,
    'the exact production origin may use Test checkout and verification in the isolated Test ledger');
  assert.equal(subscriptionModeRequestError({action, gatewayMode:'test', requestOrigin:'https://www.nexorasalon.online'}), null,
    'the exact www production origin may use Test checkout and verification in the isolated Test ledger');
  assert.equal(subscriptionModeRequestError({action, gatewayMode:'test', requestOrigin:''}), 'TEST_CHECKOUT_PREVIEW_ORIGIN_REQUIRED',
    'origin-less owner calls must not access Test checkout or verification');
  assert.equal(subscriptionModeRequestError({action, gatewayMode:'live', requestOrigin:'https://nexorasalon.online'}), null,
    'production Live order and verification requests remain available');
}
assert.equal(subscriptionModeRequestError({action:'webhook', gatewayMode:'test', requestOrigin:''}), null,
  'signed Test webhooks are not rejected for lacking a browser Origin');
assert.equal(target(retiredStaging, 'test', 'rzp_test_fixture').allowed, false, 'staging has no role in subscription checkout');
for (const invalid of [
  target(prod, 'live', 'rzp_test_fixture'),
  target(prod, 'test', 'rzp_live_fixture'),
  target(prod, '', 'rzp_live_fixture'),
  target(retiredStaging, 'live', 'rzp_live_fixture'),
  target('https://unknown.supabase.co', 'live', 'rzp_live_fixture'),
  target(prod + '/wrong', 'live', 'rzp_live_fixture'),
  target(prod, 'live', 'rzp_live_fixture', {authServiceKey: ''}),
]) {
  assert.equal(invalid.allowed, false, 'mismatched or unknown targets must fail closed');
  assert.equal(invalid.databaseUrl, '');
  assert.equal(invalid.serviceRoleKey, '');
}
const settings = {
  databaseTarget: live,
  keySecret: 'fixture-secret',
  webhookSecret: 'fixture-webhook',
  checkoutEnabled: true,
  liveReleaseApproved: true,
  supplierTaxReady: true,
};
assert.deepEqual(resolveSubscriptionGatewayState(settings), {
  configured: true, webhookConfigured: true, checkoutReady: true,
});
for (const override of [
  {checkoutEnabled:false},
  {liveReleaseApproved:false},
  {supplierTaxReady:false},
  {webhookSecret:''},
  {keySecret:''},
  {databaseTarget:target('https://unapproved-project.supabase.co','test','rzp_test_fixture')},
]) {
  assert.equal(resolveSubscriptionGatewayState({...settings,...override}).checkoutReady,false);
}
const testState = resolveSubscriptionGatewayState({
  databaseTarget: test,
  keySecret: 'fixture-test-key-secret',
  webhookSecret: '',
  checkoutEnabled: false,
  liveReleaseApproved: false,
  supplierTaxReady: false,
});
assert.deepEqual(testState, {
  configured: true, webhookConfigured: false, checkoutReady: true,
}, 'TEST checkout must not depend on LIVE release or GST supplier approvals');
assert.deepEqual(resolveSubscriptionGatewayState({
  databaseTarget:target(retiredStaging,'test','rzp_test_fixture'),
  keySecret:'fixture-test-key-secret',webhookSecret:'fixture-test-webhook',
  checkoutEnabled:true,liveReleaseApproved:true,supplierTaxReady:true,
}), {configured:false,webhookConfigured:true,checkoutReady:false});

assert.match(edge, /authDb\.rpc\(\s*"studioflow_edge_rate_limit_claim"/, 'server-side rate limiting must remain active');
assert.match(edge, /"Access-Control-Max-Age": "600"/, 'browser preflight responses remain cached for subsequent checkout requests');
assert.match(edge, /ownerAuthorized[\s\S]{0,160}quotaError[\s\S]{0,50}Promise\.all/, 'owner authorization and per-user rate limiting run in parallel after MFA verification');
assert.ok(edge.indexOf('if (user.factors?.some') < edge.indexOf('const [\n      { data: ownerAuthorized'), 'MFA is checked before parallel authorization and rate-limit work');
assert.match(edge, /gatewayMode: mode,\s*gatewayKeyId: keyId,\s*requestOrigin,/, 'server mode, key and actual request origin must be checked by the database target guard');
assert.match(edge, /subscriptionModeRequestError\(\{[\s\S]*?action: String\(body\.action \|\| ""\)[\s\S]*?gatewayMode: mode[\s\S]*?requestOrigin[\s\S]*?\}\)/,
  'the Edge Function must enforce origin/mode rules before both checkout and payment verification');
assert.match(edge, /subscriptionModeRequestError/,
  'both create_order and verify_payment must use the shared exact-origin Live/Test mode contract');
assert.match(edge, /subscriptionModeRequestError/, 'the Edge Function delegates exact production/preview Test origin rules to the shared mode guard');
assert.match(edge, /const isTestMode = databaseTarget\.mode === "production-test"/, 'Test Mode must be explicitly isolated from Live Mode');
assert.match(edge, /studioflow_create_subscription_test_order/, 'Test Mode must not call the live order-creation RPC');
assert.match(edge, /studioflow_claim_subscription_test_order/, 'Test Mode must have its own order-creation lease');
assert.match(edge, /studioflow_bind_subscription_test_order/, 'Test Mode must bind orders in the test ledger');
assert.match(webhookQueue, /when p_test then 'studioflow_commercial\.subscription_test_webhook_events'::regclass/,
  'Test Mode must use a separate idempotent webhook ledger');
for (const rpc of ['enqueue_subscription_webhook', 'claim_subscription_webhook_queue', 'finish_subscription_webhook_queue']) {
  assert.match(edge, new RegExp(`"${rpc}",\\s*\\{\\s*p_test: isTestMode`), 'enqueue, claim and completion must use the server-selected ledger');
}
assert.match(edge, /recordVerifiedTestPayment/, 'Test Mode callback must use the verified test-payment recorder');
assert.match(edge, /nexora_subscription_test/, 'Razorpay Test orders must use a distinct provider purpose');
const testPaymentStart = edge.indexOf('async function recordVerifiedTestPayment');
const testPaymentEnd = edge.indexOf("async function processWebhookEvent", testPaymentStart);
assert.ok(testPaymentStart >= 0 && testPaymentEnd > testPaymentStart, 'test-only payment verification function exists');
const testPaymentBlock = edge.slice(testPaymentStart, testPaymentEnd);
assert.doesNotMatch(testPaymentBlock, /studioflow_activate_paid_subscription|issueSubscriptionInvoiceIfEligible/, 'test payment must never activate live terms or issue tax invoices');

assert.match(edge, /payment\.status !== "captured"/, 'activation requires a captured provider payment');
assert.match(edge, /payment\.captured/, 'webhook handling must recognize captured payments');
assert.match(webhook, /if \(!secret\)/, 'webhooks fail closed when their signing secret is not configured');
assert.match(edge, /gateway_configured:\s*configured/, 'status reports gateway configuration separately from Auth');
assert.match(edge, /webhook_configured:\s*webhookConfigured/, 'webhook configuration is reported separately from TEST checkout');

assert.match(edge, /checkout_enabled: checkoutReady/, 'checkout status uses the guarded server decision');
assert.match(edge, /if \(!checkoutReady\) return respond\(\{ error: "CHECKOUT_DISABLED"/, 'order creation cannot bypass the live release and tax gates');
assert.match(edge, /SUBSCRIPTION_LIVE_RELEASE_APPROVED/, 'live checkout requires explicit release approval');
const statusBlock = edge.slice(edge.indexOf('if (body.action === "status")'), edge.indexOf('if (body.action === "download_invoice"'));
assert.ok(statusBlock.startsWith('if (body.action === "status")'), 'status action exists');
assert.doesNotMatch(statusBlock, /GATEWAY_NOT_CONFIGURED/, 'billing status must not be blocked by missing gateway credentials');
assert.match(edge, /if \(body\.action === "verify_payment"\)\s*\{/, 'payment verification must be explicitly dispatched');

assert.match(testLedger, /create table studioflow_commercial\.subscription_test_orders/i);
assert.match(testLedger, /create table studioflow_commercial\.subscription_test_payment_attempts/i);
assert.match(testLedger, /create table studioflow_commercial\.subscription_test_webhook_events/i);
assert.match(testLedger, /live_subscription_activated',false/);
assert.match(testLedger, /live_invoice_issued',false/);
assert.match(testLedger, /v_order\.owner_id <> p_owner/);
assert.match(testLedger, /grant all on table[\s\S]*?to service_role/i);
assert.doesNotMatch(testLedger, /grant all on table[\s\S]*?to authenticated/i);
assert.match(ownerBilling, /supabase\.auth\.getSession\(\)/, 'owner UI must use the current Supabase session');
assert.match(ownerBilling, /supabase\.rpc\('studioflow_owner_billing'\)/, 'owner dashboard must load live owner billing RPC data');
assert.match(ownerBilling, /supabase\.rpc\('studioflow_activate_trial'/, 'trial activation must use the secured database RPC');
assert.match(ownerBilling, /supabase\.rpc\('studioflow_save_billing_profile'/, 'billing profile must persist through the owner RPC');
assert.match(ownerBilling, /supabase\.functions\.invoke\('studioflow-subscriptions'/, 'owner UI must use the subscription Edge Function');
assert.match(ownerBilling, /action: 'create_order'/, 'paid checkout must request a server-priced order');
assert.match(ownerBilling, /action: 'verify_payment'/, 'paid checkout callback must verify through the server');
assert.match(ownerBilling, /gateway\.checkoutEnabled && gateway\.databaseSafe && gateway\.configured/, 'client checkout requires backend confirmation');
assert.match(ownerBilling, /if \(!autoStartCheckout && !checkoutReady\)/, 'regular billing checkout must reject an unavailable gateway; direct checkout relies on create_order server validation');
assert.doesNotMatch(ownerBilling, /productionHost && gateway\.mode !== 'live'/,
  'the browser must not block server-authorized Test Mode on the exact production domain');
assert.ok(ownerBilling.includes("requiredKeyPrefix = checkoutMode === 'live' ? 'rzp_live_' : 'rzp_test_'"),
  'the Checkout key prefix must match the server-selected mode');
assert.doesNotMatch(ownerBilling, /isProductionCheckoutHost\(\).*checkoutMode !== 'live'/,
  'the browser must not override a server-authorized Test checkout mode');
assert.match(ownerBilling, /PRODUCTION_REQUIRES_LIVE_RAZORPAY/,
  'the owner UI provides a specific explanation when production Live Mode is not configured');
assert.ok(ownerBilling.includes("if (autoStartCheckout && !showPostPaymentConfirmation) {") && ownerBilling.includes("setCheckoutMessage('Opening secure Razorpay Checkout…');"),
  'direct checkout skips both billing-profile and gateway-status preflight calls while confirmation loads its owner snapshot');
assert.match(ownerBilling, /if \(!autoStartCheckout \|\| loading \|\| attemptedDirectCheckout\.current\) return;/, 'direct checkout starts immediately after the owner session is confirmed');
assert.match(ownerBilling, /checkoutOwnerIdRef\.current = sessionData\.session\.user\.id/, 'the verified owner ID is reused rather than reading the session a second time');
assert.match(ownerBilling, /const sdkReady = loadRazorpayCheckout\(\)\.then\([\s\S]*?const \{ data: order, error \} = await supabase\.functions\.invoke\('studioflow-subscriptions'/, 'Razorpay SDK loading overlaps server order creation');
assert.match(ownerBilling, /const checkoutMode = String\(order\.mode \?\? ''\)\.trim\(\)\.toLowerCase\(\)/,
  'payment callback mode comes from the normalized server order response');
assert.match(ownerBilling, /description: .*checkoutMode === 'test'/,
  'the checkout description identifies sandbox transactions without labeling live payments as Test Mode');
assert.match(ownerBilling, /export function warmRazorpayCheckout\(\)[\s\S]*?void loadRazorpayCheckout\(\)\.catch/, 'Razorpay SDK is warmed without blocking page rendering');
assert.match(ownerBilling, /script\.setAttribute\('fetchpriority', 'high'\)/, 'Razorpay SDK receives high fetch priority');
assert.doesNotMatch(ownerBilling, /await loadRazorpayCheckout\(\)/, 'the SDK is never awaited serially before the create_order request');
assert.match(ownerBilling, /if \(autoStartCheckout\) \{[\s\S]*?SECURE RAZORPAY CHECKOUT[\s\S]*?Retry checkout[\s\S]*?\n  \}/,
  'direct checkout renders a mode-neutral secure checkout state');
assert.match(ownerBilling, /getCheckoutErrorDetails/, 'the UI surfaces safe Edge Function and Razorpay diagnostics');
assert.match(ownerBilling, /type CheckoutModalLifecycle = 'idle' \| 'opening' \| 'open' \| 'payment-pending' \| 'completed' \| 'dismissed'/, 'checkout UI tracks modal initialization, active modal and payment lifecycle explicitly');
assert.match(ownerBilling, /if \(checkoutModalLifecycleRef\.current !== 'open'\) return;/, 'modal dismiss is ignored unless an active unpaid modal is open');
assert.match(ownerBilling, /checkoutModalLifecycleRef\.current = 'opening';\s*try \{\s*checkout\.open\(\);\s*if \(checkoutModalLifecycleRef\.current === 'opening'\) \{\s*checkoutModalLifecycleRef\.current = 'open';/, 'modal becomes dismissible only after the SDK open call returns successfully');
assert.match(ownerBilling, /checkoutModalLifecycleRef\.current = 'payment-pending'/, 'payment callback wins over a later SDK dismiss event');
assert.match(ownerBilling, /checkoutModalLifecycleRef\.current = 'completed'/, 'verified payment exits the active-modal lifecycle');
assert.match(ownerBilling, /setCheckoutMessage\(''\)/, 'starting a retry clears a stale closed/error banner immediately');
assert.match(ownerBilling, /checkoutRetryable && checkoutPlan === null/, 'retry appears only after a recoverable error or modal dismissal');
assert.doesNotMatch(ownerBilling, /Open Razorpay TEST Checkout/, 'normal plan selection must not require a second manual open click');
assert.match(ownerBilling, /saveSubscriptionConfirmation\(\{/, 'verified live activation persists a non-authoritative confirmation return marker');
assert.match(ownerBilling, /snapshot\?\.status === 'active' &&\s*currentTerm\?\.plan_key === planId/, 'the active confirmation screen is gated by the authenticated owner billing snapshot');
assert.match(ownerBilling, /currentTerm\?\.billing_period === expectedBillingPeriod/, 'the active confirmation term must also match the purchased monthly or annual cycle');
assert.match(ownerBilling, /FEATURE_CATEGORIES\.flatMap[\s\S]*?features/, 'feature names and descriptions are mapped to server-returned entitlement IDs');
assert.match(ownerBilling, /formatTermDuration\(confirmedTerm\)/, 'confirmation displays exact validity duration from the recorded term dates');
assert.match(ownerBilling, /Limits and quotas[\s\S]*?entitlementLimits/, 'confirmation includes all versioned server-side plan limits and quotas');
assert.match(ownerBilling, /const features = snapshot\?\.entitlements\?\.features/, 'the owner confirmation reads its feature map from the authenticated server snapshot');
assert.match(ownerBilling, /Included features and workspace services[\s\S]*?entitlements\.filter\(feature => feature\.included\)/, 'included service workflows are rendered from mapped, server-returned entitlements');
assert.ok(ownerBilling.includes('if (autoStartCheckout && testPaymentRecorded)') && ownerBilling.includes('This was a test transaction only. It did not activate a paid subscription, extend your plan validity, issue a live invoice, or unlock paid workspace entitlements.'), 'sandbox payments must never be presented as an activated paid plan');
assert.match(pricingLanding, /readSubscriptionConfirmation\(\)[\s\S]*?subscription_confirmed[\s\S]*?confirmed_plan/, 'pricing reload restores the pending confirmation view from its return marker and server lookup');
assert.match(pricingLanding, /onSubscriptionActivated=\{\(\) => \{[\s\S]*?setShowPostPaymentConfirmation\(true\)/, 'successful paid activation transitions from checkout to the confirmation screen');

assert.match(ownerBilling, /onRequireSignIn\(\)/, 'an expired owner session resumes through pricing sign-in');
assert.match(pricingLanding, /if \(selected && \(autoStartCheckout \|\| showPostPaymentConfirmation\)\) \{[\s\S]*?sl-page--direct-test-checkout[\s\S]*?<OwnerPlanBilling/, 'direct checkout and persisted plan confirmation hide unrelated marketing sections');
assert.match(pricingLanding, /onRequireSignIn=\{\(\) => \{[\s\S]*?savePendingPricingSelection\(selection\)[\s\S]*?pricingAuthPath\(selection\)/, 'reauthentication preserves the selected plan and billing interval');
assert.doesNotMatch(pricingLanding, /warmRazorpayCheckout\(\)/, 'the public pricing page does not download Razorpay before plan selection');
assert.match(ownerBilling, /useEffect\(\(\) => \{\s*warmRazorpayCheckout\(\);\s*\}, \[\]\)/,
  'the hosted SDK is warmed after a customer selects a plan and mounts the billing checkout');
assert.match(testLedger, /billing_details := '\{\}'::jsonb/, 'sandbox order creation must not require live invoice details');
assert.match(ownerBilling, /disabled=\{!checkoutReady \|\|/, 'checkout button must enforce all gateway conditions');
assert.match(ownerBilling, /window\.Razorpay/, 'existing Razorpay Checkout SDK must be used');
assert.match(ownerBilling, /test_payment_recorded !== true/, 'sandbox callback must confirm its isolated test-ledger write');
assert.match(ownerBilling, /No live subscription was activated/, 'sandbox payment must be clearly identified as non-live');
assert.doesNotMatch(ownerBilling, /YOUR_OWNER_ACCESS_TOKEN|localStorage.*access_token/i, 'no copied JWT or raw persisted token');
assert.match(ownerBilling, /Number\(order\.amount\) !== selectedTotal/, 'checkout amount must exactly match the GST-inclusive plan total');
assert.match(ownerBilling, /order_id: order\.order_id/, 'Razorpay Standard Checkout receives the server-created Razorpay order ID');
assert.match(ownerBilling, /amount: Number\(order\.amount\)/, 'Razorpay Standard Checkout receives the server amount in paise');
assert.match(ownerBilling, /currency: String\(order\.currency \?\? 'INR'\)/, 'Razorpay Standard Checkout receives the server currency');
assert.match(edge, /amount: order\.amount_paise,[\s\S]{0,100}currency: "INR"/, 'server creates Razorpay Orders API requests in paise and INR');
assert.match(edge, /key_id: keyId,[\s\S]{0,120}order_id: providerOrder\.id,[\s\S]{0,100}amount: order\.amount_paise,[\s\S]{0,60}currency: "INR"/,
  'the server returns its configured key ID and verified order terms to Standard Checkout');
assert.doesNotMatch(ownerBilling + edge, /upi:\/\/pay|random@razorpay/i,
  'subscription checkout must not generate custom UPI intent URLs or placeholder VPAs');
assert.doesNotMatch(ownerBilling, /VITE_RAZORPAY_KEY_ID|import\.meta\.env\.[^\\n]*RAZORPAY/i,
  'browser code must not select Razorpay credentials from frontend environment variables');
assert.match(ownerBilling, /0% Nexora booking commission/);
assert.match(ownerBilling, /Marketplace Partner is a separate model/);
assert.match(ownerBilling, /No subscription invoice records exist yet/, 'dashboard must not invent invoices');

assert.match(pricing, /TRIAL_POLICY = \{ days: 14, planId: 'standard', planIds: \['standard'\]/, 'trial selection must be Standard only');
assert.match(ownerBilling, /p_plan: TRIAL_POLICY\.planId/, 'owner trial must use the approved plan');
assert.match(pricing, /requiresCard: false, autoCharge: false, activationConfigured: true/);
assert.doesNotMatch(ownerBilling, /invoiceNumber\s*:\s*["'][A-Z0-9-]+["']/i, 'no hard-coded/invented invoice numbers');


const edgeDeployJob = productionRelease.slice(
  productionRelease.indexOf('deploy_subscription_function:'),
  productionRelease.indexOf('\n  deploy:', productionRelease.indexOf('deploy_subscription_function:')),
);
assert.match(productionRelease, /subscription_function_changed: \$\{\{ steps\.detect\.outputs\.subscription_function_changed \}\}/, 'production change detection scopes the subscription function');
assert.match(productionRelease, /supabase\/functions\/_shared\/subscriptionEnvironment\.mjs/,
  'changes to the shared production/test origin guard trigger the subscription Edge Function deploy');
assert.match(edgeDeployJob, /supabase functions deploy studioflow-subscriptions/, 'production workflow deploys only the subscription Edge Function');
assert.match(edgeDeployJob, /pending_migrations == '0'/, 'Edge Function deploy waits for the clean remote migration dry-run');
assert.doesNotMatch(edgeDeployJob, /db push/, 'the Edge Function deploy job never applies SQL migrations');
assert.match(productionRelease, /needs\.deploy_subscription_function\.result == 'success' \|\| needs\.deploy_subscription_function\.result == 'skipped'/, 'Vercel production deploy waits for any required Edge Function deploy');

console.log('PASS: owner session, exact-origin production Live/Test checkout, isolated Test ledger, Standard Checkout order integrity, UPI/QR placeholder guard, sanitized provider diagnostics, and safe production Edge Function release.');
