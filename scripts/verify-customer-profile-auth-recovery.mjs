// Regression guard for the reported failure:
//   /customer-app?tab=bookings -> "Could not load your customer profile —
//   permission denied for function studioflow_android_profile"
//
// Root cause was NOT a missing grant. 20261128000000 already grants EXECUTE to
// authenticated (verified live: postgres, service_role, authenticated). The RPC is
// granted to authenticated only, so when the browser holds an expired or absent
// access token PostgREST executes the call as `anon` and Postgres answers
// "permission denied for function studioflow_android_profile".
//
// The real defect was the client: that error was treated like a network blip and
// offered a Retry button, which resends the same dead token and fails identically
// forever. This proves the classification AND that the UI stops offering a dead end.
//
// Run: node scripts/verify-customer-profile-auth-recovery.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let checks = 0;
const ok = (label) => { checks += 1; console.log(`PASS: ${label}`); };

const hook = readFileSync('src/components/customer/useCustomerProfile.ts', 'utf8');
const app = readFileSync('src/components/CustomerApp.tsx', 'utf8');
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
const recoveryGuard = "if(session&&account.loaded&&account.failed&&tab!=='bookings')";
const recoveryStart = app.indexOf(recoveryGuard);
assert.notEqual(recoveryStart, -1,
  'profile failure must retain the full-screen recovery screen outside the bookings tab');
const deadEnd = app.slice(recoveryStart, recoveryStart + 1800);
assert.match(deadEnd, /account\.authRequired/, 'the UI must branch on authRequired');
assert.match(deadEnd, /Sign in again/, 'a dead session must offer sign-in recovery');
assert.match(deadEnd, /account\.identityConflict/,
  'phone/WhatsApp identity conflicts must have distinct recovery copy');
assert.doesNotMatch(deadEnd, /Could not load your customer profile<\/h1><p role="alert" className="mb-4">\{account\.error/,
  'a dead session must not report itself as a generic profile load failure');
ok('the non-bookings failure screen offers sign-in recovery instead of an endless Retry');
assert.match(app, /account\.loaded&&account\.failed&&tab!=='bookings'/,
  'an account profile failure must not hide the requested bookings tab');
assert.match(app, /Sign out & switch account/,
  'identity conflicts must provide an account-switch recovery action');
ok('booking deep links remain visible while profile failure recovery is shown inline');

/* 5. Touch targets on the new controls meet the 44px floor. */
const buttons = deadEnd.match(/className="[^"]*"/g) || [];
assert.ok(buttons.filter((c) => c.includes('min-h-11')).length >= 2,
  'both recovery buttons must meet the 44px target');
ok('recovery controls meet the 44px touch target');

console.log(`\n${checks}/${checks} checks passed.`);
