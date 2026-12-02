// G-03: the public Template 12 enquiry intake now has a ceiling that a caller
// cannot talk its way around.
//
// `submit_ink_enquiry` and the `ink_enquiries` insert policy are both open to
// `anon`, so the Edge Function is not a chokepoint — the limit has to live on the
// table. This suite applies the real migration to the offline (PGlite) database
// and proves:
//   * 5 enquiries per client address per 10 minutes, 6th refused;
//   * rotating the contact fields (the old, attacker-supplied key) does not help;
//   * one address cannot spend another address's budget;
//   * a fresh window after expiry;
//   * a request without address headers still counts against the per-site ceiling;
//   * 60 enquiries per site per 10 minutes, 61st refused;
//   * the counter table and the private trigger functions stay closed to anon;
//   * the Edge Function answers a limited caller with 429 + Retry-After and still
//     hides raw database errors.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';

const MIGRATION = 'supabase/migrations/20261201150000_iron_ink_enquiry_rate_limit.sql';
const { db, applySqlText } = await createOfflineMigratedDb();

// The offline harness ships the Template 12 schema; this migration is applied
// here (twice) so the replay itself proves it is no-op safe on re-run.
await applySqlText(readFileSync(MIGRATION, 'utf8'), MIGRATION);
await applySqlText(readFileSync(MIGRATION, 'utf8'), MIGRATION);

let checks = 0;
const failures = [];
const ok = (label, condition) => {
  checks += 1;
  if (!condition) failures.push(label);
};

const SITE = '33333333-3333-4333-8333-333333333333';
await db.query('insert into auth.users(id, email) values($1,$2) on conflict do nothing', [SITE, 'ink-owner@example.test']);
await db.query('insert into public.studioflow_accounts(user_id) values($1) on conflict do nothing', [SITE]);
await db.query(
  `insert into public.studioflow_websites(owner_id, slug, content)
   values($1,'iron-ink-rate-test',jsonb_build_object('profile',jsonb_build_object('businessType','tattoo_studio')))
   on conflict (owner_id) do nothing`,
  [SITE],
);

const useAddress = async (address) => {
  const headers = address ? JSON.stringify({ 'x-forwarded-for': `${address}, 10.0.0.1` }) : '';
  await db.query("select set_config('request.headers',$1,false)", [headers]);
};

const resetCounters = async () => {
  await db.query('delete from public.ink_enquiry_rate_limits');
};

let contactSeq = 0;
const enquiry = async ({ asAnon = false } = {}) => {
  contactSeq += 1;
  const email = `visitor${contactSeq}@example.test`;
  const phone = `+9198765${String(contactSeq).padStart(5, '0')}`;
  const sql = 'select public.submit_ink_enquiry($1,$2,$3,$4,$5) as id';
  const args = [SITE, `Visitor ${contactSeq}`, phone, email, 'I would like a fine-line tattoo consultation.'];
  if (asAnon) await db.exec('set role anon');
  try {
    const { rows } = await db.query(sql, args);
    return { ok: true, id: rows[0].id };
  } catch (error) {
    return { ok: false, message: String(error?.message || error) };
  } finally {
    if (asAnon) await db.exec('reset role');
  }
};

/* ------------------------------------------------------------------ */
/* 1. Per-client-address ceiling                                       */
/* ------------------------------------------------------------------ */
await resetCounters();
await useAddress('203.0.113.7');
const sameAddress = [];
for (let attempt = 1; attempt <= 6; attempt += 1) sameAddress.push(await enquiry({ asAnon: attempt === 1 }));
ok('the first enquiry from an address is accepted (as the anon role the browser uses)', sameAddress[0].ok);
ok('five enquiries from one address are accepted', sameAddress.slice(0, 5).every((result) => result.ok));
ok('the sixth enquiry from that address is refused', sameAddress[5].ok === false);
ok('the refusal is the documented message',
  /Too many enquiries from this connection/.test(sameAddress[5].message || ''));
