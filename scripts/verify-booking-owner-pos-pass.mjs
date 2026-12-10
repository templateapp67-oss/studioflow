import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const owner = '60000000-0000-4000-8000-000000000001';
const customer = '60000000-0000-4000-8000-000000000002';
const ownerPosId = '60000000-0000-4000-8000-000000000011';
const pendingId = '60000000-0000-4000-8000-000000000012';
const demoId = '60000000-0000-4000-8000-000000000013';
const customerId = '60000000-0000-4000-8000-000000000014';
const newOwnerPosId = '60000000-0000-4000-8000-000000000015';
const referenceFor = id => id.replaceAll('-', '').toUpperCase();

try {
  await db.exec([
    'create role anon;',
    'create role authenticated;',
    'create role service_role;',
    'create schema auth;',
    "create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;",
    'grant usage on schema auth to anon, authenticated, service_role;',
    'grant execute on function auth.uid() to anon, authenticated, service_role;',
    'create schema studioflow_private;',
    'create table public.studioflow_booking_receipts (booking_id uuid not null, channel text not null, status text not null default \'pending\');',
    'create table public.studioflow_bookings (id uuid primary key, owner_id uuid not null, customer_id uuid, status text not null, starts_at timestamptz, ends_at timestamptz, payload jsonb not null default \'{}\'::jsonb, slot_pass_code text, booking_reference text);',
  ].join('\n'));

  await db.query(
    "insert into public.studioflow_bookings (id,owner_id,customer_id,status,starts_at,ends_at,payload) values ($1,$2,null,'confirmed',now(),now()+interval '45 minutes','{}'::jsonb),($3,$2,null,'pending',now(),now()+interval '45 minutes','{}'::jsonb),($4,$2,null,'confirmed',now(),now()+interval '45 minutes','{\"demo\":true}'::jsonb),($5,$2,$6,'confirmed',now(),now()+interval '45 minutes','{}'::jsonb)",
    [ownerPosId, owner, pendingId, demoId, customerId, customer],
  );

  const customerPassMigration = readFileSync(
    'supabase/migrations/20261208160100_studioflow_customer_booking_pass.sql', 'utf8',
  );
  const referenceMigration = readFileSync(
    'supabase/migrations/20261209000100_studioflow_booking_reference_reconciliation.sql', 'utf8',
  );
  await db.exec(customerPassMigration);
  await db.exec(referenceMigration);
  await db.exec(readFileSync('supabase/migrations/20261210110000_studioflow_customer_pass_strict_ownership.sql', 'utf8'));

  const rows = (await db.query(
    'select id,customer_id,status,slot_pass_code,booking_reference from public.studioflow_bookings order by id',
  )).rows;
  const byId = id => rows.find(item => item.id === id);
  assert.equal(byId(ownerPosId).customer_id, null);
  assert.equal(byId(ownerPosId).booking_reference, referenceFor(ownerPosId));
  assert.equal(byId(ownerPosId).slot_pass_code, 'NX-' + referenceFor(ownerPosId),
    'historical confirmed owner-POS bookings with no customer identity are backfilled');
  assert.equal(byId(pendingId).booking_reference, referenceFor(pendingId));
  assert.equal(byId(pendingId).slot_pass_code, null,
    'pending owner-POS bookings get a stable reference but no slot pass');
  assert.equal(byId(demoId).booking_reference, referenceFor(demoId));
  assert.equal(byId(demoId).slot_pass_code, null, 'demo bookings never get a real slot pass');
  assert.equal(byId(customerId).slot_pass_code, 'NX-' + referenceFor(customerId));

  await db.query(
    "insert into public.studioflow_bookings (id,owner_id,customer_id,status,starts_at,ends_at,payload) values ($1,$2,null,'pending',now(),now()+interval '45 minutes','{}'::jsonb)",
    [newOwnerPosId, owner],
  );
  await db.query(
    "update public.studioflow_bookings set status='confirmed' where id=$1", [newOwnerPosId],
  );
  const created = (await db.query(
    'select slot_pass_code,booking_reference from public.studioflow_bookings where id=$1', [newOwnerPosId],
  )).rows[0];
  assert.equal(created.booking_reference, referenceFor(newOwnerPosId));
  assert.equal(created.slot_pass_code, 'NX-' + referenceFor(newOwnerPosId),
    'a new confirmed owner-POS booking receives both identifiers without customer_id');

  await db.query(
    'update public.studioflow_bookings set status=$1,slot_pass_code=$2,booking_reference=$3 where id=$4',
    ['cancelled', 'ATTACKER-SUPPLIED', 'ATTACKER-SUPPLIED', ownerPosId],
  );
  const cancelled = (await db.query(
    'select slot_pass_code,booking_reference from public.studioflow_bookings where id=$1', [ownerPosId],
  )).rows[0];
  assert.equal(cancelled.slot_pass_code, 'NX-' + referenceFor(ownerPosId),
    'historical pass value cannot be replaced by a caller on cancellation');
  assert.equal(cancelled.booking_reference, referenceFor(ownerPosId),
    'booking reference is immutable after initial assignment');

  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
  const ownerPosPass = (await db.query(
    'select public.studioflow_customer_booking_pass($1) as result', [ownerPosId],
  )).rows[0].result;
  assert.equal(ownerPosPass, null,
    'customer-only pass RPC returns NULL for an owner-managed booking with no customer identity');

  const otherCustomerPass = (await db.query(
    'select public.studioflow_customer_booking_pass($1) as result', [customerId],
  )).rows[0].result;
  assert.equal(otherCustomerPass, null, 'another authenticated user cannot read the customer pass');
  const confirmedOwnerPosPass = (await db.query(
    'select public.studioflow_customer_booking_pass($1) as result', [newOwnerPosId],
  )).rows[0].result;
  assert.equal(confirmedOwnerPosPass, null, 'confirmed customerless owner-POS pass is not exposed');

  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [customer]);
  const customerPass = await db.query(
    'select public.studioflow_customer_booking_pass($1) as result', [customerId],
  );
  assert.equal(customerPass.rows.length, 1);
  assert.equal(customerPass.rows[0].result.reference, referenceFor(customerId));
  assert.equal(customerPass.rows[0].result.slotPass, 'NX-' + referenceFor(customerId));

  assert.equal((await db.query(
    "select has_function_privilege('anon','public.studioflow_customer_booking_pass(uuid)','execute') as allowed",
  )).rows[0].allowed, false);
  assert.equal((await db.query(
    "select has_function_privilege('authenticated','public.studioflow_customer_booking_pass(uuid)','execute') as allowed",
  )).rows[0].allowed, true);

  await db.query("select set_config('request.jwt.claim.sub','',false)");
  const anonymousPass = (await db.query(
    'select public.studioflow_customer_booking_pass($1) as result', [customerId],
  )).rows[0].result;
  assert.equal(anonymousPass, null,
    'a missing authenticated identity cannot read a customer pass');

  console.log('PASS: customerless owner-POS booking references and passes, historical backfill, demo/pending exclusions, immutable identifiers and customer-only read access.');
} finally {
  await db.close();
}
