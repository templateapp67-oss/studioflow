// Production schema parity — does the repository describe the database that is
// actually running?
//
// Most other verifiers are offline: they replay supabase/migrations/ against
// PGlite or compare the repo to a checked-in ledger snapshot. Offline passes do
// not prove production has the same RPCs, relations, policies or grants. This
// check reads the live catalog and compares it to source-derived requirements.
//
// Run with a Supabase direct URI (IPv6) or shared session-pooler URI (IPv4):
// SUPABASE_DB_URL='postgres://...' node scripts/verify-production-schema-parity.mjs
//
// Exit codes: 0 parity holds, 1 drift found, 2 cannot verify.
//
// Exit 2 is deliberate and important: without usable connection credentials this check FAILS
// instead of passing. A silent skip would recreate the exact blind spot it
// exists to close.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import pg from 'pg';
import { createHash } from 'node:crypto';
import { validateSupabaseDatabaseTarget } from './lib/supabaseDatabaseTarget.mjs';
import { supabaseDatabaseTlsOptions } from './lib/supabaseDatabaseTls.mjs';
import { discoverSupabaseSessionPoolerUri } from './lib/supabaseProductionConnection.mjs';

let url = (process.env.SUPABASE_DB_URL || '').trim();
const expectedProjectRef = (process.env.SUPABASE_EXPECTED_PROJECT_REF || 'zilwgiuiygqqardzutxi').trim();

let failures = 0;
let checks = 0;
const ok = (label) => { checks += 1; console.log('PASS: ' + label); };
const drift = (label, detail) => {
  checks += 1;
  failures += 1;
  console.error('DRIFT: ' + label);
  for (const line of [].concat(detail).slice(0, 40)) console.error('       ' + line);
};

