import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { readServerEnvironment } from '../server/nexoraEnv';
import { assertRequiredEnvironment } from '../server/requiredEnv';
import { readTextLimited } from '../supabase/functions/_shared/bodyLimit';

const migration = (name: string) => readFileSync(`supabase/migrations/${name}.sql`, 'utf8');
const SITE = '11111111-1111-4111-8111-111111111111';

test('enquiry replay is rejected, a different message is accepted', async () => {
  const db = new PGlite();
  await db.exec(`create table public.ink_enquiries(id uuid primary key default gen_random_uuid(), site_id uuid,
    name text, phone text, email text, message text, created_at timestamptz default now());`);
  await db.exec(migration('20270102120000_studioflow_ink_enquiry_replay_guard'));
  const send = (phone: string, message: string) =>
    db.query('select public.submit_ink_enquiry($1,$2,$3,$4,$5)', [SITE, 'Asha', phone, '', message]);
  await send('98765 43210', 'Hello there');
  await assert.rejects(send('9876543210', '  Hello there  '), /Enquiry already received/);
  await send('9876543210', 'Another question');
  await db.close();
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
