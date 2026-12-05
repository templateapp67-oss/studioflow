import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { transform } from 'esbuild';

const workerSource = await transform(readFileSync('supabase/functions/studioflow-customer-retention/core.ts', 'utf8'), { loader: 'ts', format: 'esm' });
const { retentionMessage, sendRetentionMessage } = await import('data:text/javascript;base64,' + Buffer.from(workerSource.code).toString('base64'));
const message = { kind: 'birthday', customer_name: 'Anita', salon_name: 'Royal Salon', slug: 'royal-salon',
  message: 'Hi {{customer_name}} from {{salon_name}}! {{booking_link}}', offer: 'BDAY10', phone: '919876543210' };
assert.match(retentionMessage(message), /Hi Anita from Royal Salon.*site=royal-salon.*Offer code: BDAY10/);
assert.doesNotMatch(retentionMessage({ ...message, kind: 'revisit' }), /BDAY10/);
const result = await sendRetentionMessage(message, { phoneId: '1', token: 'fixture', template: 'retention', version: 'v27.0', language: 'en_US' }, async (url, request) => {
  assert.match(url, /graph\.facebook\.com\/v27\.0\/1\/messages$/);
  assert.equal(JSON.parse(request.body).template.components[0].parameters.length, 1);
  return Response.json({ messages: [{ id: 'fixture-message-id' }] });
});
assert.deepEqual(result, { status: 'accepted', id: 'fixture-message-id' });
assert.equal((await sendRetentionMessage(message, { phoneId: '1', token: 'fixture', template: 'retention', version: 'v27.0', language: 'en_US' }, async () => { throw new Error('timeout'); })).status, 'unknown');