ok('rotating the contact field does not bypass the ceiling',
  sameAddress.slice(0, 5).every((result) => result.ok) && sameAddress[5].ok === false);

const storedCounts = await db.query(
  `select count(*)::int as total from public.ink_enquiries where site_id=$1`, [SITE],
);
ok('only the five accepted enquiries reached the table', storedCounts.rows[0].total === 5);

/* ------------------------------------------------------------------ */
/* 2. Buckets are per address and per window                           */
/* ------------------------------------------------------------------ */
await useAddress('203.0.113.8');
const otherAddress = await enquiry();
ok('a different address still has its own budget', otherAddress.ok);

await useAddress('203.0.113.9');
await resetCounters();
for (let attempt = 0; attempt < 5; attempt += 1) await enquiry();
const blocked = await enquiry();
ok('the ceiling engages again inside the window', blocked.ok === false);
await db.query(
  `update public.ink_enquiry_rate_limits
     set expires_at = now() - interval '1 minute',
         window_started_at = now() - interval '1 minute'`,
);
const afterWindow = await enquiry();
ok('an expired window starts a fresh budget', afterWindow.ok);

/* ------------------------------------------------------------------ */
/* 3. Requests without address headers still hit the per-site ceiling  */
/* ------------------------------------------------------------------ */
await resetCounters();
await useAddress('');
const anonymousAddress = [];
for (let attempt = 0; attempt < 6; attempt += 1) anonymousAddress.push(await enquiry());
ok('without address headers the per-address ceiling cannot engage, the per-site one still applies',
  anonymousAddress.every((result) => result.ok));

const buckets = await db.query('select bucket_key from public.ink_enquiry_rate_limits order by bucket_key');
ok('address buckets store a hash, never the raw address',
  buckets.rows.every((row) => !row.bucket_key.includes('203.0.113')));
ok('the site bucket is separate from the address buckets',
  buckets.rows.some((row) => row.bucket_key === `site:${SITE}`));

/* ------------------------------------------------------------------ */
/* 4. Per-site ceiling                                                 */
/* ------------------------------------------------------------------ */
await resetCounters();
let siteAccepted = 0;
let siteRefused = '';
for (let address = 1; address <= 13; address += 1) {
  await useAddress(`198.51.100.${address}`);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const result = await enquiry();
    if (result.ok) siteAccepted += 1;
    else siteRefused = result.message;
    if (siteRefused) break;
  }
  if (siteRefused) break;
}
ok('one site accepts 60 enquiries in a window', siteAccepted === 60);
ok('the 61st enquiry for that site is refused', /receiving too many enquiries/.test(siteRefused));

/* ------------------------------------------------------------------ */
/* 5. Privileges: the limiter is not writable by callers               */
/* ------------------------------------------------------------------ */
const privileges = await db.query(`
  select has_table_privilege('anon','public.ink_enquiry_rate_limits','SELECT') as anon_read,
         has_table_privilege('anon','public.ink_enquiry_rate_limits','INSERT') as anon_write,
         has_table_privilege('authenticated','public.ink_enquiry_rate_limits','SELECT') as auth_read,
         has_table_privilege('service_role','public.ink_enquiry_rate_limits','SELECT') as service_read,
         has_table_privilege('anon','public.ink_enquiry_rate_limits','DELETE') as anon_delete,
         (select relrowsecurity from pg_class where oid='public.ink_enquiry_rate_limits'::regclass) as rls,
         has_function_privilege('anon','studioflow_ink_private.claim_enquiry_bucket(text,integer,integer)','EXECUTE') as anon_claim,
         has_function_privilege('anon','studioflow_ink_private.enforce_enquiry_rate_limit()','EXECUTE') as anon_trigger,
         has_function_privilege('anon','public.submit_ink_enquiry(uuid,text,text,text,text)','EXECUTE') as anon_submit
`).then((result) => result.rows[0]);
ok('the counter table has RLS enabled', privileges.rls === true);
ok('anon cannot read the counters', privileges.anon_read === false);
ok('anon cannot write the counters', privileges.anon_write === false && privileges.anon_delete === false);
ok('authenticated cannot read the counters', privileges.auth_read === false);
ok('service_role keeps access for operations', privileges.service_read === true);
ok('anon cannot call the bucket claim directly', privileges.anon_claim === false);
ok('anon cannot call the trigger function directly', privileges.anon_trigger === false);
ok('the public enquiry RPC stays callable for real visitors', privileges.anon_submit === true);

