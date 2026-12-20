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

/* 1. The migration that owns the grants is still the fail-closed one. */
assert.match(fix, /revoke all on function public\.studioflow_android_profile\(\) from public, anon;/,
  'public/anon must stay revoked');
assert.match(fix, /grant execute on function public\.studioflow_android_profile\(\) to authenticated;/,
  'authenticated must be granted');
assert.match(fix, /revoke all on function studioflow_android_private\.profile\(\) from public, anon;/,
  'the SECURITY DEFINER inner function must also be fail-closed');
ok('the grant migration remains fail-closed and still grants authenticated');

/* 2. The classification exists and is exported (so it is testable, not inline). */
assert.match(hook, /export function isMissingSessionError/,
  'isMissingSessionError must be exported for testing');
assert.match(hook, /code==='42501'/, '42501 insufficient_privilege must be recognised');
assert.match(hook, /PGRST301/, 'PGRST301 must be recognised');
assert.match(hook, /permission denied for function/, 'the exact Postgres message must be recognised');
ok('dead-session errors are classified by code and by message');

/* 3. Both failure branches carry the flag, not just the fresh-state one. */
const catchBlock = hook.slice(hook.indexOf('catch(e){if(id===ticket.current'));
assert.match(catchBlock.slice(0, 400), /const authRequired=isMissingSessionError\(e\)/,
  'the flag must be computed once in the catch');
assert.equal((catchBlock.slice(0, 400).match(/authRequired/g) || []).length >= 3, true,
  'the flag must reach both the existing-state and fresh-state branches');
ok('both failure branches carry authRequired');

/* 4. The UI no longer offers Retry alone for a dead session. */
const genericFailureStart = app.indexOf("if(session&&account.loaded&&account.failed&&tab!=='bookings'&&!account.contactConflict)");
assert.ok(genericFailureStart >= 0,
  'the full-page failure guard must preserve My Bookings and recoverable contact-conflict access');
const deadEnd = app.slice(genericFailureStart, genericFailureStart + 1200);
assert.match(deadEnd, /account\.authRequired/, 'the UI must branch on authRequired');
assert.match(deadEnd, /Sign in again/, 'a dead session must offer sign-in recovery');
assert.doesNotMatch(deadEnd, /Could not load your customer profile<\/h1><p role="alert" className="mb-4">\{account\.error/,
  'a dead session must not report itself as a generic profile load failure');
ok('the failure screen offers sign-in recovery instead of an endless Retry');

/* 5. Touch targets on the new controls meet the 44px floor. */
const buttons = deadEnd.match(/className="[^"]*"/g) || [];
assert.ok(buttons.filter((c) => c.includes('min-h-11')).length >= 2,
  'both recovery buttons must meet the 44px target');
ok('recovery controls meet the 44px touch target');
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
const fullPageStart=app.indexOf("if(session&&account.loaded&&account.failed&&tab!=='bookings'&&!account.contactConflict)");
const bookingsBranch=app.indexOf(":tab==='bookings'?", fullPageStart);
assert.ok(fullPageStart>=0 && bookingsBranch>fullPageStart);
assert.doesNotMatch(app.slice(fullPageStart,bookingsBranch), /account\.identityConflict/);

console.log(`\n${checks}/${checks} checks passed.`);
