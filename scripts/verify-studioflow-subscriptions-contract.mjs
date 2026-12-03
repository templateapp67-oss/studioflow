import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveSubscriptionDatabaseTarget, resolveSubscriptionGatewayState } from '../supabase/functions/_shared/subscriptionEnvironment.mjs';

const edge = readFileSync('supabase/functions/studioflow-subscriptions/index.ts', 'utf8');
const config = readFileSync('supabase/config.toml', 'utf8');
const ownerBilling = readFileSync('src/components/OwnerPlanBilling.tsx', 'utf8');
const pricing = readFileSync('src/lib/nexoraPricing.ts', 'utf8');

assert.match(config, /\[functions\.studioflow-subscriptions\]\s*\nverify_jwt\s*=\s*false/m);
assert.match(edge, /authDb\.auth\.getUser\(token\)/, 'owner bearer must be checked by the Auth project');
assert.match(edge, /studioflow_is_salon_owner/, 'valid user sessions must pass salon-owner authorization');
assert.match(edge, /ownerDb\.rpc\(\s*"studioflow_is_salon_owner"/, 'owner authorization RPC must run with the user JWT');
assert.match(edge, /SUPABASE_PUBLISHABLE_KEYS/, 'owner-scoped client must use the Supabase publishable API key');
assert.doesNotMatch(edge, /SUBSCRIPTION_STAGING_SERVICE_ROLE_KEY|SUBSCRIPTION_STAGING_PROJECT_URL/, 'cross-project credentials must not be used');
assert.match(edge, /const databaseTarget = resolveSubscriptionDatabaseTarget\(\{/);
assert.match(edge, /const databaseSafe = databaseTarget\.allowed/);
assert.match(edge, /const db = databaseSafe \? authDb : null/, 'commercial database must reuse the authenticated project');
const prod = 'https://zilwgiuiygqqardzutxi.supabase.co';
const stage = 'https://nuwhwhlbhirzcrwzquzg.supabase.co';
const target = (url, mode, id, extra = {}) => resolveSubscriptionDatabaseTarget({
  authProjectUrl: url, authServiceKey: 'fixture-service-key',
  gatewayMode: mode, gatewayKeyId: id, ...extra
});
const live = target(prod, 'live', 'rzp_live_fixture');
assert.equal(live.allowed, true);
assert.equal(live.mode, 'production-live');
assert.equal(live.databaseUrl, prod);
assert.equal(live.serviceRoleKey, 'fixture-service-key');
const isolated = target(stage, 'test', 'rzp_test_fixture');
assert.equal(isolated.allowed, true);
assert.equal(isolated.databaseUrl, stage);
assert.equal(isolated.mode, 'isolated-staging');
for (const invalid of [
  target(prod, 'test', 'rzp_test_fixture'),
  target(prod, 'live', 'rzp_test_fixture'),
  target(prod, 'test', 'rzp_live_fixture'),
  target(prod, '', 'rzp_live_fixture'),
  target(stage, 'live', 'rzp_live_fixture'),
  target(stage, 'test', 'rzp_live_fixture'),
  target('https://unknown.supabase.co', 'live', 'rzp_live_fixture'),
  target(prod + '/wrong', 'live', 'rzp_live_fixture'),
  target(prod, 'live', 'rzp_live_fixture', {authServiceKey: ''}),
  target(prod, 'test', 'rzp_test_fixture', {stagingProjectUrl:stage,stagingServiceKey:'stage-key'}),
]) {
  assert.equal(invalid.allowed, false, 'mismatched or unknown targets must fail closed');
  assert.equal(invalid.databaseUrl, '');
  assert.equal(invalid.serviceRoleKey, '');
}
const ignored = target(prod,'live','rzp_live_fixture',{stagingProjectUrl:stage,stagingServiceKey:'stage-key'});
assert.equal(ignored.databaseUrl,prod);
assert.equal(ignored.serviceRoleKey,'fixture-service-key');
const settings = { databaseTarget:live,keySecret:'fixture-secret',webhookSecret:'fixture-webhook',checkoutEnabled:true,liveReleaseApproved:true,supplierTaxReady:true };
assert.deepEqual(resolveSubscriptionGatewayState(settings), {configured:true,checkoutReady:true});
for (const override of [{checkoutEnabled:false},{liveReleaseApproved:false},{supplierTaxReady:false},{webhookSecret:''},{keySecret:''},{databaseTarget:target(prod,'test','rzp_test_fixture')}]) {
  assert.equal(resolveSubscriptionGatewayState({...settings,...override}).checkoutReady,false);
}
assert.equal(resolveSubscriptionGatewayState({...settings,checkoutEnabled:false}).configured,true,'existing signed payment/refund events must remain processable with new checkout disabled');
assert.equal(resolveSubscriptionGatewayState({...settings,databaseTarget:isolated,liveReleaseApproved:false,supplierTaxReady:false}).checkoutReady,true);

assert.match(edge, /authDb\.rpc\(\s*"studioflow_edge_rate_limit_claim"/, 'server-side rate limiting must remain active');
assert.match(edge, /gatewayMode: mode,\s*gatewayKeyId: keyId/, 'server mode and key must be checked by the database target guard');
assert.match(edge, /payment\.status !== "captured"/, 'activation requires a captured provider payment');
assert.match(edge, /payment\.captured/, 'webhook handling must recognize captured payments');
assert.match(edge, /if \(!webhookSecret\)/, 'webhooks fail closed when their signing secret is not configured');
assert.match(edge, /gateway_configured:\s*configured/, 'status reports gateway configuration separately from Auth');
assert.match(edge, /checkout_enabled: checkoutReady/, 'checkout status uses the guarded server decision');
assert.match(edge, /if \(!checkoutReady\) return respond\(\{ error: "CHECKOUT_DISABLED"/, 'order creation cannot bypass the live release and tax gates');
assert.match(edge, /SUBSCRIPTION_LIVE_RELEASE_APPROVED/, 'live checkout requires explicit release approval');
const statusBlock = edge.slice(edge.indexOf('if (body.action === "status")'), edge.indexOf('if (body.action === "download_invoice"'));
assert.ok(statusBlock.startsWith('if (body.action === "status")'), 'status action exists');
assert.doesNotMatch(statusBlock, /GATEWAY_NOT_CONFIGURED/, 'billing status must not be blocked by missing gateway credentials');
assert.match(edge, /if \(body\.action === "verify_payment"\)\s*\{/, 'payment verification must be explicitly dispatched');

assert.match(ownerBilling, /supabase\.auth\.getSession\(\)/, 'owner UI must use the current Supabase session');
assert.match(ownerBilling, /supabase\.rpc\('studioflow_owner_billing'\)/, 'owner dashboard must load live owner billing RPC data');
assert.match(ownerBilling, /supabase\.rpc\('studioflow_activate_trial'/, 'trial activation must use the secured database RPC');
assert.match(ownerBilling, /supabase\.rpc\('studioflow_save_billing_profile'/, 'billing profile must persist through the owner RPC');
assert.match(ownerBilling, /supabase\.functions\.invoke\('studioflow-subscriptions'/, 'owner UI must use the subscription Edge Function');
assert.match(ownerBilling, /action: 'create_order'/, 'paid checkout must request a server-priced order');
assert.match(ownerBilling, /action: 'verify_payment'/, 'paid checkout callback must verify through the server');
assert.match(ownerBilling, /gateway\.checkoutEnabled && gateway\.databaseSafe && gateway\.configured/, 'client checkout requires backend confirmation');
assert.match(ownerBilling, /if \(!checkoutReady \|\| !snapshot\?\.billing_profile\)/, 'checkout handler must reject unavailable gateway');
assert.match(ownerBilling, /disabled=\{!checkoutReady \|\|/, 'checkout button must enforce all gateway conditions');
assert.match(ownerBilling, /window\.Razorpay/, 'existing Razorpay Checkout SDK must be used');
assert.doesNotMatch(ownerBilling, /YOUR_OWNER_ACCESS_TOKEN|localStorage.*access_token/i, 'no copied JWT or raw persisted token');
assert.match(ownerBilling, /0% Nexora booking commission/);
assert.match(ownerBilling, /Marketplace Partner is a separate model/);
assert.match(ownerBilling, /No subscription invoice records exist yet/, 'dashboard must not invent invoices');

assert.match(pricing, /TRIAL_POLICY = \{ days: 14, planId: 'standard', planIds: \['standard'\]/, 'trial selection must be Standard only');
assert.match(ownerBilling, /p_plan: TRIAL_POLICY\.planId/, 'owner trial must use the approved plan');
assert.match(pricing, /requiresCard: false, autoCharge: false, activationConfigured: true/);
assert.doesNotMatch(ownerBilling, /invoiceNumber\s*:\s*["'][A-Z0-9-]+["']/i, 'no hard-coded/invented invoice numbers');

console.log('PASS: owner session and owner RPC, real subscription snapshot/profile/trial integration, same-project live/test guards, Razorpay Checkout flow, and invoice honesty contract.');