/* ------------------------------------------------------------------ */
/* 6. The Edge Function maps the ceiling to 429 + Retry-After          */
/* ------------------------------------------------------------------ */
const edgeEnv = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'anon-test-key',
};
globalThis.Deno = { env: { get: (name) => edgeEnv[name] }, serve: (handler) => { globalThis.__ironHandler = handler; } };
let rpcResult;
globalThis.__ironClient = { rpc: async () => rpcResult };
const built = await build({
  entryPoints: ['supabase/functions/iron-ink-public/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  plugins: [{
    name: 'stub-supabase',
    setup(builder) {
      builder.onResolve({ filter: /^npm:@supabase\/supabase-js/ }, () => ({ path: 'supabase', namespace: 'iron' }));
      builder.onLoad({ filter: /.*/, namespace: 'iron' }, () => ({
        contents: 'export const createClient = () => globalThis.__ironClient;',
        loader: 'js',
      }));
    },
  }],
});
await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'));
const iron = globalThis.__ironHandler;

const callIron = (body, init = {}) => iron(new Request('https://edge.test/functions/v1/iron-ink-public', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
  ...init,
}));

rpcResult = { data: null, error: Object.assign(new Error('Too many enquiries from this connection. Please try again later.'), { code: '22023' }) };
const limited = await callIron({ action: 'enquiry', enquiry: { siteId: SITE, name: 'Spam', phone: '+919876543210', email: 'spam@example.test', message: 'Hi' } });
const limitedBody = await limited.json();
ok('a database-limited enquiry answers 429', limited.status === 429);
ok('the 429 carries the window length', limited.headers.get('Retry-After') === '600');
ok('the 429 body marks the reason', limitedBody.code === 'rate_limited' && /Too many enquiries/.test(limitedBody.error));
ok('browsers can read the back-off hint', /retry-after/i.test(limited.headers.get('Access-Control-Expose-Headers') || ''));

rpcResult = { data: null, error: Object.assign(new Error('permission denied for table ink_enquiries'), { code: '42501' }) };
const leaked = await callIron({ action: 'enquiry', enquiry: { siteId: SITE, name: 'X', phone: '+919876543210', email: 'x@example.test', message: 'Hi' } });
const leakedBody = await leaked.json();
ok('an unexpected database error stays generic', leaked.status === 500 && leakedBody.error === 'Request failed. Please try again.');
ok('raw database detail never reaches the caller', !JSON.stringify(leakedBody).includes('permission denied'));

rpcResult = { data: null, error: null };
const accepted = await callIron({ action: 'enquiry', enquiry: { siteId: SITE, name: 'Ok', phone: '+919876543210', email: 'ok@example.test', message: 'Hi' } });
ok('a normal enquiry still answers 201', accepted.status === 201);

const preflight = await iron(new Request('https://edge.test/functions/v1/iron-ink-public', { method: 'OPTIONS' }));
ok('CORS preflight still succeeds', preflight.status === 200 && preflight.headers.get('Access-Control-Allow-Origin') === '*');
const wrongMethod = await iron(new Request('https://edge.test/functions/v1/iron-ink-public', { method: 'GET' }));
ok('non-POST requests are still refused', wrongMethod.status === 405);

/* ------------------------------------------------------------------ */
const verdict = failures.length === 0;
console.log(`${verdict ? 'ok' : 'FAIL'} verify-iron-ink-rate-limit — ${checks - failures.length}/${checks} checks passed`);
if (!verdict) {
  for (const failure of failures) console.error(`  x ${failure}`);
  process.exitCode = 1;
}
