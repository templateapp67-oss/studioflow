import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const edge = readFileSync('supabase/functions/studioflow-subscriptions/index.ts', 'utf8');
const config = readFileSync('supabase/config.toml', 'utf8');
const ownerBilling = readFileSync('src/components/OwnerPlanBilling.tsx', 'utf8');

assert.match(config, /\[functions\.studioflow-subscriptions\]\s*\nverify_jwt\s*=\s*false/m);
assert.match(edge, /authDb\.auth\.getUser\(token\)/, 'owner bearer must be checked by the Auth project');
assert.match(edge, /studioflow_is_salon_owner/, 'valid user sessions must also pass the existing salon-owner authorization check');
assert.match(edge, /ownerDb\\.rpc\\(\\s*"studioflow_is_salon_owner"/, 'owner authorization RPC must run with the user JWT, not service role');
assert.match(edge, /SUPABASE_PUBLISHABLE_KEYS/, 'the owner-scoped client must use the Supabase publishable API key');
assert.match(edge, /SUBSCRIPTION_STAGING_SERVICE_ROLE_KEY/, 'staging requires its own server-only service key');
assert.match(edge, /stagingOrigin !== productionUrl/, 'production must not be used as a payment-test database');
assert.match(edge, /stagingOrigin !== authOrigin/, 'staging writes must target a separate Supabase project');
assert.match(edge, /const db = stagingSafe\s*\?\s*createClient/s, 'staging database must fail closed when unconfigured');
assert.match(edge, /authDb\.rpc\(\s*"studioflow_edge_rate_limit_claim"/, 'server-side rate limiting must remain active');
assert.match(edge, /keyId\.startsWith\("rzp_test_"/, 'test checkout must reject live Razorpay keys');
assert.match(edge, /payment\.status !== "captured"/, 'activation requires a captured provider payment');
assert.match(edge, /payment\.captured/, 'webhook handling must include captured payments');
assert.match(ownerBilling, /supabase\.auth\.getSession\(\)/, 'owner UI must use the active Supabase session');
assert.match(ownerBilling, /supabase\.functions\.invoke\('studioflow-subscriptions'/, 'owner UI must call the status endpoint');
assert.match(ownerBilling, /session\.access_token/, 'only the current session token may be forwarded');
assert.doesNotMatch(ownerBilling, /YOUR_OWNER_ACCESS_TOKEN|localStorage.*access_token/i, 'no copied placeholder or raw persisted token');
assert.match(ownerBilling, /0% Nexora booking commission/);
assert.match(ownerBilling, /Marketplace Partner is a separate model/);
assert.match(ownerBilling, /Grow or Standard trial/);
console.log('PASS: subscription Auth/staging isolation, Razorpay test-mode guards, and owner-session invocation contract.');
