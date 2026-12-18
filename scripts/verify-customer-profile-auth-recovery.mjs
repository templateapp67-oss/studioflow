// Regression guard for expired-session recovery and the separation between
// session failures and ambiguous legacy phone/WhatsApp contact warnings.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let checks = 0;
const ok = label => { checks += 1; console.log(`PASS: ${label}`); };
const hook = readFileSync('src/components/customer/useCustomerProfile.ts', 'utf8');
const app = readFileSync('src/components/CustomerApp.tsx', 'utf8');
const profile = readFileSync('src/components/customer/Profile.tsx', 'utf8');
const fix = readFileSync('supabase/migrations/20261128000000_fix_studioflow_android_profile_permissions.sql', 'utf8');

/* Authenticated-only grants remain fail-closed. */
assert.match(fix, /revoke all on function public\.studioflow_android_profile\(\) from public, anon;/);
assert.match(fix, /grant execute on function public\.studioflow_android_profile\(\) to authenticated;/);
assert.match(fix, /revoke all on function studioflow_android_private\.profile\(\) from public, anon;/);
ok('profile RPC remains restricted to authenticated users');

/* Expired/missing sessions still receive a sign-in recovery, not a generic retry. */
assert.match(hook, /export function isMissingSessionError/);
assert.match(hook, /code==='42501'/);
assert.match(hook, /PGRST301/);
assert.match(hook, /permission denied for function/);
assert.match(app, /account\.authRequired\?/);
assert.match(app, /Sign in again/);
assert.match(app, /account\.loaded&&account\.failed&&tab!=='bookings'/);
ok('actual authentication failures keep their sign-in recovery path');

/* Contact collisions are non-blocking and never choose an account to merge into. */
assert.match(hook, /if\(!isCustomerIdentityConflictError\(error\)\)throw error/);
assert.match(hook, /eq\('customer_id',uid\)\.maybeSingle\(\)/);
const fullPageStart=app.indexOf("if(session&&account.loaded&&account.failed&&tab!=='bookings')");
const bookingsBranch=app.indexOf(":tab==='bookings'?", fullPageStart);
assert.ok(fullPageStart>=0 && bookingsBranch>fullPageStart);
assert.doesNotMatch(app.slice(fullPageStart,bookingsBranch), /account\\.identityConflict/);

console.log(`\n${checks}/${checks} checks passed.`);
