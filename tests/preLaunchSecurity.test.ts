import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { readServerEnvironment } from '../server/nexoraEnv';
import { assertRequiredEnvironment } from '../server/requiredEnv';
import { readTextLimited } from '../supabase/functions/_shared/bodyLimit';

const migration = (name: string) => readFileSync(`supabase/migrations/${name}.sql`, 'utf8');
const SITE = '11111111-1111-4111-8111-111111111111';

test('enquiry replay guard preserves RPC checks and blocks direct inserts', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated;
      create schema studioflow_ink_private;
      create table public.ink_enquiries(id uuid primary key default gen_random_uuid(), site_id uuid,
        name text, phone text, email text, message text, created_at timestamptz default now());
      create function public.submit_ink_enquiry(p_site_id uuid, p_name text, p_phone text, p_email text, p_message text)
      returns uuid language plpgsql security definer set search_path='' as $$
      declare new_id uuid;
      begin
        if char_length(btrim(p_name)) < 2 then raise exception 'invalid name'; end if;
        insert into public.ink_enquiries(site_id,name,phone,email,message)
        values(p_site_id,p_name,p_phone,p_email,p_message) returning id into new_id;
        return new_id;
      end $$;`);
    const definition = () => db.query("select pg_get_functiondef('public.submit_ink_enquiry(uuid,text,text,text,text)'::regprocedure) as definition");
    const original = await definition();
    const sql = migration('20270102120000_studioflow_ink_enquiry_replay_guard');
    await db.exec(sql);
    await db.exec(sql); // Idempotent replay.
    assert.deepEqual(await definition(), original);
    const send = (phone: string, message: string, name = 'Asha', site = SITE) =>
      db.query('select public.submit_ink_enquiry($1,$2,$3,$4,$5)', [site, name, phone, '', message]);
    await assert.rejects(send('9876543210', 'Hello there', 'A'), /invalid name/);
    await send('98765 43210', 'Hello there');
    await assert.rejects(send('9876543210', '  Hello there  '), /Enquiry already received/);
    await assert.rejects(db.query("insert into public.ink_enquiries(site_id,name,phone,email,message) values($1,'Asha','9876543210','','Hello there')", [SITE]), /Enquiry already received/);
    await send('9876543210', 'Another question');
    await send('9876543210', 'Hello there', 'Asha', '22222222-2222-4222-8222-222222222222');
    await db.query("update public.ink_enquiries set created_at=now()-interval '6 minutes' where site_id=$1", [SITE]);
    await send('9876543210', 'Hello there');
    const acl = await db.query("select has_function_privilege('anon','studioflow_ink_private.enforce_enquiry_replay_guard()','EXECUTE') as allowed");
    assert.equal(acl.rows[0].allowed, false);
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
