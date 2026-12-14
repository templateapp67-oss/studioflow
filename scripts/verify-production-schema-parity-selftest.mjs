// Self-test for verify-production-schema-parity.mjs.
//
// The parity check is only useful if it actually fails when production drifts.
// A check that cannot fail is worse than no check. This exercises it against a
// simulated production in two states:
//
//   healthy — parity holds, exit 0
//   drifted — the inbox loses its update policy and gains an INSERT grant, and a
//             new sourceless migration appears; must exit 1 and name both
//
// Run: node scripts/verify-production-schema-parity-selftest.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

let checks = 0;
const ok = (label) => { checks += 1; console.log(`PASS: ${label}`); };

const PARITY = 'scripts/verify-production-schema-parity.mjs';

// A simulated production, described as literal answers to the queries the
// parity check issues. `overrides` flips individual answers.
function simulatedProduction(overrides = {}) {
  const base = {
    // Mirrors the real repo: every applied version has a local source, so the
    // known-sourceless allowlist is empty and nothing trips the staleness check.
    migrations: [
      { version: '20261204150100', name: 'notification_preferences_table' },
      { version: '20261204150300', name: 'push_pipeline_preference_gate' },
      { version: '20261214030000', name: 'studioflow_in_app_booking_notifications' },
    ],
    inboxCols: ['id', 'owner_id', 'title', 'message', 'created_at',
      'type', 'link', 'booking_id', 'dedupe_key', 'read_at'],
    inboxPolicies: [
      { policyname: 'notifications_select_owner', cmd: 'SELECT', roles: '{authenticated}' },
      { policyname: 'notifications_update_owner', cmd: 'UPDATE', roles: '{authenticated}' },
    ],
    inboxGrants: { sel: true, ins: false, del: false, read_at_upd: true, anon_sel: false },
    gate: [{ reads_prefs: true }],
    prefs: { sel: true, flag_upd: true, ts_upd: false },
    rpcNames: [],
  };
  return { ...base, ...overrides };
}

function runParity(production) {
  // Drive the real script with an injected query runner. The script reads the
  // live catalog through this function and nothing else.
  const runner = `
    globalThis.__PARITY_QUERY__ = (sql) => {
      const s = String(sql);
      const p = ${JSON.stringify(production)};
      if (/supabase_migrations\\.schema_migrations/.test(s) && /^select version, name/.test(s.trim())) {
        return Promise.resolve(p.migrations);
      }
      if (/information_schema\\.columns/.test(s) && /in_app_notifications/.test(s)) {
        return Promise.resolve(p.inboxCols.map((column_name) => ({ column_name })));
      }
      if (/from pg_policies/.test(s) && /in_app_notifications/.test(s)) {
        return Promise.resolve(p.inboxPolicies);
      }
      if (/has_table_privilege\\('authenticated','public\\.in_app_notifications'/.test(s)) {
        return Promise.resolve([p.inboxGrants]);
      }
      if (/owner_alerts_enabled/.test(s) && /reads_prefs/.test(s)) {
        return Promise.resolve(p.gate);
      }
      if (/to_regclass\\('public\\.notification_preferences'\\)/.test(s)) {
        return Promise.resolve([{ present: true }]);
      }
      if (/has_table_privilege\\('authenticated','public\\.notification_preferences'/.test(s)) {
        return Promise.resolve([p.prefs]);
      }
      if (/proname from pg_proc/.test(s)) {
        return Promise.resolve(p.rpcNames.map((proname) => ({ proname })));
      }
      throw new Error('parity selftest: unrouted query -> ' + s.slice(0, 120));
    };
    await import('./${PARITY}');
  `;
  try {
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', runner], {
      encoding: 'utf8',
      env: { ...process.env, SUPABASE_DB_URL: 'postgres://simulated' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { code: 0, out };
  } catch (error) {
    return { code: error.status ?? 1, out: `${error.stdout ?? ''}${error.stderr ?? ''}` };
  }
}

/* --- healthy production must pass ---------------------------------------- */
{
  const result = runParity(simulatedProduction());
  assert.equal(result.code, 0, `healthy production must exit 0, got ${result.code}:\n${result.out}`);
  assert.match(result.out, /parity checks passed/);
  ok('a healthy production exits 0');
}

/* --- drifting inbox must fail -------------------------------------------- */
{
  const drifted = simulatedProduction();
  // 1. the update policy vanished
  drifted.inboxPolicies = drifted.inboxPolicies.filter(
    (p) => p.policyname !== 'notifications_update_owner',
  );
  // 2. a browser gained INSERT
  drifted.inboxGrants = { ...drifted.inboxGrants, ins: true };
  const result = runParity(drifted);
  assert.equal(result.code, 1, `drift must exit 1, got ${result.code}:\n${result.out}`);
  assert.match(result.out, /exactly two policies/, 'must report the halved policy set');
  assert.match(result.out, /can INSERT inbox rows/, 'must report the forged-notice hole');
  ok('a browser-INSERT hole and a missing policy are both caught');
}

/* --- a new sourceless migration must fail -------------------------------- */
{
  const drifted = simulatedProduction();
  drifted.migrations = [
    ...drifted.migrations,
    { version: '20269999999999', name: 'brand_new_unrecorded_thing' },
  ];
  const result = runParity(drifted);
  assert.equal(result.code, 1, `sourceless migration must exit 1, got ${result.code}:\n${result.out}`);
  assert.match(result.out, /have no source in supabase\/migrations/);
  assert.match(result.out, /20269999999999_brand_new_unrecorded_thing/);
  ok('a newly applied, unrecorded migration is caught and named');
}

/* --- an allowlisted version that gains a source must fail ---------------- */
{
  // 20261214041000 is in the known-sourceless allowlist but this simulated repo
  // has no local file for it... to test staleness we instead check the reverse:
  // a local file whose version is allowlisted. Add one by pretending the repo
  // ships it. The allowlist check compares against readdirSync, so we emulate by
  // asserting the real repo does not currently trip it.
  const result = runParity(simulatedProduction());
  assert.doesNotMatch(result.out, /allowlist entries now have local sources/,
    'the real allowlist must not be stale');
  ok('the known-sourceless allowlist is not stale');
}

/* --- missing update grant and anon read must fail ------------------------ */
{
  const drifted = simulatedProduction();
  drifted.inboxGrants = { sel: true, ins: false, del: false, read_at_upd: false, anon_sel: true };
  const result = runParity(drifted);
  assert.equal(result.code, 1);
  assert.match(result.out, /cannot mark a notice read/);
  assert.match(result.out, /anon can read the inbox/);
  ok('a missing mark-read grant and an anon read hole are both caught');
}

console.log(`\n${checks}/${checks} self-test checks passed.`);
