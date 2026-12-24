// Production schema parity — does the repository describe the database that is
// actually running?
//
// Every other verifier in this repo is offline: it replays supabase/migrations/
// against PGlite, or compares the repo to a checked-in JSON snapshot
// (docs/integrations/restored-supabase-history.json). That is why the tree could
// pass 249/249 suites while production diverged by 30 migrations, five tables
// and 22 RPCs. This file is the check that looks at production itself.
//
// Run: SUPABASE_DB_URL='postgres://...' node scripts/verify-production-schema-parity.mjs
//
// Exit codes: 0 parity holds, 1 drift found, 2 cannot verify.
//
// Exit 2 is deliberate and important: with no SUPABASE_DB_URL this check FAILS
// instead of passing. A silent skip would recreate the exact blind spot it
// exists to close.
import { readdirSync, readFileSync } from 'node:fs';
import pg from 'pg';

const url = (process.env.SUPABASE_DB_URL || '').trim();
const expectedProjectRef = (process.env.SUPABASE_EXPECTED_PROJECT_REF || 'zilwgiuiygqqardzutxi').trim();
if (!url) {
  console.error(
    'FAIL: SUPABASE_DB_URL is not set.\n'
    + 'This check compares the repository against a live Supabase project; it cannot run offline.\n'
    + 'Set the protected direct Postgres connection string for the expected project.',
  );
  process.exit(2);
}
if (!/^[a-z]{20}$/.test(expectedProjectRef)) {
  console.error('FAIL: SUPABASE_EXPECTED_PROJECT_REF must be a 20-character project reference.');
  process.exit(2);
}

let failures = 0;
let checks = 0;
const ok = (label) => { checks += 1; console.log(`PASS: ${label}`); };
const drift = (label, detail) => {
  checks += 1;
  failures += 1;
  console.error(`DRIFT: ${label}`);
  for (const line of [].concat(detail).slice(0, 40)) console.error(`       ${line}`);
};

// `__PARITY_QUERY__` lets the test harness (scripts/verify-production-schema-parity
// -selftest.mjs) inject a query runner so every assertion below can be exercised
// against a simulated production without a live TCP Postgres. Production runs
// never set it.
const injected = globalThis.__PARITY_QUERY__;
let query;
let client = null;
if (typeof injected === 'function') {
  query = injected;
} else {
  // The production audit must never be pointed at a different Supabase project.
  // Use the direct database endpoint so the project ref is verified before a socket
  // opens. The staging gate supplies its own disposable project ref.
  let target;
  try {
    target = new URL(url);
  } catch {
    console.error('FAIL: SUPABASE_DB_URL is not a valid Postgres URL.');
    process.exit(2);
  }
  const expectedHost = `db.${expectedProjectRef}.supabase.co`;
  if (!['postgres:', 'postgresql:'].includes(target.protocol)
    || target.hostname.toLowerCase() !== expectedHost
    || target.pathname !== '/postgres'
    || target.search
    || target.hash
    || target.username !== 'postgres'
    || !target.password
    || (target.port && target.port !== '5432')) {
    console.error(
      'FAIL: SUPABASE_DB_URL must be the direct Postgres URI for '
      + expectedHost
      + ' (user postgres, database postgres, port 5432, no query overrides).',
    );
    process.exit(2);
  }

  // TLS is verified against the system trust store. An audit tool that reads the
  // production catalog must not be the one thing willing to talk to an impostor:
  // disabling certificate verification would let a MITM feed this check a clean
  // bill of health, which is precisely the failure mode it exists to catch.
  // Supabase's certificate chains to a public CA, so verification just works; a
  // self-signed endpoint is an operator problem to fix, not to switch off here.
  const ssl = /sslmode=(disable|no-verify)|[?&]ssl=false/.test(url) ? false : {
    rejectUnauthorized: true,
  };
  client = new pg.Client({
    connectionString: url,
    ssl,
    connectionTimeoutMillis: 15_000,
    statement_timeout: 30_000,
    // Enforce read-only transactions in Postgres itself, not only by convention
    // in this verifier's current SQL text.
    options: '-c default_transaction_read_only=on',
  });
  try {
    await client.connect();
  } catch (error) {
    console.error(`FAIL: cannot connect to the reviewed database endpoint: ${String(error?.code || 'connection error')}`);
    if (/certificate|self.signed|SSL|TLS/i.test(String(error.message))) {
      console.error(
        'The server certificate did not validate. Use a connection string whose host '
        + 'presents a publicly trusted certificate (Supabase does). Do not disable '
        + 'verification to get past this: the check would then trust whatever answered.',
      );
    }
    process.exit(2);
  }
  query = async (sql, params = []) => (await client.query(sql, params)).rows;
}

