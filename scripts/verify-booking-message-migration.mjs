import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const migrationPath = 'supabase/migrations/20261217130000_studioflow_save_booking_message.sql';
const migration = readFileSync(migrationPath, 'utf8');

assert.match(migration, /security definer[\s\S]*set search_path\s*=\s*''/i,
  'the RPC must use a pinned empty search_path');
assert.match(migration, /booking\.customer_id\s*=\s*auth\.uid\(\)/i,
  'the booking must be scoped to the signed-in Auth ID');
assert.match(migration, /booking\.status\s*=\s*'pending'/i,
  'the note may only be saved on a pending booking');
assert.match(migration, /revoke all privileges on function public\.studioflow_save_booking_message\(uuid, text\)[\s\S]*from public, anon, authenticated/i,
  'public execution must be revoked before a narrow grant');
assert.match(migration, /grant execute on function public\.studioflow_save_booking_message\(uuid, text\)[\s\S]*to authenticated/i,
  'only authenticated callers may execute the RPC');

const db = new PGlite();
try {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin;
    create schema auth;
    grant usage on schema auth to anon, authenticated;
    create function auth.uid() returns uuid
      language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant execute on function auth.uid() to anon, authenticated;

    create table public.studioflow_bookings (
      id uuid primary key,
      owner_id uuid not null,
      customer_id uuid not null,
      status text not null,
      payload jsonb not null default '{}'::jsonb
    );
    insert into public.studioflow_bookings(id, owner_id, customer_id, status, payload) values
      ('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','pending','{"servicePrice":1000,"paymentStatus":"pay_at_salon"}'),
      ('11111111-1111-4111-8111-111111111112','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','33333333-3333-4333-8333-333333333333','pending','{"servicePrice":2000}'),
      ('11111111-1111-4111-8111-111111111113','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222','confirmed','{"servicePrice":3000}');
  `);
  await db.exec(migration);

  const { rows: [privileges] } = await db.query(`
    select has_function_privilege('authenticated', 'public.studioflow_save_booking_message(uuid,text)', 'EXECUTE') as authenticated_execute,
           has_function_privilege('anon', 'public.studioflow_save_booking_message(uuid,text)', 'EXECUTE') as anon_execute
  `);
  assert.deepEqual(privileges, {
    authenticated_execute: true,
    anon_execute: false,
  });

  const invoke = async ({ role = 'authenticated', uid, booking, message }) => {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid ?? '']);
    await db.exec(`set role ${role}`);
    return db.query(
      'select public.studioflow_save_booking_message($1::uuid, $2::text)',
      [booking, message],
    );
  };

  await assert.rejects(
    () => invoke({ uid: null, booking: '11111111-1111-4111-8111-111111111111', message: 'no session' }),
    /Sign in to save consultation details/,
    'a missing Auth identity must be rejected',
  );
  await assert.rejects(
    () => invoke({ role: 'anon', uid: null, booking: '11111111-1111-4111-8111-111111111111', message: 'anonymous' }),
    /permission denied/i,
    'anon must not be able to execute the RPC',
  );
  await assert.rejects(
    () => invoke({ uid: '33333333-3333-4333-8333-333333333333', booking: '11111111-1111-4111-8111-111111111111', message: 'other customer' }),
    /Pending booking not found or access denied/,
    'a different Auth ID must not write another customer booking',
  );
  await assert.rejects(
    () => invoke({ uid: '22222222-2222-4222-8222-222222222222', booking: '11111111-1111-4111-8111-111111111112', message: 'not my booking' }),
    /Pending booking not found or access denied/,
    'a caller cannot write a booking owned by another Auth ID even if it is pending',
  );
  await assert.rejects(
    () => invoke({ uid: '22222222-2222-4222-8222-222222222222', booking: '11111111-1111-4111-8111-111111111113', message: 'confirmed booking' }),
    /Pending booking not found or access denied/,
    'confirmed bookings are not mutated by this RPC',
  );
  await assert.rejects(
    () => invoke({ uid: '22222222-2222-4222-8222-222222222222', booking: '11111111-1111-4111-8111-111111111111', message: '   ' }),
    /Message must contain/,
    'blank notes must be rejected',
  );
  await assert.rejects(
    () => invoke({ uid: '22222222-2222-4222-8222-222222222222', booking: '11111111-1111-4111-8111-111111111111', message: 'x'.repeat(1001) }),
    /Message must contain/,
    'notes longer than the UI contract must be rejected',
  );

  await invoke({
    uid: '22222222-2222-4222-8222-222222222222',
    booking: '11111111-1111-4111-8111-111111111111',
    message: '  Please discuss skin sensitivity  ',
  });
  await db.exec('reset role');
  const { rows: [saved] } = await db.query(
    "select payload from public.studioflow_bookings where id='11111111-1111-4111-8111-111111111111'",
  );
  assert.deepEqual(saved.payload, {
    servicePrice: 1000,
    paymentStatus: 'pay_at_salon',
    consultationMessage: 'Please discuss skin sensitivity',
  }, 'the note is persisted while the rest of the booking payload is preserved');

  await invoke({
    uid: '22222222-2222-4222-8222-222222222222',
    booking: '11111111-1111-4111-8111-111111111111',
    message: 'n'.repeat(1000),
  });
  await db.exec('reset role');
  const { rows: [boundary] } = await db.query(
    "select payload->>'consultationMessage' as note from public.studioflow_bookings where id='11111111-1111-4111-8111-111111111111'",
  );
  assert.equal(boundary.note.length, 1000, 'exactly 1000 characters are accepted');

  await db.exec('set role authenticated');
  await assert.rejects(
    () => db.query('select * from public.studioflow_bookings'),
    /permission denied/i,
    'the client role receives no direct booking-table grant from this migration',
  );
  await db.exec('reset role');
} finally {
  await db.close();
}

console.log('PASS booking-message migration: PGlite verifies authenticated Auth-ID ownership, pending state, 1–1000 character validation, private execution grants and payload-preserving persistence. This is offline SQL execution, not staging/production evidence.');