// The self-test injects deterministic catalog-query responses so the audit can
// be exercised without opening a socket. Production never sets this hook.
const injected = globalThis.__PARITY_QUERY__;
let query;
let client = null;
if (typeof injected === 'function') {
  query = injected;
} else {
  // Only the protected production workflow opts into official host discovery.
  // Local/manual and staging URI inputs retain the existing strict validation.
  if (process.argv.includes('--discover-pooler')) {
    try {
      url = await discoverSupabaseSessionPoolerUri({
        projectRef: expectedProjectRef,
        accessToken: process.env.SUPABASE_ACCESS_TOKEN,
        password: process.env.SUPABASE_DB_PASSWORD,
      });
    } catch (error) {
      console.error('FAIL: could not discover the reviewed Supabase primary session pooler: ' + error.message);
      process.exit(2);
    }
  }
  if (!url) {
    console.error(
      'FAIL: SUPABASE_DB_URL is not set.\n'
      + 'This check compares the repository against a live Supabase project; it cannot run offline.\n'
      + 'Set the protected Supabase direct or shared session-pooler URI for the expected project.',
    );
    process.exit(2);
  }

  // Validate endpoint and login against the reviewed project before opening a
  // socket. A malformed or wrong-project URL is an unverified target, not drift.
  const target = validateSupabaseDatabaseTarget(url, expectedProjectRef);
  if (!target.ok) {
    console.error(
      'FAIL: SUPABASE_DB_URL must be the direct Postgres URI or approved session-pooler URI '
      + 'for the reviewed project: ' + target.reason,
    );
    process.exit(2);
  }
  console.log('Validated Supabase database target mode: ' + target.mode);

  // Supabase's private root is not in Node's system trust store. Use the
  // official pinned provider CA while preserving certificate and hostname checks.
  const ssl = supabaseDatabaseTlsOptions();
  client = new pg.Client({
    connectionString: url,
    ssl: { ...ssl, rejectUnauthorized: true },
    connectionTimeoutMillis: 15_000,
    statement_timeout: 30_000,
    // Enforce read-only transactions in Postgres itself, not only by convention
    // in this verifier's current SQL text.
    options: '-c default_transaction_read_only=on',
  });
  try {
    await client.connect();
  } catch (error) {
    console.error('FAIL: cannot connect to the reviewed database endpoint: ' + String(error && error.code || 'connection error'));
    if (/certificate|self.signed|SSL|TLS/i.test(String(error?.message || ''))) {
      console.error(
        'The server certificate did not validate against the official Supabase CA. '
        + 'Check the reviewed endpoint and whether Supabase rotated its CA. Do not '
        + 'disable certificate or hostname verification.',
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

// The revoked-session migration adds a restrictive policy in addition to the
// two original owner policies. Determine the expected policy set from actual
// applied migration history, not the pending ledger or a blanket extra-policy allowance.
const guardVersion = '20261227181932';
const guardApplied = applied.some((row) => row.version === guardVersion);
const inboxPolicies = await query(`
  select policyname, cmd, roles::text as roles, permissive, qual, with_check
    from pg_policies where schemaname='public' and tablename='in_app_notifications'
   order by policyname`);
const byName = new Map(inboxPolicies.map((p) => [p.policyname, p]));
const expectedPolicies = [
  ['notifications_select_owner', 'SELECT', 'PERMISSIVE'],
  ['notifications_update_owner', 'UPDATE', 'PERMISSIVE'],
];
if (guardApplied) expectedPolicies.push(['studioflow_notification_active_session', 'ALL', 'RESTRICTIVE']);

const policySetDescription = guardApplied
  ? 'exactly three policies (select, update, active-session guard)'
  : 'exactly two policies (select, update)';
if (inboxPolicies.length !== expectedPolicies.length ||
    expectedPolicies.some(([name]) => !byName.has(name))) {
  drift('in_app_notifications must carry ' + policySetDescription,
    inboxPolicies.map((p) => `${p.policyname} ${p.cmd} ${p.roles} ${p.permissive}`));
} else {
  ok('the inbox carries ' + policySetDescription);
}

let policyContractValid = true;
for (const [name, cmd, permissive] of expectedPolicies) {
  const policy = byName.get(name);
  if (!policy) { drift(`${name} is missing from the inbox`); policyContractValid = false; continue; }
  if (policy.cmd !== cmd || policy.roles !== '{authenticated}' || policy.permissive !== permissive) {
    drift(`${name} must be ${permissive} ${cmd} for {authenticated}`,
      `actual: ${policy.permissive} ${policy.cmd} ${policy.roles}`);
    policyContractValid = false;
  }
}
if (guardApplied && byName.has('studioflow_notification_active_session')) {
  const guard = byName.get('studioflow_notification_active_session');
  // pg_get_expr renders the reviewed scalar SELECT with a default alias.
  // Normalize whitespace only; reject widened expressions, missing predicates,
  // and any different function (including an OR/AND modification).
  const normalize = (value) => String(value ?? '').replace(/\s+/g, '').toLowerCase();
  const expected = '(selectstudioflow_private.auth_session_is_active()asauth_session_is_active)';
  if (normalize(guard.qual) !== expected || normalize(guard.with_check) !== expected) {
    drift('studioflow_notification_active_session must enforce the reviewed session predicate in USING and WITH CHECK',
      [guard.qual, guard.with_check]);
    policyContractValid = false;
  }
}
if (policyContractValid) ok('all expected inbox policies retain their commands, roles and access mode');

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
/* 4. Every app/Edge RPC and relation reference must resolve live      */
/* ------------------------------------------------------------------ */
// Derive the required catalog surface from browser, server, API and primary
// Supabase Edge Function code. Veda is a separately deployed app and is
// intentionally outside this StudioFlow project inventory. The client calls
// use Supabase's default public schema; there are no schema-qualified `.rpc()`
// clients in these roots.
//
// `known_absent_rpcs` / `known_absent_tables` are shrinking evidence lists, not
// release approvals. New untracked absences are hard drift; existing tracked
// absences remain visibly reported until the owning migration lands or its call
// path is removed/gated.
const SOURCE_ROOTS = ['src', 'server', 'api', 'supabase/functions'];
const sourceFiles = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (/^(node_modules|dist|\.git|veda)$/.test(entry.name)) continue;
      walk(path);
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
      sourceFiles.push(path);
    }
  }
};
for (const root of SOURCE_ROOTS) {
  if (existsSync(root)) walk(root);
}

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
const TRACKED_ABSENT_BACKEND_TABLES = new Set(fixture.known_absent_backend_tables ?? []);

// --- 4a. RPCs ------------------------------------------------------------
const liveFunctions = new Set((await query(
  `select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public'`)).map((row) => row.proname));


const liveRelations = new Map((await query(
  `select c.relname, c.relkind::text as kind
     from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public'`)).map((row) => [row.relname, row.kind]));

// A recorded historical absence is resolved only by a reviewed migration that
// is actually applied and passes exact catalog checks. This is not an exemption
// from zero debt: before application the absence remains tracked; after
// application any missing signature, relation, RLS or ACL is hard drift.
const pendingLedger = JSON.parse(readFileSync('docs/integrations/release-pending-migrations.json','utf8'));
const observedLedger = JSON.parse(readFileSync('docs/integrations/observed-production-migration-applications.json','utf8'));
const resolvedRpcs = new Set();
const resolvedTables = new Set();
const mappedNames = new Set();
for (const repair of fixture.dependency_repairs ?? []) {
  const record = (pendingLedger.migrations ?? []).find(entry=>entry.version===repair.version);
  const observed = (observedLedger.migrations ?? []).find(entry=>entry.version===repair.version);
  const evidence = record ?? observed;
  const localFile = localFiles.find(file=>file.startsWith(repair.version+'_'));
  const definitions = Object.entries(repair.rpcs ?? {});
  const tables = Object.entries(repair.tables ?? {});
  const expectedNames = [...definitions.map(([signature])=>signature.split('(')[0]), ...tables.map(([name])=>name)];
  const source = localFile ? readFileSync('supabase/migrations/'+localFile,'utf8').replace(/\r\n?/g,'\n') : '';
  const sha = createHash('sha256').update(source).digest('hex');
  const blob = createHash('sha1').update('blob '+Buffer.byteLength(source)+'\0').update(source).digest('hex');
  const mappedOk = expectedNames.length && expectedNames.every(name=>!mappedNames.has(name) &&
    (TRACKED_ABSENT_RPCS.has(name) || TRACKED_ABSENT_TABLES.has(name) || TRACKED_ABSENT_BACKEND_TABLES.has(name)) &&
    source.toLowerCase().includes('public.'+name));
  for (const name of expectedNames) mappedNames.add(name);
  if (!evidence || !localFile || evidence.file!==localFile || evidence.git_blob_sha!==blob ||
      (record && record.sha256!==sha) || !mappedOk) {
    drift('Invalid dependency repair source/ledger mapping', repair.version);
    continue;
  }
  const row=applied.find(entry=>entry.version===repair.version);
  if (!row) continue; // missing stays tracked, never released by a proposed migration
  if (row.name!==localFile.slice(15,-4) || (record && (record.status!=='approved_pending_apply' || record.owner_review!=='approved' || !/^\d{4}-\d{2}-\d{2}$/.test(record.approved_at ?? ''))) ||
      (observed && (observedLedger.project_ref!==expectedProjectRef || observedLedger.status!=='observed_applied_in_production'))) {
    drift('Dependency repair lacks exact applied migration and owner-review evidence', repair.version);
    continue;
  }
  for (const [signature, anonExpected] of definitions) {
    const name=signature.split('(')[0];
    const [proof] = await query(`select p.oid is not null as present,
      has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
      has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
      exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl where acl.grantee=0 and acl.privilege_type='EXECUTE') as public_execute
      from pg_proc p where p.oid=to_regprocedure($1)`, ['public.'+signature]);
    if (!proof?.present || proof.anon_execute!==anonExpected || proof.authenticated_execute!==true || proof.public_execute!==false) {
      drift('Applied dependency repair RPC signature or ACL differs from reviewed contract', signature);
    } else {
      resolvedRpcs.add(name);
      console.log('RESOLVED: '+signature+' verified applied and role-scoped');
    }
  }
  for (const [name, authenticatedExpected] of tables) {
    const [proof] = await query(`select c.relkind::text as kind,c.relrowsecurity as rls,
      array(select has_table_privilege('anon',c.oid,permission) from unnest(array['SELECT','INSERT','UPDATE','DELETE']) permission) as anon_acl,
      array(select has_table_privilege('authenticated',c.oid,permission) from unnest(array['SELECT','INSERT','UPDATE','DELETE']) permission) as authenticated_acl
      from pg_class c where c.oid=to_regclass($1)`, ['public.'+name]);
    if (proof?.kind!=='r' || proof.rls!==true || JSON.stringify(proof.anon_acl)!==JSON.stringify([false,false,false,false]) || JSON.stringify(proof.authenticated_acl)!==JSON.stringify(authenticatedExpected)) {
      drift('Applied dependency repair relation or RLS/ACL differs from reviewed contract', name);
    } else {
      resolvedTables.add(name);
      console.log('RESOLVED: public.'+name+' verified applied and role-scoped');
    }
  }
}

const missingRpc = [...srcRpcCalls.keys()].filter((name) => !liveFunctions.has(name)).sort();
const untrackedRpc = missingRpc.filter((name) => !TRACKED_ABSENT_RPCS.has(name));
const trackedRpc = missingRpc.filter((name) => TRACKED_ABSENT_RPCS.has(name));

if (untrackedRpc.length) {
  drift(
    `${untrackedRpc.length} RPC(s) called from app/Edge source do not exist in production and are not tracked`,
    untrackedRpc.map((name) => `${name}  <- ${srcRpcCalls.get(name)}`),
  );
} else {
  ok(`all ${srcRpcCalls.size} RPCs called from app/Edge source resolve in production `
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
const staleRpcAllowlist = [...TRACKED_ABSENT_RPCS].filter((name) => liveFunctions.has(name) && !resolvedRpcs.has(name));
if (staleRpcAllowlist.length) {
  drift('known_absent_rpcs lists functions that now exist; remove them',
    staleRpcAllowlist);
} else {
  ok('known_absent_rpcs contains no stale entries');
}

// An allowlisted name nothing calls any more is dead weight in a different way.
const unusedRpcAllowlist = [...TRACKED_ABSENT_RPCS].filter((name) => !srcRpcCalls.has(name));
if (unusedRpcAllowlist.length) {
  drift('known_absent_rpcs lists RPCs that scanned app/Edge source no longer calls; remove them',
    unusedRpcAllowlist);
} else {
  ok('every known_absent_rpcs entry is still called from app/Edge source');
}

// --- 4b. Relations -------------------------------------------------------
// A relation may be a table, a view or a materialised view. `public_salon_websites`
// is a VIEW and is perfectly usable; checking only BASE TABLE once produced a
// false "missing table" report, so the type is resolved rather than assumed.


const missingTable = [...srcTableReads.keys()]
  .filter((name) => !liveRelations.has(name))
  .sort();
const untrackedTable = missingTable.filter((name) => !TRACKED_ABSENT_TABLES.has(name));
const trackedTable = missingTable.filter((name) => TRACKED_ABSENT_TABLES.has(name));

if (untrackedTable.length) {
  drift(
    `${untrackedTable.length} relation(s) read from app/Edge source do not exist in production and are not tracked`,
    untrackedTable.map((name) => `${name}  <- ${srcTableReads.get(name)}`),
  );
} else {
  ok(`all ${srcTableReads.size} relations read from app/Edge source exist in production `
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
  .filter((name) => liveRelations.has(name) && !resolvedTables.has(name));
if (staleTableAllowlist.length) {
  drift('known_absent_tables lists relations that now exist; remove them',
    staleTableAllowlist.map((name) => `${name} is now ${liveRelations.get(name)}`));
} else {
  ok('known_absent_tables contains no stale entries');
}

// The clinic service-change audit is a backend SQL dependency rather than a
// direct .from() call in application code. Track its explicit source separately
// so it is neither omitted from the live catalog report nor mistaken for an
// app relation that can be dropped silently.
const BACKEND_ONLY_TABLE_SOURCES = new Map([
  ['studioflow_clinic_service_audit', 'backend/dermacure-editorial-privacy.sql'],
]);
const absentBackendTables = [];
for (const [name, sourceFile] of BACKEND_ONLY_TABLE_SOURCES) {
  const source = existsSync(sourceFile) ? readFileSync(sourceFile, 'utf8') : '';
  if (!source.includes(`public.${name}`)) {
    drift(`${name} is no longer referenced by its recorded backend SQL source`, sourceFile);
    continue;
  }
  if (liveRelations.has(name)) {
    if (TRACKED_ABSENT_BACKEND_TABLES.has(name) && !resolvedTables.has(name)) {
      drift(`known_absent_backend_tables lists a relation that now exists; remove it`,
        `${name} is now ${liveRelations.get(name)}`);
    }
  } else if (TRACKED_ABSENT_BACKEND_TABLES.has(name)) {
    absentBackendTables.push(name);
    console.log(`TRACKED BACKEND: public.${name} is absent (source: ${sourceFile}); this clinic feature is not release-ready.`);
  } else {
    drift(`backend SQL references missing public.${name} but the absence is not tracked`, sourceFile);
  }
}
for (const name of TRACKED_ABSENT_BACKEND_TABLES) {
  if (!BACKEND_ONLY_TABLE_SOURCES.has(name)) {
    drift('known_absent_backend_tables contains an entry without an audited source', name);
  }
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

if (process.env.REQUIRE_ZERO_TRACKED_SCHEMA_DEBT === '1') {
  const outstandingTrackedDebt = [
    ...trackedRpc.map((name) => `RPC ${name}`),
    ...trackedTable.map((name) => `relation public.${name}`),
    ...absentBackendTables.map((name) => `backend relation public.${name}`),
  ];
  if (outstandingTrackedDebt.length) {
    drift('release parity requires zero known-absent production dependencies', outstandingTrackedDebt);
  } else {
    ok('strict release parity found zero tracked missing dependencies');
  }
}

if (client) await client.end();

console.log(`\n${checks - failures}/${checks} parity checks passed.`);
if (failures) {
  console.error(`\n${failures} drift finding(s). See the audit for the repair plan.`);
  process.exit(1);
}
if (trackedRpc.length || trackedTable.length || absentBackendTables.length) {
  console.log('Catalog matches the recorded baseline, but known absent dependencies remain; strict release parity is still blocked.');
} else {
  console.log('Production schema matches the source-derived requirements.');
}