/* ------------------------------------------------------------------ */
/* 1. Migration ledger: nothing applied live may be missing a source   */
/* ------------------------------------------------------------------ */
// A version that production has run but the repo cannot reproduce is the
// highest-severity drift: a fresh environment built from this tree would be
// missing that behaviour, and nothing would say so.
const localFiles = readdirSync('supabase/migrations')
  .filter((name) => /^\d{14}_.+\.sql$/.test(name));
const localVersions = new Set(localFiles.map((name) => name.split('_', 1)[0]));

// Versioned exceptions, each with a written reason in the audit. These are known
// applied-but-sourceless migrations that are being backfilled; the list may only
// shrink. Anything applied and NOT listed here is new drift.
const KNOWN_SOURCELESS = new Set(JSON.parse(
  readFileSync('scripts/fixtures/production-sourceless-migrations.json', 'utf8'),
).versions ?? []);

const applied = await query(
  'select version, name from supabase_migrations.schema_migrations order by version',
);
const sourceless = applied
  .filter((row) => !localVersions.has(row.version))
  .map((row) => `${row.version}_${row.name}`);

const unexpected = sourceless.filter((file) => !KNOWN_SOURCELESS.has(file.split('_', 1)[0]));
if (unexpected.length) {
  drift(
    `${unexpected.length} migration(s) applied to production have no source in supabase/migrations/`,
    unexpected,
  );
} else {
  ok(`all ${applied.length - sourceless.length} applied migrations present locally `
    + `(${sourceless.length} known-sourceless, all allowlisted)`);
}

// The allowlist must not rot: a version that now has a local file should be
// removed from it, otherwise it silently excuses future drift.
const staleAllowlist = [...KNOWN_SOURCELESS].filter((version) => localVersions.has(version));
if (staleAllowlist.length) {
  drift('allowlist entries now have local sources and must be removed', staleAllowlist);
} else {
  ok('the known-sourceless allowlist contains no stale entries');
}

/* ------------------------------------------------------------------ */
/* 2. In-app notification inbox: the access model this repo documents  */
/* ------------------------------------------------------------------ */
// This table was restructured in production while the repo had no source file
// for it, and its policies silently halved in the process. The source now exists
// (20261214030000), so assert the live access model still matches what it claims.
const inboxCols = (await query(`
  select column_name from information_schema.columns
   where table_schema='public' and table_name='in_app_notifications'
   order by ordinal_position`)).map((row) => row.column_name);
const EXPECTED_INBOX_COLS = ['id', 'owner_id', 'title', 'message', 'created_at',
  'type', 'link', 'booking_id', 'dedupe_key', 'read_at'];
const missingCols = EXPECTED_INBOX_COLS.filter((c) => !inboxCols.includes(c));
if (missingCols.length) {
  drift('in_app_notifications is missing columns the migration documents', missingCols);
} else {
  ok('in_app_notifications carries the post-restructure column set');
}

for (const gone of ['user_email', 'is_read']) {
  if (inboxCols.includes(gone)) {
    drift(`in_app_notifications still has ${gone}; production was expected to have removed it`);
  }
}
if (!missingCols.length) ok('the removed user_email/is_read columns are indeed absent');

