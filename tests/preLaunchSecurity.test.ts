import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { assertRequiredEnvironment } from '../server/requiredEnv';
import { readTextLimited } from '../supabase/functions/_shared/bodyLimit';

const migration = (name: string) => readFileSync(`supabase/migrations/${name}.sql`, 'utf8');
const SITE = '11111111-1111-4111-8111-111111111111';

test('enquiry replay is rejected, a different message is accepted', async () => {
  const db = new PGlite();
  await db.exec(`create table public.ink_enquiries(id uuid primary key default gen_random_uuid(), site_id uuid,
    name text, phone text, email text, message text, created_at timestamptz default now());`);
  await db.exec(migration('20261229090000_studioflow_ink_enquiry_replay_guard'));
  const send = (phone: string, message: string) =>
    db.query('select public.submit_ink_enquiry($1,$2,$3,$4,$5)', [SITE, 'Asha', phone, '', message]);
  await send('98765 43210', 'Hello there');
  await assert.rejects(send('9876543210', '  Hello there  '), /Enquiry already received/);
  await send('9876543210', 'Another question');
  await db.close();
});

test('booking burst cap patches the insert branch once and exempts the owner', async () => {
  const db = new PGlite();
  await db.exec(`create schema studioflow_ink_private; create schema auth;
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid', true),'')::uuid $$;
    create table public.ink_bookings(site_id uuid, phone text, created_at timestamptz default now());
    create function studioflow_ink_private.validate_booking_write() returns trigger language plpgsql as $$ begin
      if length(new.phone)<10 then raise exception 'Enter a valid phone number'; end if;
      return new; end $$;
    create trigger v before insert on public.ink_bookings for each row execute function studioflow_ink_private.validate_booking_write();`);
  const sql = migration('20261229090100_studioflow_ink_booking_burst_cap');
  await db.exec(sql);
  await db.exec(sql);
  const book = (n: number) => db.query('insert into public.ink_bookings(site_id,phone) values($1,$2)', [SITE, `90000000${n + 10}`]);
  for (let i = 0; i < 20; i++) await book(i);
  await assert.rejects(book(20), /Too many booking attempts/);
  const actAs = (uid: string) => db.query(`select set_config('test.uid', $1, false)`, [uid]);
  await actAs('33333333-3333-4333-8333-333333333333');
  await assert.rejects(book(21), /Too many booking attempts/, 'a signed-in customer is capped too');
  await actAs('');
  await db.query('insert into public.ink_bookings(site_id,phone) values($1,$2)', ['22222222-2222-4222-8222-222222222222', '9000000099']);
  await actAs(SITE);
  await book(22);
  await actAs('');
  await db.exec(`update public.ink_bookings set created_at = now() - interval '11 minutes'`);
  await book(23);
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

test('burst cap anchor matches the validator source in this repository', () => {
  const sources = readdirSync('supabase/migrations').sort()
    .map((file) => readFileSync(`supabase/migrations/${file}`, 'utf8'))
    .filter((sql) => /function studioflow_ink_private\.validate_booking_write/i.test(sql) && sql.includes('Enter a valid phone number'));
  assert.ok(sources.length > 0);
  assert.ok(sources.at(-1)!.includes("raise exception 'Enter a valid phone number'; end if;"));
});