const db = new PGlite();
const owner = '00000000-0000-0000-0000-000000000001';
const otherOwner = '00000000-0000-0000-0000-000000000002';
const customer = '00000000-0000-0000-0000-000000000003';
const otherCustomer = '00000000-0000-0000-0000-000000000004';
const date = "(now() at time zone 'Asia/Kolkata')::date";

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create schema studioflow_private;
    create schema studioflow_android_private;
    create schema extensions;
    create schema vault;
    create schema net;
    create schema cron;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create table public.studioflow_accounts (user_id uuid primary key);
    create table public.studioflow_android_profiles (customer_id uuid primary key, full_name text, date_of_birth date, phone text, whatsapp_number text, updated_at timestamptz);
    create table studioflow_android_private.crm_contacts (owner_id uuid, phone text, do_not_contact boolean, date_of_birth date);
    create table studioflow_android_private.crm_activities (owner_id uuid, customer_id uuid, activity_type text, channel text, direction text, summary text, details text, actor_id uuid);
    create table public.studioflow_bookings (id bigint generated always as identity, owner_id uuid, customer_id uuid, status text, starts_at timestamptz, hold_expires_at timestamptz);
    create table public.studioflow_websites (owner_id uuid, slug text, published_at timestamptz, content jsonb);
    create table public.salon_whatsapp_connections (owner_id uuid, connection_status text, webhook_subscribed boolean);
    create table public.studioflow_customer_marketing_preferences (owner_id uuid, customer_id uuid, whatsapp_opt_in boolean, birthday_opt_in boolean);
    create table public.studioflow_owner_contact_notes (owner_id uuid, customer_id uuid, do_not_contact boolean);
    create table vault.decrypted_secrets (id uuid, decrypted_secret text);
    create function extensions.gen_random_bytes(int) returns bytea language sql as $$ select decode(repeat('ab', $1), 'hex') $$;
    create function vault.create_secret(text,text,text) returns uuid language sql as
      $$ insert into vault.decrypted_secrets values (gen_random_uuid(), $1) returning id $$;
    create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language sql as $$ select 1::bigint $$;
    create function cron.schedule(text,text,text) returns bigint language sql as $$ select 1::bigint $$;
    insert into auth.users values ('${owner}'), ('${otherOwner}'), ('${customer}'), ('${otherCustomer}');
    insert into public.studioflow_accounts values ('${owner}'), ('${otherOwner}');
    insert into public.studioflow_android_profiles (customer_id, full_name, date_of_birth, whatsapp_number) values
      ('${customer}', 'Anita', ${date} - interval '30 years', '919876543210'),
      ('${otherCustomer}', 'Rina', ${date} - interval '30 years', '919876543211');
    insert into public.studioflow_websites values ('${owner}', 'royal-salon', now(), '{"profile":{"businessName":"Royal Salon"}}');
    insert into public.salon_whatsapp_connections values ('${owner}', 'connected', true);
    insert into public.studioflow_customer_marketing_preferences values
      ('${owner}', '${customer}', true, true), ('${owner}', '${otherCustomer}', true, false);
    insert into public.studioflow_bookings (owner_id, customer_id, status, starts_at) values
      ('${owner}', '${customer}', 'completed', (${date} - 45)::timestamp at time zone 'Asia/Kolkata'),
      ('${owner}', '${otherCustomer}', 'completed', (${date} - 44)::timestamp at time zone 'Asia/Kolkata');
  `);
  await db.exec(readFileSync('supabase/migrations/20261201121000_studioflow_customer_retention_automation.sql', 'utf8'));

  await assert.rejects(db.query("insert into studioflow_android_private.crm_contacts values ($1, '919876543210', false, null)", [owner]), { code: '22023' });
  await db.query("insert into studioflow_android_private.crm_contacts values ($1, '919876543212', false, '1990-03-02')", [owner]);
  await assert.rejects(db.query('update studioflow_android_private.crm_contacts set date_of_birth = null'), { code: '22023' });

  await db.exec('set role anon');
  await assert.rejects(db.query('select public.studioflow_retention_claim()'), { code: '42501' });
  await assert.rejects(db.query('select public.studioflow_owner_retention_settings()'), { code: '42501' });
  await db.exec('reset role');
  assert.equal((await db.query('select public.studioflow_retention_claim()')).rows.length, 0, 'automations default off');

  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [customer]);
  await db.exec('set role authenticated');
  await assert.rejects(db.query('select public.studioflow_save_booking_birth_date(null)'), { code: '22023' });
  await db.query('select public.studioflow_save_booking_birth_date(($1::date))', [(await db.query(`select (${date} - interval '30 years')::date::text as dob`)).rows[0].dob]);
  await assert.rejects(db.query('select public.studioflow_owner_retention_settings()'), { code: '42501' });
  await db.exec('reset role');

  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [owner]);
  const flags = { birthday_enabled: true, revisit_enabled: true, birthday_message: 'Happy birthday!', revisit_message: 'Visit soon!', birthday_offer: 'BDAY10' };
  await db.query('select public.studioflow_owner_retention_settings($1)', [JSON.stringify(flags)]);

  const next = await db.query("insert into public.studioflow_bookings (owner_id,customer_id,status,starts_at) values ($1,$2,'confirmed',now()+interval '1 day') returning id", [owner, customer]);
  const jobs = async () => (await db.query('select public.studioflow_retention_claim() as id')).rows.map(row => row.id);
  const recipient = async id => (await db.query('select public.studioflow_retention_recipient($1) as recipient', [id])).rows[0].recipient;
  const birthday = await jobs();
  assert.equal(birthday.length, 1, 'an upcoming booking suppresses only the revisit');
  assert.equal((await recipient(birthday[0])).kind, 'birthday');
  assert.equal((await recipient(birthday[0])).offer, 'BDAY10');
  await db.query('select public.studioflow_retention_finish($1, $2, $3)', [birthday[0], 'accepted', 'fixture-birthday']);
  await db.query("update public.studioflow_bookings set status = 'cancelled' where id = $1", [next.rows[0].id]);
  const revisit = await jobs();
  assert.equal(revisit.length, 1);
  assert.equal((await recipient(revisit[0])).kind, 'revisit');
  assert.equal((await jobs()).length, 0, 'a claimed cycle cannot be claimed again');
  await db.query('update public.studioflow_customer_marketing_preferences set whatsapp_opt_in = false where customer_id = $1', [customer]);
  assert.equal(await recipient(revisit[0]), null, 'withdrawn consent blocks a claimed message immediately before send');
  await db.query('select public.studioflow_retention_finish($1, $2)', [revisit[0], 'skipped']);

  assert.equal((await db.query('select count(*)::int as count from studioflow_android_private.crm_activities')).rows[0].count, 1);
  await db.query("update public.studioflow_bookings set starts_at = (" + date + " - 45)::timestamp at time zone 'Asia/Kolkata' where customer_id = $1", [otherCustomer]);
  const [otherRevisit] = await jobs();
  assert.equal((await recipient(otherRevisit)).customer_id, otherCustomer);
  await db.query('select public.studioflow_retention_finish($1, $2, $3)', [otherRevisit, 'accepted', 'fixture-revisit']);
  assert.ok((await db.query('select last_reminder_sent_at from studioflow_private.retention_customers where customer_id = $1', [otherCustomer])).rows[0].last_reminder_sent_at);
  assert.equal((await jobs()).length, 0, 'accepted and skipped cycles are both consumed');
  await db.query("insert into public.studioflow_bookings (owner_id,customer_id,status,starts_at) values ($1,$2,'completed',now())", [owner, customer]);
  assert.equal((await db.query('select last_visit_date::text as day from studioflow_private.retention_customers where customer_id = $1', [customer])).rows[0].day,
    (await db.query(`select ${date}::text as day`)).rows[0].day);
  console.log('PASS: shared booking and CRM DOB validation, tenant consent, exact revisit timing, birthday dedupe, upcoming booking and opt-out checks, and acceptance logging.');
} finally {
  await db.close();
}