const inboxPolicies = await query(`
  select policyname, cmd, roles::text as roles
    from pg_policies where schemaname='public' and tablename='in_app_notifications'
   order by policyname`);
const byName = new Map(inboxPolicies.map((p) => [p.policyname, p]));

if (inboxPolicies.length !== 2) {
  drift('in_app_notifications must carry exactly two policies (select, update)',
    inboxPolicies.map((p) => `${p.policyname} ${p.cmd} ${p.roles}`));
} else {
  ok('the inbox carries exactly two policies');
}

for (const [name, cmd] of [['notifications_select_owner', 'SELECT'],
  ['notifications_update_owner', 'UPDATE']]) {
  const policy = byName.get(name);
  if (!policy) { drift(`${name} is missing from the inbox`); continue; }
  if (policy.cmd !== cmd) drift(`${name} has command ${policy.cmd}, expected ${cmd}`);
  if (policy.roles !== '{authenticated}') {
    drift(`${name} targets ${policy.roles}, expected {authenticated}`);
  }
}
if (byName.size === 2) ok('both inbox policies target authenticated');

// INSERT and DELETE must not be reachable by a browser role: rows are written by
// a SECURITY DEFINER trigger, and history must not be client-destroyable.
const privilege = async (sql) => (await query(sql))[0];
const inboxGrants = await privilege(`select
    has_table_privilege('authenticated','public.in_app_notifications','SELECT') as sel,
    has_table_privilege('authenticated','public.in_app_notifications','INSERT') as ins,
    has_table_privilege('authenticated','public.in_app_notifications','DELETE') as del,
    has_column_privilege('authenticated','public.in_app_notifications','read_at','UPDATE') as read_at_upd,
    has_table_privilege('anon','public.in_app_notifications','SELECT') as anon_sel`);
if (inboxGrants.sel !== true) drift('authenticated cannot read the inbox');
if (inboxGrants.read_at_upd !== true) drift('authenticated cannot mark a notice read');
if (inboxGrants.ins !== false) drift('authenticated can INSERT inbox rows — a browser can forge a notice');
if (inboxGrants.del !== false) drift('authenticated can DELETE inbox rows — history is client-destroyable');
if (inboxGrants.anon_sel !== false) drift('anon can read the inbox');
if (inboxGrants.sel && inboxGrants.read_at_upd && !inboxGrants.ins
  && !inboxGrants.del && !inboxGrants.anon_sel) {
  ok('inbox grants are select + update(read_at), with no anon, insert or delete access');
}

/* ------------------------------------------------------------------ */
/* 3. Notification preference store the push gate actually reads       */
/* ------------------------------------------------------------------ */
// The gate that silences owner push alerts reads notification_preferences. If
// that table vanished, the switch would silently stop working.
const gate = await query(`
  select position('notification_preferences' in pg_get_functiondef(p.oid)) > 0 as reads_prefs
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='nexora_push_private' and p.proname='owner_alerts_enabled'`);
if (!gate.length) {
  drift('nexora_push_private.owner_alerts_enabled() is missing — the notification switch is inert');
} else if (!gate[0].reads_prefs) {
  drift('owner_alerts_enabled() no longer reads notification_preferences');
} else {
  ok('the push gate is present and reads notification_preferences');
}

const prefsExist = (await query(
  `select to_regclass('public.notification_preferences') is not null as present`))[0].present;
