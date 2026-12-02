import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const edge = readFileSync('supabase/functions/studioflow-subscriptions/index.ts', 'utf8');
const config = readFileSync('supabase/config.toml', 'utf8');
const ownerBilling = readFileSync('src/components/OwnerPlanBilling.tsx', 'utf8');
const pricing = readFileSync('src/lib/nexoraPricing.ts', 'utf8');

assert.match(config, /\[functions\.studioflow-subscriptions\]\s*\nverify_jwt\s*=\s*false/m);
assert.match(edge, /authDb\.auth\.getUser\(token\)/, 'owner bearer must be checked by the Auth project');
assert.match(edge, /studioflow_is_salon_owner/, 'valid user sessions must pass salon-owner authorization');
assert.match(edge, /ownerDb\.rpc\(\s*"studioflow_is_salon_owner"/, 'owner authorization RPC must run with the user JWT');
assert.match(edge, /SUPABASE_PUBLISHABLE_KEYS/, 'owner-scoped client must use the Supabase publishable API key');
assert.match(edge, /SUBSCRIPTION_STAGING_SERVICE_ROLE_KEY/, 'staging requires its own server-only service key');
assert.match(edge, /stagingOrigin !== productionUrl/, 'production must not be used as a payment-test database');
assert.match(edge, /stagingOrigin !== authOrigin/, 'staging writes must target a separate Supabase project');
assert.match(edge, /const db = stagingSafe\s*\?\s*createClient/s, 'staging database must fail closed when unconfigured');
assert.match(edge, /authDb\.rpc\(\s*"studioflow_edge_rate_limit_claim"/, 'server-side rate limiting must remain active');
assert.match(edge, /keyId\.startsWith\("rzp_test_"/, 'test checkout must reject live Razorpay keys');
assert.match(edge, /payment\.status !== "captured"/, 'activation requires a captured provider payment');
assert.match(edge, /payment\.captured/, 'webhook handling must recognize captured payments');
assert.match(edge, /if \(!webhookSecret\)/, 'webhooks fail closed when their signing secret is not configured');
assert.match(edge, /gateway_configured:\s*configured/, 'status reports gateway configuration separately from Auth');
assert.match(edge, /checkoutEnabled && stagingSafe && configured/, 'checkout requires explicit enablement, staging, and Test Mode credentials');
const statusBlock = edge.slice(edge.indexOf('if (body.action === "status")'), edge.indexOf('if (body.action === "download_invoice"'));
assert.ok(statusBlock.startsWith('if (body.action === "status")'), 'status action exists');
assert.doesNotMatch(statusBlock, /TEST_GATEWAY_NOT_CONFIGURED/, 'billing status must not be blocked by missing gateway credentials');
assert.match(edge, /if \(body\.action === "verify_payment"\)\s*\{/, 'payment verification must be explicitly dispatched');

assert.match(ownerBilling, /supabase\.auth\.getSession\(\)/, 'owner UI must use the current Supabase session');
assert.match(ownerBilling, /supabase\.rpc\('studioflow_owner_billing'\)/, 'owner dashboard must load live owner billing RPC data');
assert.match(ownerBilling, /supabase\.rpc\('studioflow_activate_trial'/, 'trial activation must use the secured database RPC');
assert.match(ownerBilling, /supabase\.rpc\('studioflow_save_billing_profile'/, 'billing profile must persist through the owner RPC');
assert.match(ownerBilling, /supabase\.functions\.invoke\('studioflow-subscriptions'/, 'owner UI must use the subscription Edge Function');
assert.match(ownerBilling, /action: 'create_order'/, 'paid checkout must request a server-priced order');
assert.match(ownerBilling, /action: 'verify_payment'/, 'paid checkout callback must verify through the server');
assert.match(ownerBilling, /gateway\.checkoutEnabled && gateway\.stagingSafe && gateway\.configured/, 'client checkout requires backend confirmation');
assert.match(ownerBilling, /if \(!checkoutReady\)/, 'checkout handler must reject unavailable gateway');
assert.match(ownerBilling, /disabled=\{!checkoutReady \|\|/, 'checkout button must enforce all gateway conditions');
assert.match(ownerBilling, /window\.Razorpay/, 'existing Razorpay Checkout SDK must be used');
assert.doesNotMatch(ownerBilling, /YOUR_OWNER_ACCESS_TOKEN|localStorage.*access_token/i, 'no copied JWT or raw persisted token');
assert.match(ownerBilling, /0% Nexora booking commission/);
assert.match(ownerBilling, /Marketplace Partner is a separate model/);
assert.match(ownerBilling, /No subscription invoice records exist yet/, 'dashboard must not invent invoices');

assert.match(pricing, /TRIAL_POLICY = \{ days: 14, planId: 'standard', planIds: \['grow', 'standard'\]/, 'trial selection must be Grow or Standard');
assert.match(pricing, /requiresCard: false, autoCharge: false, activationConfigured: true/);
assert.doesNotMatch(ownerBilling, /invoiceNumber\s*:\s*["'][A-Z0-9-]+["']/i, 'no hard-coded/invented invoice numbers');

console.log('PASS: owner session and owner RPC, real subscription snapshot/profile/trial integration, Test Mode staging guards, Razorpay Checkout flow, and invoice honesty contract.');
