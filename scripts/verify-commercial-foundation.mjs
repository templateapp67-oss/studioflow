import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';

const { db } = await createOfflineMigratedDb();
const migration = readFileSync('supabase/migrations/20261129094002_studioflow_commercial_foundation.sql', 'utf8');
const rollback = readFileSync('supabase/rollback/20261129094002_studioflow_commercial_foundation_rollback.sql', 'utf8');
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const reject = (sql, params, code) => assert.rejects(() => q(sql, params), { code });
const id = (n) => `25000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [ownerA, ownerB, customer, bookingA, bookingB, plan, policy, termA, replacement, termB, capture, refund, ownerEarning, platformEarning] =
  Array.from({ length: 14 }, (_, i) => id(i + 1));

try {
  // The offline backend replay includes its historical JSONB worker shim.
  // The released migration chain uses the tabular worker contract instead.
  await db.exec('drop function public.studioflow_claim_refunds(integer)');
  for (const name of [
    '20261116021507_nexora_whatsapp_refund_ledger.sql',
    '20261122045445_studioflow_refund_queue_rpc.sql',
    '20261128195000_studioflow_payment_attempts_refund_ledger.sql',
  ]) {
    await db.exec(readFileSync('supabase/migrations/' + name, 'utf8'));
  }
  await db.exec(migration);
  await db.exec(rollback);
  assert.deepEqual(await q("select to_regnamespace('studioflow_commercial') as schema"), [{ schema: null }]);
  assert.ok((await q("select to_regclass('public.studioflow_bookings') as bookings, to_regclass('public.studioflow_refund_events') as refunds"))[0].refunds);
  await db.exec(migration);
  assert.deepEqual(await q(`select count(*)::int as count from pg_class
    where relnamespace = 'studioflow_commercial'::regnamespace and relkind = 'r' and relrowsecurity`), [{ count: 8 }]);

  await q('insert into auth.users(id, email) values ($1,$2),($3,$4),($5,$6)', [
    ownerA, 'commercial-a@example.test', ownerB, 'commercial-b@example.test', customer, 'commercial-customer@example.test',
  ]);
  await q('insert into public.studioflow_accounts(user_id) values ($1),($2) on conflict do nothing', [ownerA, ownerB]);
  // Seed an existing booking without invoking the schedule fixture. The
  // booking concurrency suite exercises this branch guard independently.
  await db.exec('alter table public.studioflow_bookings disable trigger studioflow_booking_branch_guard');
  await q(`insert into public.studioflow_bookings
      (id, owner_id, customer_id, stylist_id, starts_at, ends_at, status, payload)
    values ($1,$2,$5,'fixture',now()+interval '2 days',now()+interval '2 days 1 hour','confirmed','{}'),
           ($3,$4,$5,'fixture',now()+interval '2 days',now()+interval '2 days 1 hour','confirmed','{}')`,
    [bookingA, ownerA, bookingB, ownerB, customer]);
  await db.exec('alter table public.studioflow_bookings enable trigger studioflow_booking_branch_guard');
  const bookingBefore = await q('select id, owner_id, status, payload from public.studioflow_bookings where id = $1', [bookingA]);

  await db.exec('set role service_role');
  await reject(`insert into studioflow_commercial.plan_versions
    (plan_key, version, billing_period, entitlements) values ('fixture',1,'days_30','{}')`, [], '23514');
  await q(`insert into studioflow_commercial.plan_versions
    (id, plan_key, version, billing_period, price_paise, entitlements) values ($1,'fixture',1,'days_30',79900,'{"bookings":true}')`, [plan]);
  await q(`insert into studioflow_commercial.policy_versions
    (id, policy_key, version, approval_ref, rules) values ($1,'fixture',1,'test-fixture','{}')`, [policy]);
  await q(`insert into studioflow_commercial.workspace_terms
    (id,owner_id,plan_version_id,policy_version_id,starts_at,ends_at,request_key) values
    ($1,$4,$6,$7,'2027-01-01Z','2027-02-01Z','term-a'),
    ($2,$4,$6,$7,'2027-01-05Z','2027-01-10Z','replacement'),
    ($3,$5,$6,$7,'2027-01-01Z','2027-02-01Z','term-b')`,
    [termA, replacement, termB, ownerA, ownerB, plan, policy]);
  const effective = (at) => q('select id from studioflow_commercial.active_workspace_term($1,$2)', [ownerA, at]);
  assert.deepEqual(await effective('2027-01-04Z'), [{ id: termA }]);
  assert.deepEqual(await effective('2027-01-05Z'), [{ id: replacement }]);
  assert.deepEqual(await effective('2027-01-10Z'), [], 'prior entitlement cannot become active again');

  for (const caller of ['anon', 'authenticated']) {
    await db.exec(`set role ${caller}`);
    await q("select set_config('request.jwt.claim.sub',$1,false)", [ownerA]);
    await reject('select * from studioflow_commercial.workspace_terms', [], '42501');
    await reject('select * from studioflow_commercial.active_workspace_term($1, now())', [ownerA], '42501');
  }
  await db.exec('set role service_role');
  const snapshot = `insert into studioflow_commercial.booking_snapshots
    (booking_id,owner_id,workspace_term_id,policy_version_id,collection_method,total_paise,
     advance_paise,owner_advance_paise,platform_advance_paise)
    values ($1,$2,$3,$4,'provider',100000,25000,15000,10000)`;
  await reject(snapshot, [bookingA, ownerB, termB, policy], '23514');
  await reject(snapshot, [bookingA, ownerA, termB, policy], '23503');
  await q(snapshot, [bookingA, ownerA, termA, policy]);
  await reject(snapshot, [bookingA, ownerA, termA, policy], '23505');
  await reject('update studioflow_commercial.booking_snapshots set total_paise=0', [], '42501');
  await reject('delete from studioflow_commercial.plan_versions', [], '42501');

  const subscription = `insert into studioflow_commercial.subscription_payment_events
    (id,owner_id,workspace_term_id,provider,provider_reference,entry_kind,amount_paise,capture_id,verified_at)
    values ($1,$2,$3,'razorpay',$4,$5,$6,$7,'2027-01-06Z')`;
  await q(subscription, [capture, ownerA, termA, 'pay_fixture', 'capture', 10000, null]);
  await reject(subscription, [id(15), ownerB, termB, 'pay_fixture', 'capture', 10000, null], '23505');
  await reject(subscription, [id(16), ownerB, termB, 'refund_foreign', 'refund', 1000, capture], '23503');
  await q(subscription, [refund, ownerA, termA, 'refund_partial', 'refund', 6000, capture]);
  await reject(subscription, [id(17), ownerA, termA, 'refund_excess', 'refund', 4001, capture], '23514');

  const earning = `insert into studioflow_commercial.earnings_entries
    (id,booking_id,beneficiary,entry_kind,amount_paise,allocation_id,provider_refund_id)
    values ($1,$2,$3,$4,$5,$6,$7)`;
  await reject(earning, [ownerEarning, bookingA, 'owner', 'allocation', 15000, null, null], '23514');
  await db.exec('reset role');
  await q(`insert into public.studioflow_payment_orders
    (booking_id,order_id,payment_id,amount_paise,status,verified_at) values
    ($1,'order_commercial_a','payment_commercial_a',25000,'captured',now()),
    ($2,'order_commercial_b','payment_commercial_b',25000,'captured',now())`, [bookingA, bookingB]);
  await q(`insert into public.studioflow_refund_events
    (provider_refund_id,order_id,payment_id,amount_paise,status) values
    ('booking_refund_a','order_commercial_a','payment_commercial_a',5000,'processed'),
    ('booking_refund_b','order_commercial_b','payment_commercial_b',5000,'processed')`);
  await db.exec('set role service_role');
  await reject(earning, [ownerEarning, bookingA, 'owner', 'allocation', 14999, null, null], '23514');
  await q(earning, [ownerEarning, bookingA, 'owner', 'allocation', 15000, null, null]);
  await q(earning, [platformEarning, bookingA, 'platform', 'allocation', 10000, null, null]);
  await reject(earning, [id(18), bookingA, 'owner', 'allocation', 15000, null, null], '23505');
  await reject(earning, [id(19), bookingA, 'owner', 'reversal', 3000, ownerEarning, 'booking_refund_b'], '23514');
  await q(earning, [id(20), bookingA, 'owner', 'reversal', 3000, ownerEarning, 'booking_refund_a']);
  await reject(earning, [id(21), bookingA, 'platform', 'reversal', 2001, platformEarning, 'booking_refund_a'], '23514');
  await q(earning, [id(21), bookingA, 'platform', 'reversal', 2000, platformEarning, 'booking_refund_a']);
  await reject(earning, [id(22), bookingA, 'platform', 'reversal', 2000, platformEarning, 'booking_refund_a'], '23505');

  await q(`insert into studioflow_commercial.consent_events(owner_id, actor_id, policy_version_id, purpose, action, request_key)
    values ($1,$1,$2,'partner','granted','consent-1'),($1,$1,$2,'partner','withdrawn','consent-2')`, [ownerA, policy]);
  await q(`insert into studioflow_commercial.audit_events(owner_id, event_type, subject_id, request_key)
    values ($1,'term.created',$2,'audit-1')`, [ownerA, termA]);
  await db.exec('reset role');
  await reject('truncate studioflow_commercial.audit_events', [], '55000');
  await db.exec(`grant usage on schema studioflow_commercial to authenticated;
    grant select on studioflow_commercial.workspace_terms to authenticated;
    set role authenticated`);
  assert.deepEqual(await q('select id from studioflow_commercial.workspace_terms'), [], 'RLS denies reads even under a mistaken table grant');
  await db.exec('reset role');
  await assert.rejects(db.exec(rollback), /Commercial history exists/);
  await db.exec('rollback');
  assert.deepEqual(await q('select id, owner_id, status, payload from public.studioflow_bookings where id = $1', [bookingA]), bookingBefore);
  assert.deepEqual(await q('select count(*)::int as count from studioflow_commercial.earnings_entries'), [{ count: 4 }]);
  console.log('PASS: commercial schema replay, guarded rollback, term versions, tenant isolation, immutable booking terms, payments, reversals, consent and audit.');
} catch (error) {
  console.error(error.message, error.where ?? '', error.query?.slice(0, 250) ?? '');
  process.exitCode = 1;
} finally {
  await db.close();
}