if (!prefsExist) {
  drift('public.notification_preferences is missing — the switch has nowhere to write');
} else {
  const prefsGrants = await privilege(`select
      has_table_privilege('authenticated','public.notification_preferences','SELECT') as sel,
      has_column_privilege('authenticated','public.notification_preferences','booking_enabled','UPDATE') as flag_upd,
      has_column_privilege('authenticated','public.notification_preferences','updated_at','UPDATE') as ts_upd`);
  if (!prefsGrants.sel || !prefsGrants.flag_upd) {
    drift('authenticated cannot read or update its own preference row',
      JSON.stringify(prefsGrants));
  } else if (prefsGrants.ts_upd) {
    drift('authenticated can write updated_at; the trigger owns that column');
  } else {
    ok('notification_preferences is writable by its owner, and only the flags');
  }
}

/* ------------------------------------------------------------------ */
/* 4. Everything src/ calls must exist in production                  */
/* ------------------------------------------------------------------ */
// This section used to read a hand-maintained `known_absent_rpcs` list and print
// it as INFO. That was a blind spot of its own: it re-confirmed a list somebody
// typed, so a *newly added* call to a function production lacks passed silently.
// The requirement is now DERIVED from the source tree on every run, which is the
// only version that cannot go stale.
//
// Requirement is what the browser asks for: `.rpc('x')` and `.from('t')` in src/.
// `known_absent_rpcs` survives only as an explicit, shrinking allowlist: an
// absence listed there is reported as tracked debt, anything else is hard drift.

const sourceFiles = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (!/^(node_modules|dist|\.git)$/.test(entry.name)) walk(path);
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
      sourceFiles.push(path);
    }
  }
};
walk('src');

