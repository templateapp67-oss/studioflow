// Static migration contract check. The full SQL chain is also applied by the
// offline migration verifier in CI; this file asserts the Phase 03 policy
// cannot regress to allowing a Grow trial.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(
  'supabase/migrations/20261203120000_phase03_standard_only_trial.sql',
  'utf8',
);
assert.match(migration, /create or replace function studioflow_private\.activate_trial/i);
assert.match(migration, /p_plan is distinct from 'standard'/i);
assert.doesNotMatch(migration, /p_plan not in\s*\(\s*'grow'\s*,\s*'standard'\s*\)/i);
assert.match(migration, /where plan_key = 'standard'[\s\S]*?billing_period = 'trial'[\s\S]*?price_paise = 0/i);
assert.match(migration, /started \+ interval '14 days'/i);
assert.match(migration, /'auto_charge', false/i);
assert.match(migration, /'commission_bps', 0/i);
assert.match(migration, /request_key[\s\S]*?'one-time-trial'/i);

// Preserve the existing Free Forever no-term fallback. No plan rows are deleted.
const freeMigration = readFileSync(
  'supabase/migrations/20261203111354_studioflow_free_forever_plan_fallback.sql',
  'utf8',
);
assert.match(freeMigration, /create or replace function studioflow_commercial\.effective_entitlements/i);
assert.match(freeMigration, /Free Forever[\s\S]*?active paid\/trial term always takes precedence/i);
assert.match(freeMigration, /where plan_key = 'free'[\s\S]*?billing_period = 'legacy'[\s\S]*?price_paise = 0/i);

console.log('PASS Phase 03 trial policy migration: Standard-only 14-day no-auto-charge RPC and preserved Nexora Free fallback.');
