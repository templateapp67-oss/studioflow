import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { readServerEnvironment } from '../server/nexoraEnv';
import { assertRequiredEnvironment } from '../server/requiredEnv';
import { readTextLimited } from '../supabase/functions/_shared/bodyLimit';
import { requestInkReferenceUpload } from '../src/templates/iron-ink/referenceUpload';

const migration = (name: string) => readFileSync(`supabase/migrations/${name}.sql`, 'utf8');
const SITE = '11111111-1111-4111-8111-111111111111';

test('enquiry replay guard preserves RPC checks and blocks direct inserts', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema studioflow_ink_private; create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create table public.studioflow_websites(owner_id uuid primary key, content jsonb, published_at timestamptz);
      create table public.ink_enquiries(id uuid primary key default gen_random_uuid(), site_id uuid,
        name text, phone text, email text, message text, created_at timestamptz default now());
      insert into public.studioflow_websites values
        ('${SITE}','{"profile":{"businessType":"tattoo_studio"}}',now()-interval '1 day'),
        ('22222222-2222-4222-8222-222222222222','{"profile":{"businessType":"tattoo_studio"}}',now()-interval '1 day'),
        ('33333333-3333-4333-8333-333333333333','{"profile":{"businessType":"tattoo_studio"}}',null);`);
    await db.exec(migration('20261201150000_iron_ink_enquiry_rate_limit'));
    // Exercise the exact already-deployed RPC, recovered from the migration history.
    const hardening = migration('20270102091843_production_security_definer_functions_and_public_rpc_hardening');
    const actualRpc = hardening.match(/create or replace function public\.submit_ink_enquiry\([\s\S]*?\$function\$;/)?.[0];
    assert.ok(actualRpc, 'restored production RPC is present');
    await db.exec(actualRpc);
    await db.exec("revoke all on function public.submit_ink_enquiry(uuid,text,text,text,text) from public; grant execute on function public.submit_ink_enquiry(uuid,text,text,text,text) to anon,authenticated;");
    const definition = () => db.query("select pg_get_functiondef('public.submit_ink_enquiry(uuid,text,text,text,text)'::regprocedure) as definition");
    const original = await definition();
    const sql = migration('20270102120000_studioflow_ink_enquiry_replay_guard');
    await db.exec(sql);
    await db.exec(sql); // Idempotent replay.
    assert.deepEqual(await definition(), original);
    const send = (phone: string, message: string, name = 'Asha', site = SITE) =>
      db.query('select public.submit_ink_enquiry($1,$2,$3,$4,$5)', [site, name, phone, '', message]);
    await assert.rejects(send('9876543210', 'Hello there', 'A'), /Enter a valid name/);
    await assert.rejects(send('9876543210', 'Hello there', 'Asha', '33333333-3333-4333-8333-333333333333'), /Published tattoo studio was not found/);
    await send('98765 43210', 'Hello there');
    await assert.rejects(send('9876543210', '  Hello there  '), /Enquiry already received/);
    await assert.rejects(db.query("insert into public.ink_enquiries(site_id,name,phone,email,message) values($1,'Asha','9876543210','','Hello there')", [SITE]), /Enquiry already received/);
    await send('9876543210', 'Another question');
    await send('9876543210', 'Hello there', 'Asha', '22222222-2222-4222-8222-222222222222');
    await db.query("update public.ink_enquiries set created_at=now()-interval '6 minutes' where site_id=$1", [SITE]);
    await send('9876543210', 'Hello there');
    const acl = await db.query("select has_function_privilege('anon','studioflow_ink_private.enforce_enquiry_replay_guard()','EXECUTE') as allowed");
    assert.equal(acl.rows[0].allowed, false);
    await db.query("select set_config('request.headers',$1,false)", [JSON.stringify({ 'cf-connecting-ip': '198.51.100.42' })]);
    for (let i = 0; i < 5; i++) await send('9876543210', 'Rate test ' + i);
    await assert.rejects(send('9876543210', 'Rate test overflow'), /Too many enquiries from this connection/);
  } finally {
    await db.close();
  }
});

test('startup requires an explicit project', () => {
  assert.throws(() => assertRequiredEnvironment({}), /SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY/);
  assertRequiredEnvironment({ SUPABASE_URL: 'https://x.invalid', SUPABASE_PUBLISHABLE_KEY: 'k' });
});

test('request bodies stop at the limit', async () => {
  const request = (body: string) => new Request('https://x.invalid', { method: 'POST', body });
  assert.equal(await readTextLimited(request('héllo'), 16), 'héllo');
  assert.equal(await readTextLimited(request('x'.repeat(17)), 16), null);
});

test('the server accepts the VITE_ URL alias that startup accepts', () => {
  const url = 'https://zilwgiuiygqqardzutxi.supabase.co';
  assert.equal(readServerEnvironment({ VITE_SUPABASE_URL: url }, false).supabaseUrl, url);
});


test('signed upload does not fall back on rate limits, upstream errors or denied site', async () => {
  const send = (response: Response) => requestInkReferenceUpload(SITE, 'image/png', async () => response);
  await assert.rejects(send(Response.json({ error: 'limited' }, { status: 429 })), /Too many/);
  await assert.rejects(send(Response.json({ error: 'Request could not be completed.' }, { status: 404 })), /Could not upload/);
  await assert.rejects(send(Response.json({ error: 'unavailable' }, { status: 503 })), /Could not upload/);
  await assert.rejects(send(Response.json({ path: '../another-site/image.png', token: 'test' })), /Could not verify/);
  await assert.rejects(requestInkReferenceUpload(SITE, 'image/png', async () => { throw new Error('network down'); }), /temporarily unavailable/);
  assert.equal(await send(Response.json({ error: 'Unknown API endpoint' }, { status: 404 })), null);
  const path = SITE + '/22222222-2222-4222-8222-222222222222.png';
  assert.deepEqual(await send(Response.json({ path, token: 'test-token' })), { path, token: 'test-token' });
});