const srcRpcCalls = new Map(); // rpc name -> first file that calls it
const srcTableReads = new Map(); // table name -> first file that reads/writes it
for (const file of sourceFiles) {
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(/\.rpc\(\s*['"`]([A-Za-z0-9_]+)['"`]/g)) {
    if (!srcRpcCalls.has(match[1])) srcRpcCalls.set(match[1], file);
  }
  for (const match of text.matchAll(/\.from\(\s*['"`]([a-z_][a-z0-9_]*)['"`]/g)) {
    if (!srcTableReads.has(match[1])) srcTableReads.set(match[1], file);
  }
}

const fixture = JSON.parse(
  readFileSync('scripts/fixtures/production-sourceless-migrations.json', 'utf8'),
);
const TRACKED_ABSENT_RPCS = new Set(fixture.known_absent_rpcs ?? []);
const TRACKED_ABSENT_TABLES = new Set(fixture.known_absent_tables ?? []);

// --- 4a. RPCs ------------------------------------------------------------
const liveFunctions = new Set((await query(
  `select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public'`)).map((row) => row.proname));

const missingRpc = [...srcRpcCalls.keys()].filter((name) => !liveFunctions.has(name)).sort();
const untrackedRpc = missingRpc.filter((name) => !TRACKED_ABSENT_RPCS.has(name));
const trackedRpc = missingRpc.filter((name) => TRACKED_ABSENT_RPCS.has(name));

if (untrackedRpc.length) {
  drift(
    `${untrackedRpc.length} RPC(s) called from src/ do not exist in production and are not tracked`,
    untrackedRpc.map((name) => `${name}  <- ${srcRpcCalls.get(name)}`),
  );
} else {
  ok(`all ${srcRpcCalls.size} RPCs called from src/ resolve in production `
    + `(${trackedRpc.length} tracked as known debt)`);
}

if (trackedRpc.length) {
  console.log(`TRACKED: ${trackedRpc.length} RPC(s) still absent, recorded in `
    + 'known_absent_rpcs (may only shrink):');
  for (const name of trackedRpc) {
    console.log(`         - ${name}  <- ${srcRpcCalls.get(name)}`);
  }
}

// The allowlist must not rot. An entry that now exists means the debt was paid
// and the line has to go, or it will silently excuse a future regression.
const staleRpcAllowlist = [...TRACKED_ABSENT_RPCS].filter((name) => liveFunctions.has(name));
if (staleRpcAllowlist.length) {
  drift('known_absent_rpcs lists functions that now exist; remove them',
    staleRpcAllowlist);
} else {
  ok('known_absent_rpcs contains no stale entries');
}

// An allowlisted name nothing calls any more is dead weight in a different way.
const unusedRpcAllowlist = [...TRACKED_ABSENT_RPCS].filter((name) => !srcRpcCalls.has(name));
if (unusedRpcAllowlist.length) {
  drift('known_absent_rpcs lists RPCs that src/ no longer calls; remove them',
    unusedRpcAllowlist);
} else {
  ok('every known_absent_rpcs entry is still called from src/');
}

// --- 4b. Relations -------------------------------------------------------
// A relation may be a table, a view or a materialised view. `public_salon_websites`
// is a VIEW and is perfectly usable; checking only BASE TABLE once produced a
// false "missing table" report, so the type is resolved rather than assumed.
const liveRelations = new Map((await query(
  `select c.relname, c.relkind::text as kind
     from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public'`)).map((row) => [row.relname, row.kind]));

const missingTable = [...srcTableReads.keys()]
  .filter((name) => !liveRelations.has(name))
  .sort();
const untrackedTable = missingTable.filter((name) => !TRACKED_ABSENT_TABLES.has(name));
const trackedTable = missingTable.filter((name) => TRACKED_ABSENT_TABLES.has(name));

if (untrackedTable.length) {
  drift(
    `${untrackedTable.length} relation(s) read from src/ do not exist in production and are not tracked`,
    untrackedTable.map((name) => `${name}  <- ${srcTableReads.get(name)}`),
  );
} else {
  ok(`all ${srcTableReads.size} relations read from src/ exist in production `
    + `(${trackedTable.length} tracked as known debt)`);
}

if (trackedTable.length) {
  console.log(`TRACKED: ${trackedTable.length} relation(s) still absent, recorded in `
    + 'known_absent_tables (may only shrink):');
  for (const name of trackedTable) {
    console.log(`         - ${name}  <- ${srcTableReads.get(name)}`);
  }
}

const staleTableAllowlist = [...TRACKED_ABSENT_TABLES]
  .filter((name) => liveRelations.has(name));
if (staleTableAllowlist.length) {
  drift('known_absent_tables lists relations that now exist; remove them',
    staleTableAllowlist.map((name) => `${name} is now ${liveRelations.get(name)}`));
} else {
  ok('known_absent_tables contains no stale entries');
}

// --- 4c. The view that is not a table -----------------------------------
// Recorded explicitly because it was misreported once, and a future reader
// should be able to confirm the intent rather than rediscover it.
if (liveRelations.get('public_salon_websites') === 'v') {
  ok('public_salon_websites resolves as a view, as the storefront expects');
} else if (liveRelations.has('public_salon_websites')) {
  drift('public_salon_websites is expected to be a view',
    `found kind ${liveRelations.get('public_salon_websites')}`);
} else {
  drift('public_salon_websites is missing; public storefronts cannot load');
}

// --- 4d. Migration files must not sit ahead of the deployed ledger -------
// A local migration with no applied counterpart is not drift in production, but
// it does mean this branch ships DDL that is not live. Report it so "merged" is
// never mistaken for "deployed".
const appliedVersions = new Set(
  (await query('select version from supabase_migrations.schema_migrations')).map((r) => r.version),
);
const unappliedLocal = localFiles
  .map((name) => name.split('_', 1)[0])
  .filter((version) => !appliedVersions.has(version));
if (unappliedLocal.length) {
  console.log(`NOTE: ${unappliedLocal.length} local migration(s) are not applied to production: `
    + `${unappliedLocal.join(', ')}. Expected for pending work; this check is informational.`);
} else {
  ok('every local migration is applied to production');
}

if (client) await client.end();

console.log(`\n${checks - failures}/${checks} parity checks passed.`);
if (failures) {
  console.error(`\n${failures} drift finding(s). See the audit for the repair plan.`);
  process.exit(1);
}
console.log('Production matches what this repository describes.');
