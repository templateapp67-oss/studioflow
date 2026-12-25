import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { isProductionSubscriptionOrigin, isScopedSubscriptionPreviewOrigin, subscriptionModeRequestError, resolveSubscriptionDatabaseTarget, resolveSubscriptionGatewayState } from '../supabase/functions/_shared/subscriptionEnvironment.mjs';
import { sanitizeRazorpayFailure, sanitizeRazorpayPaymentFailure } from '../supabase/functions/_shared/razorpayProviderDiagnostics.mjs';

const edge = readFileSync('supabase/functions/studioflow-subscriptions/index.ts', 'utf8').replace(/\r\n/g, '\n');
const config = readFileSync('supabase/config.toml', 'utf8');
const ownerBilling = readFileSync('src/components/OwnerPlanBilling.tsx', 'utf8');
const pricingLanding = readFileSync('src/components/nexora-landing/NexoraPricingLandingPage.tsx', 'utf8');
const pricingCards = readFileSync('src/components/nexora-landing/sections/PricingPlansSection.tsx', 'utf8');
const pricingCss = readFileSync('src/components/nexora-landing/nexoraLanding.css', 'utf8');
const activeSubscriptionLockMigration = readFileSync('supabase/migrations/20261218135539_nexora_active_subscription_checkout_lock.sql', 'utf8');
const pendingMigrationRegistry = JSON.parse(readFileSync('docs/integrations/release-pending-migrations.json', 'utf8'));
const pricing = readFileSync('src/lib/nexoraPricing.ts', 'utf8');
const testLedger = readFileSync('supabase/migrations/20261204070000_studioflow_subscription_test_checkout_ledger.sql', 'utf8');
const previewBrowserE2E = readFileSync('scripts/verify-preview-browser-e2e.mjs', 'utf8');
const productionRelease = readFileSync('.github/workflows/production.yml', 'utf8');
const manualSubscriptionMigration = readFileSync('supabase/migrations/20261203093000_studioflow_subscription_manual_backfill.sql', 'utf8').replace(/\r\n/g, '\n');
const paymentSuccessMigration = readFileSync('supabase/migrations/20261204152000_studioflow_subscription_payment_success_email.sql', 'utf8');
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
const sanitizedPaymentFailure = sanitizeRazorpayPaymentFailure(
  'bad_request_error',
  'Declined for owner@example.com, phone +91 98765 43210, card 4111 1111 1111 1111, key rzp_live_AbCdEf1234567890',
);
assert.equal(sanitizedPaymentFailure.errorCode, 'BAD_REQUEST_ERROR');
assert.ok(sanitizedPaymentFailure.errorDescription.includes('[redacted]'));
assert.doesNotMatch(sanitizedPaymentFailure.errorDescription, /owner@example\.com|98765|4111|rzp_live_AbCdEf1234567890/i, 'attempt descriptions redact personal/payment identifiers and credentials');
assert.ok(sanitizedPaymentFailure.errorDescription.length <= 240);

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
assert.match(edge, /const mode = isTestMode \? "test" : "live"[\s\S]*?claim_subscription_webhook_dispatch[\s\S]*?p_mode: mode/, 'Test and Live receipts use one idempotent dispatcher with strict ledger isolation by mode');
assert.match(edge, /const privilegedWebhookAdminAction = \[[\s\S]*?"provision_razorpay_subscription_mapping"[\s\S]*?user\.factors\?\.some\(\(factor\) => factor\.status === "verified"\)/, 'mapping provisioning is included in the MFA-gated privileged admin actions');
assert.match(edge, /if \(privilegedWebhookAdminAction\)[\s\S]*?\.from\("app_admins"\)[\s\S]*?if \(!adminRecord\)/, 'mapping provisioning requires a verified app-admin record');
const provisionStart = edge.indexOf('if (body.action === "provision_razorpay_subscription_mapping")');
const provisionEnd = edge.indexOf('\n    if (body.action === "requeue_subscription_webhook")', provisionStart);
assert.ok(provisionStart >= 0 && provisionEnd > provisionStart, 'mapping provisioning action exists');
const provisionBlock = edge.slice(provisionStart, provisionEnd);
assert.match(provisionBlock, /provisionRazorpaySubscriptionMapping[\s\S]*?register_razorpay_subscription_mapping/, 'mapping provisioning uses canonical provider reads and registers through the backend');
assert.match(provisionBlock, /mode: isTestMode \? "test" : "live"/, 'mapping provisioning cannot select a different gateway environment from server configuration');
assert.match(edge, /finish_subscription_webhook_dispatch[\s\S]*?p_mode: mode[\s\S]*?p_dispatch_token: dispatchToken/, 'both modes finalize only through the token-bound dispatch RPC');
assert.match(edge, /PAID_ORDER_CAPTURE_NOT_UNIQUE[\s\S]*?ORDER_PAYMENT_HISTORY_MISMATCH[\s\S]*?dispatchResult = requiresReview\.has\(dispatchError\) \? "review" : "retry"/, 'ambiguous paid-order captures and mismatched payment histories are routed to manual review');
assert.match(edge, /recordVerifiedTestPayment/, 'Test Mode callback must use the verified test-payment recorder');
assert.match(edge, /nexora_subscription_test/, 'Razorpay Test orders must use a distinct provider purpose');
const testPaymentStart = edge.indexOf('async function recordVerifiedTestPayment');
const testPaymentEnd = edge.indexOf("\n  async function processVerifiedRecurringCharge", testPaymentStart);
assert.ok(testPaymentStart >= 0 && testPaymentEnd > testPaymentStart, 'test-only payment verification function exists');
const testPaymentBlock = edge.slice(testPaymentStart, testPaymentEnd);
assert.doesNotMatch(testPaymentBlock, /studioflow_activate_paid_subscription|issueSubscriptionInvoiceIfEligible/, 'test payment must never activate live terms or issue tax invoices');

assert.match(edge, /payment\.status !== "captured"/, 'activation requires a captured provider payment');
assert.match(edge, /payment\.captured/, 'webhook handling must recognize captured payments');
const paymentEventStart = edge.indexOf('if (\n      eventType === "payment.captured"');
const orderPaidStart = edge.indexOf('} else if (eventType === "order.paid")', paymentEventStart);
assert.ok(paymentEventStart >= 0 && orderPaidStart > paymentEventStart, 'payment event processing block exists');
const paymentEventBlock = edge.slice(paymentEventStart, orderPaidStart);
assert.match(paymentEventBlock, /eventType === "payment.authorized"[\s\S]*?payments\/\$\{encodeURIComponent\(paymentPayload\.id\)\}/, 'authorization requires a provider lookup by the supplied payment ID');
assert.match(paymentEventBlock, /expectedStatus = eventType === "payment.captured"[\s\S]*?eventType === "payment.authorized"\s*\? "authorized"/, 'authorization event status is explicitly distinguished');
assert.match(paymentEventBlock, /orders\/\$\{encodeURIComponent\(payment\.order_id\)\}[\s\S]*?providerOrder\.notes\?\.purpose !== expectedPurpose[\s\S]*?UUID_PATTERN\.test\(providerOrder\.receipt\)[\s\S]*?providerOrder\.amount !== payment\.amount/, 'the Razorpay order, gateway mode purpose, amount, and existing StudioFlow receipt are verified');
assert.match(paymentEventBlock, /else if \(verifiedStatus === "captured"\)\s*\{[\s\S]*?activateVerifiedPayment\(payment\.id, payment\.order_id\)[\s\S]*?\} else \{[\s\S]*?record_subscription_payment_attempt[\s\S]*?p_status: verifiedStatus[\s\S]*?payment_attempt: attempt[\s\S]*?subscription_activated: false/, 'authorized attempts are recorded without activation; activation is gated on verified capture');
assert.match(paymentEventBlock, /if \(isTestMode\)\s*\{\s*result = await recordVerifiedTestPayment\([\s\S]*?verifiedStatus/, 'Test Mode authorization uses its separate attempt recorder');
assert.match(testPaymentBlock, /payment_attempt: data\.payment_attempt[\s\S]*?live_subscription_activated: false[\s\S]*?live_invoice_issued: false/, 'Test Mode returns the authorization attempt while explicitly avoiding live entitlement/invoice writes');
assert.match(paymentEventBlock, /eventType === "payment.failed"[\s\S]*?verifiedStatus === "captured"[\s\S]*?activateVerifiedPayment[\s\S]*?sanitizeRazorpayPaymentFailure[\s\S]*?record_subscription_payment_attempt[\s\S]*?p_status: verifiedStatus[\s\S]*?p_error_code: failure\.errorCode[\s\S]*?p_error_description: failure\.errorDescription/, 'failure processing follows authoritative state, records sanitized provider details and never treats a non-captured failure as activation');
assert.match(paymentEventBlock, /pending order[\s\S]*?existing workspace terms/, 'failed attempts keep the parent order retryable and preserve current subscription terms');
const oneTimePaymentStart = paymentEventBlock.indexOf('const providerOrder = await provider(');
const failedAttemptStart = paymentEventBlock.indexOf('const failure = sanitizeRazorpayPaymentFailure(', oneTimePaymentStart);
const failedAttemptEnd = paymentEventBlock.indexOf('subscription_activated: false', failedAttemptStart);
assert.ok(oneTimePaymentStart >= 0 && failedAttemptStart > oneTimePaymentStart && failedAttemptEnd > failedAttemptStart);
assert.doesNotMatch(paymentEventBlock.slice(failedAttemptStart, failedAttemptEnd), /activateVerifiedPayment|issueSubscriptionInvoiceIfEligible|claim_subscription_payment_success_email_job/, 'a provider-confirmed failed attempt cannot activate, invoice, extend access, or schedule a paid notification');

const orderPaidEnd = edge.indexOf('} else if (eventType.startsWith("subscription."))', orderPaidStart);
const orderPaidBlock = edge.slice(orderPaidStart, orderPaidEnd);
assert.match(orderPaidBlock, /orders\/\$\{encodeURIComponent\(orderPayload\.id\)\}[\s\S]*?order\.status !== "paid"[\s\S]*?order\.amount_paid !== order\.amount[\s\S]*?expectedPurpose[\s\S]*?order\.notes\?\.subscription_order !== order\.receipt[\s\S]*?!UUID_PATTERN\.test\(providerOwner\)/, 'order.paid verifies the authoritative order, full paid amount, gateway purpose, local receipt, and workspace owner reference');
assert.match(orderPaidBlock, /orders\/\$\{encodeURIComponent\(order\.id\)\}\/payments[\s\S]*?item\.status === "captured"[\s\S]*?item\.order_id === order\.id[\s\S]*?item\.amount === order\.amount[\s\S]*?item\.currency === "INR"[\s\S]*?captured\.length !== 1/, 'only one exact full-value captured payment under the non-partial subscription checkout policy is eligible');
assert.match(orderPaidBlock, /payments\/\$\{encodeURIComponent\(captured\[0\]\.id\)\}[\s\S]*?capturedPayment\.id !== captured\[0\]\.id[\s\S]*?capturedPayment\.status !== "captured"[\s\S]*?capturedPayment\.amount !== order\.amount[\s\S]*?capturedPayment\.amount_refunded > capturedPayment\.amount/, 'the associated captured payment is fetched and its status, amount, currency, order, and refund bounds are checked');
assert.match(orderPaidBlock, /get_subscription_payment_success_email_context[\s\S]*?existingCapture\.provider_order_id !== order\.id[\s\S]*?existingCapture\.owner_id \|\| \"\"\)\.toLowerCase\(\) !== providerOwner\.toLowerCase[\s\S]*?existingCapture\.plan_key[\s\S]*?existingCapture\.billing_period[\s\S]*?reconciled: true[\s\S]*?duplicate: true/, 'prior capture history is validated against provider order, owner, plan and billing cycle then reconciled without activation');
const reconciledStart = orderPaidBlock.indexOf('if (existingCapture) {');
const reconcileOnly = orderPaidBlock.slice(reconciledStart, orderPaidBlock.indexOf('} else if (isTestMode)', reconciledStart));
assert.doesNotMatch(reconcileOnly, /activateVerifiedPayment|recordVerifiedTestPayment|studioflow_activate_paid_subscription/, 'already processed order.paid events never call an activation pathway');
assert.match(orderPaidBlock, /else if \(isTestMode\)[\s\S]*?recordVerifiedTestPayment[\s\S]*?else \{[\s\S]*?activateVerifiedPayment[\s\S]*?ORDER_PAYMENT_HISTORY_UNRESOLVED/, 'a missing capture is recovered through the normal idempotent activation pathway and incomplete history is not silently acknowledged');

const captureStart = edge.indexOf('async function activateVerifiedPaymentInternal(');
const captureEnd = edge.indexOf('async function recordVerifiedTestPayment(', captureStart);
const captureFlow = edge.slice(captureStart, captureEnd);
assert.ok(captureStart >= 0 && captureEnd > captureStart, 'the existing paid-subscription capture function exists');
assert.match(captureFlow, /payments\/\$\{encodeURIComponent\(paymentId\)\}[\s\S]*?payment\.id !== paymentId[\s\S]*?payment\.order_id !== orderId[\s\S]*?payment\.status !== "captured"[\s\S]*?payment\.currency !== "INR"[\s\S]*?!Number\.isSafeInteger\(payment\.amount\)[\s\S]*?!hasNoRefundedAmount\(payment\)/, 'capture requires authoritative matching payment/order IDs, captured status, INR amount, and zero refunded amount');
assert.match(edge, /function hasNoRefundedAmount\(payment:[\s\S]*?Number\.isSafeInteger\(payment\.amount_refunded\)[\s\S]*?payment\.amount_refunded === 0/, 'missing or malformed refund totals fail closed instead of being treated as zero');
assert.match(captureFlow, /orders\/\$\{encodeURIComponent\(orderId\)\}[\s\S]*?providerOrder\.id !== orderId[\s\S]*?purpose !== "nexora_subscription"[\s\S]*?UUID_PATTERN\.test\(providerOrder\.receipt\)[\s\S]*?providerOrder\.currency !== "INR"[\s\S]*?providerOrder\.amount !== payment\.amount/, 'capture verifies the provider order and ties its immutable receipt to the local order');
const activationAdapterStart = edge.indexOf('const subscriptionActivationAdapter = createSubscriptionActivationAdapter');
const activationAdapterEnd = edge.indexOf('\n\n', activationAdapterStart);
const activationAdapterBlock = edge.slice(activationAdapterStart, activationAdapterEnd);
assert.match(activationAdapterBlock, /client\.rpc\("studioflow_activate_paid_subscription",\s*\{[\s\S]*?p_provider_order: input\.providerOrder[\s\S]*?p_provider_payment: input\.providerPayment[\s\S]*?p_amount_paise: input\.amountPaise[\s\S]*?p_currency: input\.currency/, 'the shared adapter delegates to the existing four-argument commercial activation RPC without changing its arguments');
assert.match(captureFlow, /subscriptionActivationAdapter\.activate\(db,\s*\{\s*providerOrder: orderId,\s*providerPayment: paymentId,\s*amountPaise: payment\.amount,\s*currency: "INR"/, 'capture passes the provider-verified order, payment, amount and currency to the existing activation RPC adapter');
assert.match(captureFlow, /subscriptionActivationAdapter\.activate[\s\S]*?record_subscription_payment_attempt[\s\S]*?issueSubscriptionInvoiceIfEligible\(paymentId\)[\s\S]*?claim_subscription_payment_success_email_job/, 'only a successful committed capture proceeds to attempt reconciliation, invoice issuance, and the idempotent notification job');
assert.match(captureFlow, /PAYMENT_ATTEMPT_LEDGER_FAILED[\s\S]*?throw new Error\("PAYMENT_ATTEMPT_LEDGER_FAILED"\)/, 'a missing capture-attempt row is retried after the idempotent activation commit rather than silently accepted');

const activateStart = manualSubscriptionMigration.indexOf('CREATE OR REPLACE FUNCTION studioflow_commercial.activate_paid_subscription(');
const activateEnd = manualSubscriptionMigration.indexOf('CREATE OR REPLACE FUNCTION studioflow_commercial.effective_entitlements(', activateStart);
const activationSql = manualSubscriptionMigration.slice(activateStart, activateEnd);
assert.match(manualSubscriptionMigration, /CREATE OR REPLACE FUNCTION public\.studioflow_activate_paid_subscription\(p_provider_order text, p_provider_payment text, p_amount_paise bigint, p_currency text\)/, 'the public RPC signature remains order, payment, amount and currency');
assert.match(activationSql, /select owner_id[\s\S]*?where provider_order_id = p_provider_order[\s\S]*?for update/, 'the commercial transaction resolves and locks the local order owner');
assert.match(activationSql, /WORKSPACE_NOT_FOUND[\s\S]*?selected_order\.amount_paise[\s\S]*?selected_order\.currency[\s\S]*?selected_order\.status <> 'pending'/, 'the activation RPC checks workspace existence, local expected amount/currency, and pending order state');
assert.match(activationSql, /PAYMENT_ALREADY_USED[\s\S]*?selected_order\.plan_version_id[\s\S]*?selected_plan\.billing_period[\s\S]*?selected_plan\.price_paise/, 'prior capture history, selected plan version, billing cycle and catalog price are checked transactionally');
assert.match(activationSql, /insert into studioflow_commercial\.workspace_terms[\s\S]*?selected_order\.plan_version_id[\s\S]*?selected_order\.policy_version_id[\s\S]*?insert into\s+studioflow_commercial\.subscription_payment_events[\s\S]*?'capture'[\s\S]*?set status = 'captured'[\s\S]*?subscription\.payment_captured/, 'the transaction records the plan term, unique capture event, paid order state and financial audit event');
assert.match(paymentSuccessMigration, /after insert on studioflow_commercial\.subscription_payment_events[\s\S]*?execute function studioflow_commercial\.queue_subscription_payment_success_email\(\)/, 'the payment confirmation job is enqueued transactionally by the capture-event trigger');
assert.match(edge, /if \(webhookSignature !== null && !webhookSecret\)/, 'signed webhooks fail closed when their signing secret is not configured before body parsing');
assert.match(edge, /gateway_configured:\s*configured/, 'status reports gateway configuration separately from Auth');
assert.match(edge, /webhook_configured:\s*webhookConfigured/, 'webhook configuration is reported separately from TEST checkout');

assert.match(edge, /checkout_enabled: checkoutReady/, 'checkout status uses the guarded server decision');
assert.match(edge, /body\.action === "recurring_catalog"[\s\S]*?plans: RECURRING_PLAN_CATALOG\.map[\s\S]*?providerPlanMapped[\s\S]*?recurring_checkout_enabled: recurringTestCheckoutReady/, 'catalog exposes only server-verified plan mapping and Test Mode readiness');
assert.match(edge, /DEFAULT_RECURRING_RETRY_POLICY/, 'recurring checkout keeps app-managed retry/grace defaults disabled');
assert.match(edge, /const recurringTestCheckoutReady = isTestMode[\s\S]*?SUBSCRIPTION_RECURRING_TEST_CHECKOUT_ENABLED[\s\S]*?recurringTotalCount === 0[\s\S]*?Boolean\(recurringPlanIds\)/, 'recurring creation remains fail-closed unless Test Mode, every provider plan, and explicitly verified indefinite semantics are configured');
assert.match(edge, /body\.action === "create_recurring_subscription"[\s\S]*?body\.consent !== true[\s\S]*?record_razorpay_subscription_consent[\s\S]*?claim_razorpay_subscription_creation[\s\S]*?complete_razorpay_subscription_creation/, 'subscription creation persists affirmative consent and uses the single-claim idempotent lifecycle');
assert.match(edge, /cancel_at_cycle_end: 1[\s\S]*?cancellation_effective_at/, 'cancellation is scheduled at the provider current period end without a refund/proration flow');
assert.match(edge, /if \(!checkoutReady\) return respond\(\{ error: "CHECKOUT_DISABLED"/, 'order creation cannot bypass the live release and tax gates');
assert.match(edge, /SUBSCRIPTION_LIVE_RELEASE_APPROVED/, 'live checkout requires explicit release approval');
const statusStart = edge.indexOf('if (body.action === "status")');
const downloadInvoiceMatch = /if \(\s*body\.action === "download_invoice"/.exec(edge);
const statusBlock = edge.slice(statusStart, downloadInvoiceMatch?.index ?? -1);
assert.ok(statusStart >= 0 && downloadInvoiceMatch && statusBlock.startsWith('if (body.action === "status")'), 'status action exists');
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
assert.ok(ownerBilling.includes("if (autoStartCheckout && !showPostPaymentConfirmation) {") && ownerBilling.includes('void startCheckout(planId);'),
  'direct checkout skips both billing-profile and gateway-status preflight calls and starts from the selected plan');
assert.match(ownerBilling, /if \(!autoStartCheckout \|\| loading \|\| attemptedDirectCheckout\.current\) return;/, 'direct checkout starts immediately after the owner session is confirmed');
assert.match(ownerBilling, /const ownerId = sessionData\.session\.user\.id;\s*checkoutOwnerIdRef\.current = ownerId/, 'the verified owner ID is reused rather than reading the session a second time');
assert.match(ownerBilling, /const sdkReady = loadRazorpayCheckout\(\)\.then\([\s\S]*?const \{ data: order, error \} = await supabase\.functions\.invoke\('studioflow-subscriptions'/, 'Razorpay SDK loading overlaps server order creation');
assert.match(ownerBilling, /const checkoutMode = String\(order\.mode \?\? ''\)\.trim\(\)\.toLowerCase\(\)/,
  'payment callback mode comes from the normalized server order response');
assert.match(ownerBilling, /description: .*checkoutMode === 'test'/,
  'the checkout description identifies sandbox transactions without labeling live payments as Test Mode');
assert.match(ownerBilling, /export function warmRazorpayCheckout\(\)[\s\S]*?void loadRazorpayCheckout\(\)\.catch/, 'Razorpay SDK is warmed without blocking page rendering');
assert.match(ownerBilling, /script\.setAttribute\('fetchpriority', 'high'\)/, 'Razorpay SDK receives high fetch priority');
assert.doesNotMatch(ownerBilling, /await loadRazorpayCheckout\(\)/, 'the SDK is never awaited serially before the create_order request');
assert.match(ownerBilling, /if \(autoStartCheckout\) return null;/,
  'direct checkout keeps the pricing page visible and renders no intermediary screen');
assert.match(ownerBilling, /ondismiss:\s*\(\) => \{[\s\S]*?checkoutModalLifecycleRef\.current !== 'open'[\s\S]*?checkoutModalLifecycleRef\.current = 'dismissed'[\s\S]*?subscription_confirmed[\s\S]*?subscription_order_id[\s\S]*?setRecoveryOrderId\(String\(order\.order_id\)\)[\s\S]*?refresh\(\)/,
  'dismissing an active checkout preserves its order reference and reconciles status instead of discarding an unresolved payment');
assert.match(pricingLanding, /<PricingPlansSection[\s\S]*busyPlanId=\{selectingPlanId \?\? \(autoStartCheckout \? selected\?\.id/,
  'the clicked pricing-plan CTA shows its inline busy state while order creation and modal launch are active');
assert.match(pricingCards, /<LoaderCircle className="h-4 w-4 animate-spin"/,
  'the checkout spinner is rendered inside the Subscribe button');
assert.doesNotMatch(ownerBilling + pricingLanding, /SECURE RAZORPAY\s+CHECKOUT|Opening secure\s+checkout|without creating a duplicate\s+order|Retry\s+checkout|Back to\s+plans/,
  'the old direct-checkout interstitial and its copy are removed');
assert.match(ownerBilling, /getCheckoutErrorDetails/, 'the UI surfaces safe Edge Function and Razorpay diagnostics');
assert.match(ownerBilling, /type CheckoutModalLifecycle = 'idle' \| 'opening' \| 'open' \| 'payment-pending' \| 'completed' \| 'dismissed'/, 'checkout UI tracks modal initialization, active modal and payment lifecycle explicitly');
assert.match(ownerBilling, /if \(checkoutModalLifecycleRef\.current !== 'open'\) return;/, 'modal dismiss is ignored unless an active unpaid modal is open');
assert.match(ownerBilling, /checkoutModalLifecycleRef\.current = 'opening';\s*try \{\s*checkout\.open\(\);\s*if \(checkoutModalLifecycleRef\.current === 'opening'\) \{\s*checkoutModalLifecycleRef\.current = 'open';/, 'modal becomes dismissible only after the SDK open call returns successfully');
assert.match(ownerBilling, /checkoutModalLifecycleRef\.current = 'payment-pending'/, 'payment callback wins over a later SDK dismiss event');
assert.match(ownerBilling, /checkoutModalLifecycleRef\.current = 'completed'/, 'verified payment exits the active-modal lifecycle');
assert.match(ownerBilling, /setCheckoutMessage\(''\)/, 'each checkout launch and modal dismissal clears stale status text');
assert.doesNotMatch(ownerBilling, /Open Razorpay TEST Checkout/, 'normal plan selection must not require a second manual open click');
assert.match(ownerBilling, /saveSubscriptionConfirmation\(\{/, 'verified live activation persists a non-authoritative confirmation return marker');
assert.match(ownerBilling, /snapshot\?\.status === 'active' &&\s*currentTerm\?\.plan_key === planId/, 'the active confirmation screen is gated by the authenticated owner billing snapshot');
assert.match(ownerBilling, /currentTerm\?\.billing_period === expectedBillingPeriod/, 'the active confirmation term must also match the purchased monthly or annual cycle');
assert.match(ownerBilling, /FEATURE_CATEGORIES\.flatMap[\s\S]*?features/, 'feature names and descriptions are mapped to server-returned entitlement IDs');
assert.match(ownerBilling, /formatTermDuration\(confirmedTerm\)/, 'confirmation displays exact validity duration from the recorded term dates');
assert.match(ownerBilling, /Limits and quotas[\s\S]*?entitlementLimits/, 'confirmation includes all versioned server-side plan limits and quotas');
assert.match(ownerBilling, /const features = snapshot\?\.entitlements\?\.features/, 'the owner confirmation reads its feature map from the authenticated server snapshot');
assert.match(ownerBilling, /Included features and workspace services[\s\S]*?entitlements\.filter\(feature => feature\.included\)/, 'included service workflows are rendered from mapped, server-returned entitlements');
assert.match(ownerBilling, /test_payment_recorded !== true[\s\S]*?live_subscription_activated !== false[\s\S]*?live_invoice_issued !== false[\s\S]*?setTestReceipt\(receipt\)/, 'sandbox receipt requires verified isolated capture');
assert.match(ownerBilling, /if \(testReceipt\)[\s\S]*?Test Mode[\s\S]*?testReceipt\.amount_paise[\s\S]*?onCheckoutEnded\(\)/, 'verified sandbox receipt renders before inline checkout exits');
assert.match(pricingLanding, /readSubscriptionConfirmation\(\)[\s\S]*?subscription_confirmed[\s\S]*?confirmed_plan/, 'pricing reload restores the pending confirmation view from its return marker and server lookup');
assert.match(pricingLanding, /onSubscriptionActivated=\{\(\) => \{[\s\S]*?setShowPostPaymentConfirmation\(true\)/, 'successful paid activation transitions from checkout to the confirmation screen');

assert.match(ownerBilling, /onRequireSignIn\(\)/, 'an expired owner session resumes through pricing sign-in');
assert.match(pricingLanding, /if \(selected && showPostPaymentConfirmation\) \{[\s\S]*?sl-page--subscription-confirmation[\s\S]*?<OwnerPlanBilling/, 'only a completed subscription confirmation uses a dedicated view; checkout itself stays on pricing');
assert.match(pricingLanding, /<PricingPlansSection[\s\S]*busyPlanId=\{selectingPlanId \?\? \(autoStartCheckout \? selected\?\.id/, 'pricing cards remain visible and expose the active plan CTA spinner');
assert.match(pricingLanding, /onRequireSignIn=\{\(\) => \{[\s\S]*?savePendingPricingSelection\(selection\)[\s\S]*?pricingAuthPath\(selection\)/, 'reauthentication preserves the selected plan and billing interval');
assert.doesNotMatch(pricingLanding, /warmRazorpayCheckout\(\)/, 'the public pricing page does not download Razorpay before plan selection');
assert.match(ownerBilling, /useEffect\(\(\) => \{\s*if \(!historyOnly\) warmRazorpayCheckout\(\);\s*\}, \[historyOnly\]\)/,
  'the hosted SDK is warmed after a customer selects a plan and mounts the billing checkout');
assert.match(testLedger, /billing_details := '\{\}'::jsonb/, 'sandbox order creation must not require live invoice details');
assert.match(ownerBilling, /disabled=\{!checkoutReady \|\|/, 'checkout button must enforce all gateway conditions');
assert.match(ownerBilling, /window\.Razorpay/, 'existing Razorpay Checkout SDK must be used');
assert.match(ownerBilling, /test_payment_recorded !== true/, 'sandbox callback must confirm its isolated test-ledger write');
assert.match(ownerBilling, /Your live subscription and billing are unchanged/, 'sandbox payment must be clearly identified as non-live');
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

// Active subscription state must be loaded before plan selection and must be
// refreshed on authenticated identity changes / visibility return.
assert.match(pricingLanding, /supabase\.rpc\('studioflow_owner_billing'\)/, 'pricing reads the owner billing snapshot on page entry');
assert.match(pricingLanding, /supabase\.auth\.onAuthStateChange/, 'pricing refreshes the owner snapshot after auth changes');
assert.match(pricingLanding, /document\.addEventListener\('visibilitychange'/, 'pricing revalidates an expiring plan when the page becomes visible');
assert.match(pricingLanding, /activeSubscription[\s\S]*?Started on[\s\S]*?Expires on[\s\S]*?Time remaining/, 'active plan banner displays plan, start date, expiry and remaining days');
assert.match(pricingLanding, /not queued[\s\S]*?will[\s\S]*?not activate automatically[\s\S]*?unused days are not credited/i, 'active plan copy explains no queue, automatic activation or unused-day credit');
assert.match(pricingLanding, /onCheckoutEnded: \(message\?: string, issue\?: CheckoutErrorDetails \| null\) => void/, 'direct checkout forwards structured error details to the pricing page');
assert.match(pricingLanding, /checkoutIssue=\{checkoutIssue\}/, 'direct checkout renders the structured error banner on /pricing');
assert.match(pricingLanding, /CheckoutIssueNotice/, 'pricing page shares the structured checkout notice');
assert.match(pricingLanding, /details\.nexora-support/, 'processed-order action opens the existing NEXORA support options');

assert.match(pricingCards, /is-active-plan/, 'active plan card receives its dedicated visual state');
assert.match(pricingCards, /Active Plan/, 'active plan card shows its badge');
assert.match(pricingCards, /Current Active Plan/, 'active plan checkout CTA is replaced with a non-purchasing status');
assert.match(pricingCards, /Available after current plan expires/, 'other plan cards show the lock-period label');
assert.match(pricingCards, /disabled=\{busyPlanId !== null \|\| verificationBlocked \|\| subscriptionLocked\}/, 'plan purchase CTAs are disabled while active or status verification is blocked');
assert.match(pricingCss, /\.sl-compact-card\.is-active-plan[\s\S]*?#16a34a/, 'active plan card has a green border');
assert.match(pricingCss, /\.sl-compact-card__active-badge[\s\S]*?background: #15803d/, 'active plan badge has a green background');

// The Edge Function distinguishes an active-term plan-change block from an
// already-processed order and returns safe, copyable references for both.
assert.match(edge, /ownerDb\.rpc\("studioflow_owner_billing"\)/, 'the checkout Edge Function rechecks active subscription using the user JWT');
assert.match(edge, /ACTIVE_SUBSCRIPTION_LOCKED/, 'the Edge Function rejects a new order while a term is active');
assert.match(edge, /change_policy: "manual_after_expiry"/, 'the active-plan response explicitly identifies the manual-after-expiry policy');
assert.match(edge, /queued: false/, 'the response does not claim that a future plan was queued');
assert.match(edge, /proration_applied: false/, 'the response states that no immediate proration was applied');
assert.match(edge, /unused_days_credited: false/, 'the response states that unused days are not credited');
assert.match(edge, /payment_taken: false/, 'the active-plan block confirms that no new payment was taken');
assert.match(edge, /starts_at:[\s\S]*?ends_at:[\s\S]*?remaining_days:/, 'the active-plan response includes start, expiry and remaining days');
assert.match(edge, /ACTIVE_SUBSCRIPTION_STATUS_UNAVAILABLE/, 'checkout fails closed when the active status cannot be verified');
assert.match(edge, /ORDER_ALREADY_PROCESSED[\s\S]*?order_id: providerOrderId[\s\S]*?subscription_order_id: subscriptionOrderId[\s\S]*?order_status:/, 'already-processed order returns safe order references and status');
const orderLookupIndex = edge.indexOf('const { data: order, error: orderError } = await db.rpc(');
const activeLockDetailsIndex = edge.indexOf('const latestSubscriptionLock = await readActiveSubscriptionLock()', orderLookupIndex);
const processedOrderIndex = edge.indexOf('if (order.status !== "created" && !(order.status === "pending" && order.provider_order_id))');
const pendingOrderResumeIndex = edge.indexOf('if (order.status === "pending" && order.provider_order_id)', processedOrderIndex);
assert.ok(
  orderLookupIndex >= 0 && activeLockDetailsIndex > orderLookupIndex &&
  processedOrderIndex > activeLockDetailsIndex && pendingOrderResumeIndex > processedOrderIndex,
  'the order RPC resolves request-key state first, active-lock details are only read after a typed pre-insert rejection, and processed orders are detected before pending-order reuse',
);
assert.doesNotMatch(edge.slice(orderLookupIndex), /const currentSubscriptionLock = await readActiveSubscriptionLock\(\)/,
  'a successful new order must not be followed by an owner status lookup that could strand the inserted order');
assert.match(ownerBilling, /'ACTIVE_SUBSCRIPTION_LOCKED', 'ORDER_ALREADY_PROCESSED'\]\.includes\(code\)[\s\S]*?\? false/, 'processed orders and active-plan locks are not retryable');
assert.match(edge, /Please do not pay again using this same order/, 'the duplicate-order response warns against paying again');
assert.match(ownerBilling, /export type CheckoutErrorDetails/, 'checkout error details are shared with the pricing route');
assert.match(ownerBilling, /export function CheckoutIssueNotice/, 'one reusable notice renders active-plan and processed-order errors');
assert.match(ownerBilling, /navigator\.clipboard\.writeText\(issue\.referenceId\)/, 'the user can copy the order or request reference in one click');
assert.match(ownerBilling, /let verificationIssue: CheckoutErrorDetails \| null = null/, 'payment verification stores structured support details before throwing');
assert.match(ownerBilling, /setCheckoutIssue\(preservedVerificationIssue\)/, 'payment-pending UI retains the structured verification issue');
assert.match(ownerBilling, /onCheckoutEnded\(verificationMessage, preservedVerificationIssue\)/, 'the pricing route receives the safe request/order references after verification failure');
assert.match(ownerBilling, /Please do not pay again using this same order/, 'processed-order UI displays a clear duplicate-payment warning');
assert.match(ownerBilling, /View Billing History/, 'processed-order owner action links to billing history');
assert.match(ownerBilling, /id="billing-history"/, 'billing history action has a real destination');
assert.match(activeSubscriptionLockMigration, /before insert on studioflow_commercial\.subscription_orders/i, 'database guards live subscription order insertion');
assert.match(activeSubscriptionLockMigration, /before insert on studioflow_commercial\.subscription_test_orders/i, 'database guards Test Mode order insertion');
assert.match(activeSubscriptionLockMigration, /active_workspace_term\(new\.owner_id, clock_timestamp\(\)\)/, 'the insert guard uses the effective active workspace term');
assert.match(activeSubscriptionLockMigration, /billing_period in \('trial', 'days_30', 'annual'\)/, 'active trials and paid monthly/yearly terms are protected');
assert.match(activeSubscriptionLockMigration, /create or replace function public\.studioflow_create_subscription_order[\s\S]*?where owner_id = p_owner[\s\S]*?request_key = p_request_key[\s\S]*?existing_order\.status in \('created', 'pending', 'refund_required'\)[\s\S]*?active_workspace_term\(p_owner, clock_timestamp\(\)\)[\s\S]*?return to_jsonb\(existing_order\)[\s\S]*?active_workspace_term\(p_owner, clock_timestamp\(\)\)[\s\S]*?return studioflow_commercial\.create_subscription_order/i,
  'live RPC resolves existing request keys and processed-order state before checking active term and inserting');
assert.match(activeSubscriptionLockMigration, /create or replace function public\.studioflow_create_subscription_test_order[\s\S]*?where owner_id = p_owner[\s\S]*?request_key = p_request_key[\s\S]*?existing_order\.status in \('created', 'pending'\)[\s\S]*?active_workspace_term\(p_owner, clock_timestamp\(\)\)[\s\S]*?return to_jsonb\(existing_order\)[\s\S]*?active_workspace_term\(p_owner, clock_timestamp\(\)\)[\s\S]*?return studioflow_commercial\.create_subscription_test_order/i,
  'Test RPC follows the same idempotency-first active-term check before insertion');
assert.match(activeSubscriptionLockMigration, /revoke all on function public\.studioflow_create_subscription_order[\s\S]*?from public, anon, authenticated[\s\S]*?grant execute on function public\.studioflow_create_subscription_order[\s\S]*?to service_role/i,
  'the replacement live RPC wrapper remains service-role-only');
assert.match(activeSubscriptionLockMigration, /revoke all on function public\.studioflow_create_subscription_test_order[\s\S]*?from public, anon, authenticated[\s\S]*?grant execute on function public\.studioflow_create_subscription_test_order[\s\S]*?to service_role/i,
  'the replacement Test RPC wrapper remains service-role-only');
assert.match(previewBrowserE2E, /expectedCheckoutConflictResponses/);
assert.match(previewBrowserE2E, /expectedHandledCheckoutConflicts/);
const releaseHistory = JSON.parse(readFileSync('docs/integrations/restored-supabase-history.json', 'utf8'));
const observedMigrationHistory = JSON.parse(readFileSync('docs/integrations/observed-production-migration-applications.json', 'utf8'));
const guardFile = '20261218135539_nexora_active_subscription_checkout_lock.sql';
const ownerHeldGuard = pendingMigrationRegistry.migrations.filter(m => m.file === guardFile);
const approvedGuard = (releaseHistory.release_pending_migrations || []).filter(m => m.file === guardFile);
const appliedGuard = observedMigrationHistory.migrations.filter(m => m.file === guardFile);
assert.equal(ownerHeldGuard.length + approvedGuard.length + appliedGuard.length, 1,
  'the subscription guard must have exactly one active release state');
const normalizedGuard = activeSubscriptionLockMigration.replace(/\r\n?/g, '\n');
const guardHash = createHash('sha256').update(normalizedGuard).digest('hex');
if (ownerHeldGuard.length) {
  assert.equal(pendingMigrationRegistry.status, 'pending_owner_review');
  assert.equal(ownerHeldGuard[0].sha256, guardHash);
} else if (approvedGuard.length) {
  assert.equal(approvedGuard[0].status, 'approved_pending_apply');
  assert.equal(approvedGuard[0].owner_review, 'approved');
  assert.equal(approvedGuard[0].sha256, guardHash);
} else {
  assert.equal(observedMigrationHistory.project_ref, 'zilwgiuiygqqardzutxi');
  assert.ok(Number.isInteger(appliedGuard[0].database_statement_count) && appliedGuard[0].database_statement_count > 0);
  assert.equal(appliedGuard[0].git_blob_sha, createHash('sha1').update('blob ' + Buffer.byteLength(normalizedGuard) + '\0').update(normalizedGuard).digest('hex'));
}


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
assert.match(edgeDeployJob, /if: steps\.release_decision\.outputs\.deploy == 'true'[\s\S]*?supabase functions deploy studioflow-subscriptions/, 'the release decision gates the actual Edge Function deploy');
assert.match(productionRelease, /github\.event_name == 'push' &&\s+needs\.deploy_subscription_function\.result == 'success'/, 'automatic Render production releases require the subscription release check');

console.log('PASS: owner session, exact-origin production Live/Test checkout, isolated Test ledger, Standard Checkout order integrity, UPI/QR placeholder guard, sanitized provider diagnostics, and safe production Edge Function release.');
