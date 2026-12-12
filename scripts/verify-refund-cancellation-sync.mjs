// Category 2 audit regression coverage: refund & cancellation flows.
//
// Database contract (PGlite + the production migration chain, including the
// real booking payment-column sync trigger):
//   * full/partial refunds net booking amountPaid/paidAmount exactly once
//   * replayed/out-of-order refund events never double-subtract or resurrect
//   * refund.failed keeps money recorded, surfaces refund_failed, and a
//     successful retry clears the stale error
//   * POS-collected balances survive an advance-only refund
//   * legacy backfilled refunds are never re-inflated by late events
//   * cumulative over-refund caps and service-only execution still hold
//
// Edge worker contract (VM harness with fake Supabase/Razorpay surfaces):
//   * refund.processed / refund.failed / refund.created webhook recording
//   * a refund webhook that beats settlement is retried (5xx), never ACK-lost
//   * untracked provider refunds are ACKed with an audit trail
//   * duplicate deliveries are deduplicated by the webhook ledger
//   * payment health counts and alerts on aged refund_failed rows
//   * refundBooking requeues hygienically and returns the fresh payload
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHmac, randomBytes, webcrypto } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import ts from 'typescript';
import vm from 'node:vm';

const read = (path) => readFileSync(path, 'utf8');
const owner = '20000000-0000-4000-8000-000000000001';
const customer = '20000000-0000-4000-8000-000000000002';
const booking = (n) => `20000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;

// ---------------------------------------------------------------------------
// 1. Production migration chain + the real payment-column sync trigger.
// ---------------------------------------------------------------------------
const db = new PGlite();
await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create schema studioflow_private;
  create publication supabase_realtime;
  create function auth.role() returns text language sql stable
    as 'select current_setting(''request.jwt.claim.role'', true)';
  create function auth.uid() returns uuid language sql stable
    as 'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
  create table public.studioflow_accounts (id uuid primary key);
  create table public.studioflow_websites (id uuid primary key);
  create table public.studioflow_bookings (
    id uuid primary key, owner_id uuid, customer_id uuid, stylist_id text,
    status text, starts_at timestamptz, ends_at timestamptz,
    hold_expires_at timestamptz, payload jsonb not null default '{}'::jsonb,
    booking_source text, web_checkout_method text
  );
  create or replace function public.studioflow_active_staff_owner() returns uuid
    language sql stable as 'select null::uuid';
  create or replace function public.studioflow_current_staff_can(uuid,text) returns boolean
    language sql stable as 'select false';
  create or replace function public.studioflow_current_staff_id(uuid) returns text
    language sql stable as 'select null::text';
  create or replace function public.studioflow_is_assigned_branch(uuid,text) returns boolean
    language sql stable as 'select false';
  create table public.studioflow_staff_members (
    id uuid primary key default gen_random_uuid(), user_id uuid, owner_id uuid,
    is_active boolean default true, created_at timestamptz default now()
  );
`);
for (const file of [
  'backend/studioflow-payments-realtime.sql',
  'supabase/migrations/20261116021507_nexora_whatsapp_refund_ledger.sql',
  'supabase/migrations/20261122045445_studioflow_refund_queue_rpc.sql',
  'supabase/migrations/20261128195000_studioflow_payment_attempts_refund_ledger.sql',
  'supabase/migrations/20261203090000_studioflow_cancellation_refund_queue.sql',
  'supabase/migrations/20261203091000_studioflow_payment_link_capture_recovery.sql',
  'supabase/migrations/20261203092000_studioflow_capture_time_settlement.sql',
  'supabase/migrations/20261203120100_studioflow_refund_booking_financial_sync.sql',
  'supabase/migrations/20261203130000_studioflow_refund_completion_guards.sql',
]) {
  await db.exec(read(file));
}
// The production booking financial columns and their sync trigger come from
// the web-checkout advance migration. Extract exactly the released objects so
// the refund RPC is proven against the trigger production actually runs.
const webAdvance = read('supabase/migrations/20261128120000_studioflow_web_checkout_advance_deposit.sql');
const columnsBlock = webAdvance.match(/alter table public\.studioflow_bookings\s+add column if not exists total_amount[\s\S]*?;/)?.[0];
const syncFunction = webAdvance.match(/create or replace function studioflow_private\.sync_booking_payment_columns\(\)[\s\S]*?end \$\$;/)?.[0];
const syncTrigger = webAdvance.match(/create trigger zz_studioflow_sync_booking_payment_columns[\s\S]*?;/)?.[0];
assert.ok(columnsBlock && syncFunction && syncTrigger, 'released payment-column sync objects must be extractable');
await db.exec(columnsBlock);
await db.exec(syncFunction);
await db.exec(syncTrigger);
await db.exec(`
  create or replace function public.studioflow_update_booking(p_id uuid,p_status text)
    returns jsonb language sql security invoker set search_path='' as
    $$select studioflow_private.update_booking(p_id,p_status)$$;
  grant usage on schema studioflow_private to authenticated;
  grant execute on function public.studioflow_update_booking(uuid,text) to authenticated,service_role;
`);

const q = async (statement, params = []) => (await db.query(statement, params)).rows;
const seedBooking = async (id, stylist, payload, status = 'confirmed') => {
  await db.query(
    `insert into public.studioflow_bookings
       (id,owner_id,customer_id,stylist_id,status,starts_at,ends_at,payload)
     values ($1,$2,$3,$4,$5,now()+interval '1 day',now()+interval '1 day 1 hour',$6)`,
    [id, owner, customer, stylist, status, payload],
  );
};
const seedOrder = async (id, orderId, paymentId, status, extra = '') => {
  await db.query(
    `insert into public.studioflow_payment_orders
       (booking_id,order_id,payment_id,amount_paise,currency,status,verified_at${extra ? ',' + extra : ''})
     values ($1,$2,$3,25000,'INR',$4,now())`,
    [id, orderId, paymentId, status],
  );
};
const record = (orderId, paymentId, refundId, amount, status, error = null) => db.query(
  `select public.studioflow_record_refund_event($1,$2,$3,$4,$5,$6) as result`,
  [orderId, paymentId, refundId, amount, status, error],
);
const bookingState = async (id) => (await q(
  `select status,
     payload->>'paymentStatus' as payment_status,
     (payload->>'amountPaid')::numeric as amount_paid,
     (payload->>'paidAmount')::numeric as paid_amount,
     (payload->>'refundedAmountPaise')::bigint as refunded_paise,
     (payload->>'refundBalancePaise')::bigint as balance_paise,
     payload->>'refundError' as refund_error,
     paid_amount as column_paid, remaining_amount as column_remaining,
     payment_status as column_status
   from public.studioflow_bookings where id=$1`, [id],
))[0];
const orderState = async (orderId) => (await q(
  `select status,refund_status,refunded_amount_paise,refund_error,refund_attempts,
     refund_idempotency_key is not null as has_key
   from public.studioflow_payment_orders where order_id=$1`, [orderId],
))[0];

// --- S1: customer cancellation → worker claim → full refund -----------------
await seedBooking(booking(1), 'stylist-full', { status: 'confirmed', servicePrice: 1000, amountPaid: 250, paymentStatus: 'paid_deposit' });
await seedOrder(booking(1), 'order_full', 'pay_full', 'captured');
await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${customer}',false)`);
const cancelled = (await db.query(`select public.studioflow_update_booking($1,'cancelled') as payload`, [booking(1)])).rows[0].payload;
assert.equal(cancelled.status, 'cancelled');
await db.exec(`reset role; select set_config('request.jwt.claim.sub','',false)`);
await db.exec(`set role service_role; select set_config('request.jwt.claim.role','service_role',false)`);
assert.equal((await orderState('order_full')).status, 'refund_required', 'cancellation queues the captured advance');
const claimed = await q(`select * from public.studioflow_claim_refunds(10)`);
assert.ok(claimed.some((row) => row.order_id === 'order_full'));
const prepared = (await q(`select public.studioflow_prepare_refund_request('order_full','pay_full',25000) as r`))[0].r;
assert.equal(prepared.amount_paise, 25000);
assert.match(prepared.idempotency_key, /^sf_[a-f0-9]{32}$/);
await record('order_full', 'pay_full', 'rfnd_full', 25000, 'processed');
let state = await bookingState(booking(1));
assert.equal(state.payment_status, 'refunded');
assert.equal(Number(state.amount_paid), 0, 'full refund nets amountPaid to zero');
assert.equal(Number(state.paid_amount), 0, 'paidAmount projection stays consistent');
assert.equal(Number(state.column_paid), 0, 'trigger syncs the normalized paid_amount column');
assert.equal(Number(state.column_remaining), 1000, 'remaining balance recomputed from net paid');
assert.equal(state.column_status, 'cancelled');
assert.equal(Number(state.refunded_paise), 25000);
assert.equal(Number(state.balance_paise), 0);
assert.equal(state.refund_error, null);
assert.equal((await orderState('order_full')).status, 'refunded');
// Replayed delivery: zero delta, no double subtraction, no state regression.
await record('order_full', 'pay_full', 'rfnd_full', 25000, 'processed');
state = await bookingState(booking(1));
assert.equal(Number(state.amount_paid), 0);
assert.equal(state.payment_status, 'refunded');
const complete = (await q(`select public.studioflow_prepare_refund_request('order_full','pay_full',25000) as r`))[0].r;
assert.equal(complete.complete, true);
console.log('PASS: full refund nets booking financial records exactly once and survives replayed deliveries.');

// --- S2: partial refund, idempotent redelivery, balance refund, over-refund cap
await db.exec('reset role');
await seedBooking(booking(2), 'stylist-partial', { status: 'confirmed', servicePrice: 1000, amountPaid: 250, paymentStatus: 'paid_deposit' });
await seedOrder(booking(2), 'order_partial', 'pay_partial', 'refund_required');
await db.exec(`set role service_role; select set_config('request.jwt.claim.role','service_role',false)`);
await record('order_partial', 'pay_partial', 'rfnd_part', 10000, 'processed');
state = await bookingState(booking(2));
assert.equal(state.payment_status, 'partially_refunded');
assert.equal(Number(state.amount_paid), 150, 'partial refund reduces amountPaid by exactly the processed paise');
assert.equal(Number(state.column_paid), 150);
assert.equal(Number(state.refunded_paise), 10000);
assert.equal(Number(state.balance_paise), 15000);
assert.equal((await orderState('order_partial')).status, 'refund_required', 'balance stays queued');
await record('order_partial', 'pay_partial', 'rfnd_part', 10000, 'processed');
assert.equal(Number((await bookingState(booking(2))).amount_paid), 150, 'redelivered partial event never double-subtracts');
const balancePrep = (await q(`select public.studioflow_prepare_refund_request('order_partial','pay_partial',25000) as r`))[0].r;
assert.equal(balancePrep.amount_paise, 15000);
await record('order_partial', 'pay_partial', 'rfnd_balance', 15000, 'processed');
state = await bookingState(booking(2));
assert.equal(state.payment_status, 'refunded');
assert.equal(Number(state.amount_paid), 0);
assert.equal(Number(state.column_paid), 0);
await assert.rejects(record('order_partial', 'pay_partial', 'rfnd_excess', 1, 'processed'), /Cumulative provider refunds exceed/);
assert.equal(Number((await bookingState(booking(2))).amount_paid), 0);
console.log('PASS: partial refunds are amount-aware, idempotent, capped, and reach refunded only at the full balance.');

// --- S3: refund.failed keeps money recorded; retry succeeds and clears error
await db.exec('reset role');
await seedBooking(booking(3), 'stylist-failed', { status: 'confirmed', servicePrice: 1000, amountPaid: 250, paymentStatus: 'paid_deposit' });
await seedOrder(booking(3), 'order_failed', 'pay_failed', 'refund_required');
await db.exec(`set role service_role; select set_config('request.jwt.claim.role','service_role',false)`);
await record('order_failed', 'pay_failed', 'rfnd_fail_1', 25000, 'failed', 'Bank rejected the refund');
let failedOrder = await orderState('order_failed');
assert.equal(failedOrder.status, 'refund_failed');
state = await bookingState(booking(3));
assert.equal(state.payment_status, 'refund_failed', 'a failed refund with nothing processed is visible, not stuck pending');
assert.equal(Number(state.amount_paid), 250, 'failed refund keeps the money recorded as held');
assert.equal(Number(state.column_paid), 250);
assert.equal(state.refund_error, 'Bank rejected the refund');
const retryClaim = await q(`select * from public.studioflow_claim_refunds(10)`);
assert.ok(retryClaim.some((row) => row.order_id === 'order_failed'), 'refund_failed rows are reclaimable');
const retryPrep = (await q(`select public.studioflow_prepare_refund_request('order_failed','pay_failed',25000) as r`))[0].r;
assert.equal(retryPrep.amount_paise, 25000);
await record('order_failed', 'pay_failed', 'rfnd_fail_retry', 25000, 'processed');
state = await bookingState(booking(3));
assert.equal(state.payment_status, 'refunded');
assert.equal(Number(state.amount_paid), 0);
assert.equal(state.refund_error, null, 'successful retry clears the stale failure reason');
// Out-of-order redelivery of the original failure must not regress anything.
await record('order_failed', 'pay_failed', 'rfnd_fail_1', 25000, 'failed', 'Bank rejected the refund');
state = await bookingState(booking(3));
assert.equal(state.payment_status, 'refunded');
assert.equal(Number(state.amount_paid), 0);
assert.equal((await orderState('order_failed')).status, 'refunded');
console.log('PASS: refund.failed is retryable, keeps financial state accurate, and late failures cannot regress a completed refund.');

// --- S4: processed then failed for the same refund id stays processed -------
await db.exec('reset role');
await seedBooking(booking(4), 'stylist-order', { status: 'confirmed', servicePrice: 1000, amountPaid: 250, paymentStatus: 'paid_deposit' });
await seedOrder(booking(4), 'order_order', 'pay_order', 'refund_required');
await db.exec(`set role service_role; select set_config('request.jwt.claim.role','service_role',false)`);
await record('order_order', 'pay_order', 'rfnd_sticky', 25000, 'processed');
await record('order_order', 'pay_order', 'rfnd_sticky', 25000, 'failed');
assert.equal((await orderState('order_order')).status, 'refunded', 'processed refund events are sticky');
assert.equal(Number((await bookingState(booking(4))).amount_paid), 0);
console.log('PASS: out-of-order failed-after-processed delivery cannot resurrect a refunded order.');

// --- S5: POS-collected balance survives an advance-only refund --------------
await db.exec('reset role');
await seedBooking(booking(5), 'stylist-pos', { status: 'confirmed', servicePrice: 1000, amountPaid: 250, paymentStatus: 'paid_deposit' });
await seedOrder(booking(5), 'order_pos', 'pay_pos', 'captured');
// Simulate the released collect_balance result: full ticket recorded as paid.
await db.query(
  `update public.studioflow_bookings
     set payload=payload||jsonb_build_object('amountPaid',1000,'paidAmount',1000,'paymentStatus','paid_full','paymentRecordStatus','paid_full')
   where id=$1`, [booking(5)],
);
assert.equal(Number((await bookingState(booking(5))).column_paid), 1000);
await db.query(`update public.studioflow_bookings set status='cancelled', payload=jsonb_set(payload,'{status}','"cancelled"') where id=$1`, [booking(5)]);
await db.query(`update public.studioflow_payment_orders set status='refund_required', refund_status='required' where order_id='order_pos'`);
await db.exec(`set role service_role; select set_config('request.jwt.claim.role','service_role',false)`);
await record('order_pos', 'pay_pos', 'rfnd_pos', 25000, 'processed');
state = await bookingState(booking(5));
assert.equal(Number(state.amount_paid), 750, 'only the online advance is refunded; the collected salon balance stays recorded');
assert.equal(Number(state.column_paid), 750);
assert.equal(state.payment_status, 'refunded');
assert.equal(Number(state.refunded_paise), 25000);
console.log('PASS: advance refunds net against the full paid amount without erasing POS-collected balances.');

// --- S6: legacy backfilled refund is never re-inflated by a late event ------
await db.exec('reset role');
await seedBooking(booking(6), 'stylist-legacy', { status: 'cancelled', servicePrice: 1000, amountPaid: 0, paymentStatus: 'refunded' }, 'cancelled');
await seedOrder(booking(6), 'order_legacy', 'pay_legacy', 'refunded');
await db.query(`update public.studioflow_payment_orders set refunded_amount_paise=25000 where order_id='order_legacy'`);
await db.exec(`set role service_role; select set_config('request.jwt.claim.role','service_role',false)`);
await record('order_legacy', 'pay_legacy', 'rfnd_legacy_late', 10000, 'processed');
state = await bookingState(booking(6));
assert.equal(Number(state.amount_paid), 0, 'a late partial event must not re-inflate a legacy backfilled refund');
assert.equal((await orderState('order_legacy')).status, 'refunded');
console.log('PASS: legacy backfilled refunds are stable under late provider events.');

// --- S7: pending refund holds the paid amount until processed ---------------
await db.exec('reset role');
await seedBooking(booking(7), 'stylist-pending', { status: 'confirmed', servicePrice: 1000, amountPaid: 250, paymentStatus: 'paid_deposit' });
await seedOrder(booking(7), 'order_pending', 'pay_pending', 'refund_required');
await db.exec(`set role service_role; select set_config('request.jwt.claim.role','service_role',false)`);
await record('order_pending', 'pay_pending', 'rfnd_pending', 25000, 'pending');
state = await bookingState(booking(7));
assert.equal(state.payment_status, 'refund_pending');
assert.equal(Number(state.amount_paid), 250, 'pending refunds do not reduce held money');
const pendingPrep = (await q(`select public.studioflow_prepare_refund_request('order_pending','pay_pending',25000) as r`))[0].r;
assert.equal(pendingPrep.pending, true, 'an in-flight refund blocks a second provider request');
await record('order_pending', 'pay_pending', 'rfnd_pending', 25000, 'processed');
assert.equal(Number((await bookingState(booking(7))).amount_paid), 0);
console.log('PASS: pending refunds block duplicate requests and only processed money nets the booking.');

// --- S9: multiple sequential partial refunds net incrementally --------------
await db.exec('reset role');
await seedBooking(booking(8), 'stylist-seq', { status: 'confirmed', servicePrice: 1000, amountPaid: 250, paymentStatus: 'paid_deposit' });
await seedOrder(booking(8), 'order_seq', 'pay_seq', 'refund_required');
await db.exec(`set role service_role; select set_config('request.jwt.claim.role','service_role',false)`);
await record('order_seq', 'pay_seq', 'rfnd_seq_1', 8000, 'processed');
assert.equal(Number((await bookingState(booking(8))).amount_paid), 170, 'first sequential partial nets 250→170');
await record('order_seq', 'pay_seq', 'rfnd_seq_2', 7000, 'processed');
assert.equal(Number((await bookingState(booking(8))).amount_paid), 100, 'second sequential partial nets 170→100');
let seqOrder = await orderState('order_seq');
assert.equal(seqOrder.status, 'refund_required', 'balance remains queued after two partials');
assert.equal(Number(seqOrder.refunded_amount_paise), 15000);
const seqPrep = (await q(`select public.studioflow_prepare_refund_request('order_seq','pay_seq',25000) as r`))[0].r;
assert.equal(seqPrep.amount_paise, 10000, 'next request targets only the remaining balance');
await record('order_seq', 'pay_seq', 'rfnd_seq_3', 10000, 'processed');
state = await bookingState(booking(8));
assert.equal(state.payment_status, 'refunded');
assert.equal(Number(state.amount_paid), 0);
assert.equal(Number(state.column_paid), 0);
assert.equal(Number(state.refunded_paise), 25000);
console.log('PASS: multiple sequential partial refunds net incrementally and converge to refunded.');

// --- S10: claim_refunds caps automatic retries at 5 attempts ----------------
await db.exec('reset role');
await seedBooking(booking(9), 'stylist-cap', { status: 'confirmed', servicePrice: 1000, amountPaid: 250, paymentStatus: 'paid_deposit' });
await seedOrder(booking(9), 'order_cap_low', 'pay_cap_low', 'refund_failed');
await db.query(`update public.studioflow_payment_orders set refund_attempts=4 where order_id='order_cap_low'`);
await seedBooking(booking(10), 'stylist-cap', { status: 'confirmed', servicePrice: 1000, amountPaid: 250, paymentStatus: 'paid_deposit' });
await seedOrder(booking(10), 'order_cap_high', 'pay_cap_high', 'refund_failed');
await db.query(`update public.studioflow_payment_orders set refund_attempts=5 where order_id='order_cap_high'`);
await db.exec(`set role service_role; select set_config('request.jwt.claim.role','service_role',false)`);
let capClaimed = await q(`select order_id from public.studioflow_claim_refunds(50)`);
assert.ok(capClaimed.some((r) => r.order_id === 'order_cap_low'), 'attempts below the cap stay claimable');
assert.ok(!capClaimed.some((r) => r.order_id === 'order_cap_high'), 'attempts at the cap are no longer auto-claimed');
await q(`select public.studioflow_note_refund_worker_failure('order_cap_low','provider rejected')`);
const capLow = await orderState('order_cap_low');
assert.equal(capLow.status, 'refund_failed', 'a worker failure stays retryable');
assert.equal(Number(capLow.refund_attempts), 5, 'a worker failure increments the retry budget');
capClaimed = await q(`select order_id from public.studioflow_claim_refunds(50)`);
assert.ok(!capClaimed.some((r) => r.order_id === 'order_cap_low'), 'a capped refund stops being reclaimed');
await db.query(`update public.studioflow_payment_orders set status='refund_required', refund_attempts=0 where order_id='order_cap_low'`);
capClaimed = await q(`select order_id from public.studioflow_claim_refunds(50)`);
assert.ok(capClaimed.some((r) => r.order_id === 'order_cap_low'), 'an explicit manual requeue restores the retry budget');
console.log('PASS: claim_refunds caps automatic retries at 5 attempts; worker failures count and manual requeue resets.');

// --- S11: legacy complete_refund delegates to the amount-aware ledger -------
await db.exec('reset role');
await seedBooking(booking(11), 'stylist-legacy', { status: 'confirmed', servicePrice: 1000, amountPaid: 250, paymentStatus: 'paid_deposit' });
await seedOrder(booking(11), 'order_legacy_complete', 'pay_legacy_complete', 'captured');
await db.exec(`set role service_role; select set_config('request.jwt.claim.role','service_role',false)`);
const legacyResult = (await q(`select studioflow_private.complete_refund('order_legacy_complete','rfnd_legacy_ok',true,null) as r`))[0].r;
assert.equal(legacyResult.status, 'refunded', 'legacy completion reports refunded');
let legacyState = await bookingState(booking(11));
assert.equal(Number(legacyState.amount_paid), 0, 'legacy completion nets the paid advance to zero');
assert.equal(Number(legacyState.refunded_paise), 25000, 'legacy completion records the refunded amount');
assert.equal((await orderState('order_legacy_complete')).status, 'refunded');
await q(`select studioflow_private.complete_refund('order_legacy_complete','rfnd_legacy_ok',true,null)`);
legacyState = await bookingState(booking(11));
assert.equal(Number(legacyState.amount_paid), 0, 'legacy completion is replay-safe');
assert.equal(Number(legacyState.refunded_paise), 25000);
console.log('PASS: legacy complete_refund delegates to the amount-aware ledger and nets paid money exactly once.');

// --- S12: settlement RPCs refuse a booking in the refund lifecycle ----------
await db.exec('reset role');
await db.exec('alter table public.studioflow_bookings add column if not exists branch_id uuid');
const settleAuthz = webAdvance.match(/create or replace function studioflow_private\.can_settle_salon_balance\([\s\S]*?end \$\$;/)?.[0];
assert.ok(settleAuthz, 'released can_settle_salon_balance must be extractable');
await db.exec(settleAuthz);
// The released public wrappers are SECURITY DEFINER, so authenticated callers
// reach the private settlement RPCs through them exactly as the app does.
await db.exec(`
  create or replace function public.studioflow_collect_balance(p_id uuid,p_method text default 'cash',p_amount numeric default null)
    returns jsonb language plpgsql security definer set search_path='' as
    $$begin return studioflow_private.collect_balance(p_id,p_method,p_amount); end$$;
  create or replace function public.studioflow_complete_visit(p_id uuid,p_method text default 'cash',p_amount numeric default null)
    returns jsonb language plpgsql security definer set search_path='' as
    $$begin return studioflow_private.complete_visit(p_id,p_method,p_amount); end$$;
  grant execute on function public.studioflow_collect_balance(uuid,text,numeric) to authenticated;
  grant execute on function public.studioflow_complete_visit(uuid,text,numeric) to authenticated;
`);
await seedBooking(booking(12), 'stylist-guard', { status: 'confirmed', servicePrice: 1000, amountPaid: 250, paymentStatus: 'paid_deposit' });
await seedOrder(booking(12), 'order_guard_ok', 'pay_guard_ok', 'captured');
await seedBooking(booking(13), 'stylist-guard', { status: 'confirmed', servicePrice: 1000, amountPaid: 250, paymentStatus: 'paid_deposit' });
await db.query(`update public.studioflow_bookings set starts_at=now()-interval '2 hours', ends_at=now()-interval '1 hour' where id=$1`, [booking(13)]);
await seedOrder(booking(13), 'order_guard_refund', 'pay_guard_refund', 'refund_required');
await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${owner}',false)`);
const guardOk = (await q(`select public.studioflow_collect_balance($1,'cash',750) as r`, [booking(12)]))[0].r;
assert.equal(guardOk.paymentStatus, 'paid_full', 'a captured booking still collects its salon balance');
await assert.rejects(q(`select public.studioflow_collect_balance($1,'cash',750)`, [booking(13)]), /refund in progress/, 'collect_balance must refuse a refunding booking');
await assert.rejects(q(`select public.studioflow_complete_visit($1,'cash',750)`, [booking(13)]), /refund in progress/, 'complete_visit must refuse a refunding booking');
await db.exec('reset role');
await db.query(`update public.studioflow_payment_orders set status='refunded' where order_id='order_guard_refund'`);
await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${owner}',false)`);
await assert.rejects(q(`select public.studioflow_complete_visit($1,'cash',0)`, [booking(13)]), /refund in progress/, 'complete_visit must refuse a fully refunded booking');
await db.exec('reset role');
console.log('PASS: collect_balance/complete_visit refuse refunding/refunded bookings but still settle captured advances.');

// --- S8: execution stays service-only; ledger tables stay closed ------------
await db.exec('reset role; reset request.jwt.claim.role');
const privileges = await q(`select
  has_function_privilege('authenticated','public.studioflow_record_refund_event(text,text,text,bigint,text,text)','execute') as auth_exec,
  has_function_privilege('anon','public.studioflow_record_refund_event(text,text,text,bigint,text,text)','execute') as anon_exec,
  has_function_privilege('service_role','public.studioflow_record_refund_event(text,text,text,bigint,text,text)','execute') as service_exec,
  (select relrowsecurity from pg_class where oid='public.studioflow_refund_events'::regclass) as refunds_rls`);
assert.deepEqual(privileges[0], { auth_exec: false, anon_exec: false, service_exec: true, refunds_rls: true });
await db.exec(`set role authenticated; select set_config('request.jwt.claim.role','authenticated',false)`);
await assert.rejects(
  db.query(`select public.studioflow_record_refund_event('order_full','pay_full','rfnd_x',1,'processed',null)`),
  /permission denied/,
);
await db.exec('reset role; reset request.jwt.claim.role');
console.log('PASS: refund ledger execution stays service-only with RLS-protected event tables.');
await db.close();

// ---------------------------------------------------------------------------
// 2. Edge worker VM harness: webhook ordering, dedupe, health, refundBooking.
// ---------------------------------------------------------------------------
// Per-run random fixture secret. The webhook signer and the handler env share
// this value, so HMAC signature verification is fully exercised without
// hardcoding a key (which static analysis rightly flags as a secret smell).
const WEBHOOK_SECRET = randomBytes(32).toString('hex');
function loadPaymentsHandler(options = {}) {
  const state = {
    rpc: [], fetch: [], updates: [], from: [],
    orders: options.orders || [],
    booking: options.booking || null,
    bookingPayload: options.booking?.payload || null,
    claimedEvents: new Map(),
    logs: [],
  };
  const matches = (row, filters) => filters.every(([key, value]) => {
    if (key === 'in') return value[1].includes(row[value[0]]);
    if (key === 'lt') return String(row[value[0]] || '') < value[1];
    if (key === 'gte') return Number(row[value[0]] || 0) >= value[1];
    return row[key] === value;
  });
  const db = {
    from(table) {
      let op = 'select', columns = '', values, head = false;
      const filters = [];
      const q = {
        select(c, opts) { columns = String(c || ''); head = Boolean(opts?.head); return q; },
        eq(k, v) { filters.push([k, v]); return q; },
        or(expr) { filters.push(['or', expr]); return q; },
        is(k, v) { filters.push([k, v]); return q; },
        not() { return q; },
        in(k, v) { filters.push(['in', [k, v]]); return q; },
        lt(k, v) { filters.push(['lt', [k, v]]); return q; },
        gte(k, v) { filters.push(['gte', [k, v]]); return q; },
        lte() { return q; },
        order() { return q; },
        range() { return q; },
        limit() { return q; },
        update(v) { op = 'update'; values = v; return q; },
        maybeSingle() { return run(); },
        single() { return run(); },
        then(a, b) { return run().then(a, b); },
      };
      async function run() {
        state.from.push({ table, op, columns, filters, values });
        if (table === 'studioflow_payment_orders') {
          if (op === 'update') {
            state.updates.push(values);
            for (const row of state.orders) {
              const plain = filters.filter(([k]) => k !== 'in' && k !== 'lt');
              const inFilters = filters.filter(([k]) => k === 'in');
              if (matches(row, plain) && inFilters.every(([, [k, list]]) => list.includes(row[k]))) Object.assign(row, values);
            }
            return { data: null, error: null };
          }
          const plain = filters.filter(([k]) => k !== 'lt' && k !== 'in' && k !== 'or');
          const rows = state.orders.filter((row) => matches(row, plain));
          if (head || columns === 'order_id') {
            const lt = filters.find(([k]) => k === 'lt');
            const counted = lt ? rows.filter((row) => String(row[lt[1][0]] || '') < lt[1][1]) : rows;
            return { count: counted.length, error: null };
          }
          return { data: rows[0] || null, error: null };
        }
        if (table === 'studioflow_bookings') {
          if (columns === 'payload') return { data: { payload: state.bookingPayload }, error: null };
          return { data: state.booking, error: null };
        }
        throw new Error('Unexpected table ' + table);
      }
      return q;
    },
    async rpc(name, args) {
      state.rpc.push([name, args]);
      if (name === 'studioflow_claim_webhook_event') {
        const prior = state.claimedEvents.get(args.p_event_id);
        if (prior === 'processed') return { data: { claimed: false, reason: 'duplicate' }, error: null };
        state.claimedEvents.set(args.p_event_id, 'in_progress');
        return { data: { claimed: true, reason: prior ? 'reclaimed' : null }, error: null };
      }
      if (name === 'studioflow_finish_webhook_event') { state.claimedEvents.set(args.p_event_id, args.p_status); return { data: null, error: null }; }
      if (name === 'studioflow_mark_salon_purchase_refund') {
        return { data: args.p_order === 'order_salon_purchase' && args.p_payment === 'pay_salon_purchase', error: null };
      }
      if (name === 'studioflow_record_refund_event') {
        // Mirror the released RPC's booking projection for fresh-read asserts.
        state.bookingPayload = {
          ...(state.bookingPayload || {}),
          paymentStatus: args.p_status === 'processed' ? 'refunded' : args.p_status === 'failed' ? 'refund_failed' : 'refund_pending',
          amountPaid: args.p_status === 'processed' ? 0 : (state.bookingPayload?.amountPaid ?? 250),
          refundStatus: args.p_status,
          refundedAmountPaise: args.p_status === 'processed' ? args.p_amount : 0,
        };
        return { data: { status: args.p_status === 'processed' ? 'refunded' : 'refunding', refundStatus: args.p_status, refundedAmountPaise: args.p_status === 'processed' ? args.p_amount : 0, remainingAmountPaise: 0 }, error: null };
      }
      if (name === 'studioflow_prepare_refund_request') {
        return { data: { amount_paise: args.p_target_amount, idempotency_key: 'sf_fixturekey_00000000000000000000' }, error: null };
      }
      if (name === 'studioflow_claim_refunds') return { data: [], error: null };
      if (name === 'studioflow_payments_verify_worker') return { data: true, error: null };
      if (name === 'studioflow_expire_unpaid_holds') return { data: 0, error: null };
      if (name === 'studioflow_edge_rate_limit_claim') return { data: { allowed: true }, error: null };
      if (name === 'studioflow_claim_booking_receipts') return { data: [], error: null };
      return { data: null, error: null };
    },
    auth: {
      getUser: async (token) => token === 'customer-token'
        ? { data: { user: { id: 'customer-1', factors: [] } }, error: null }
        : { data: { user: null }, error: { message: 'invalid' } },
      admin: { getUserById: async () => ({ data: { user: { email: '' } } }) },
    },
  };
  const env = {
    SUPABASE_URL: 'https://test.invalid',
    SUPABASE_SERVICE_ROLE_KEY: 'test-only-service',
    RAZORPAY_KEY_ID: 'rzp_test_fixture',
    RAZORPAY_KEY_SECRET: 'fixture-secret',
    RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
  };
  let handler;
  const context = vm.createContext({
    Request, Response, URL, TextEncoder, TextDecoder, Uint8Array, AbortSignal,
    crypto: webcrypto, btoa, atob, console, Buffer,
    fetch: async (url, options = {}) => {
      const target = String(url);
      state.fetch.push(target);
      if (/\/payments\/pay_pending_settle$/.test(target)) {
        return Response.json({ id: 'pay_pending_settle', status: 'captured', currency: 'INR', amount: 25000, order_id: 'order_pending_settle' });
      }
      if (/\/payments\/pay_salon_purchase$/.test(target)) {
        return Response.json({ id: 'pay_salon_purchase', status: 'refunded', currency: 'INR', amount: 45000, order_id: 'order_salon_purchase' });
      }
      if (/\/payments\/pay_untracked$/.test(target)) {
        return Response.json({ id: 'pay_untracked', status: 'captured', currency: 'INR', amount: 25000, order_id: 'order_unknown' });
      }
      if (/\/payments\/pay_qr_collect$/.test(target)) {
        // UPI QR collects are standalone payments with no Orders-API order_id.
        return Response.json({ id: 'pay_qr_collect', status: 'captured', currency: 'INR', amount: 25000 });
      }
      if (/\/payments\/pay_known\/refunds/.test(target)) return Response.json({ items: [] });
      if (/\/payments\/pay_known\/refund$/.test(target) && options.method === 'POST') {
        return Response.json({ id: 'rfnd_booking', payment_id: 'pay_known', amount: 25000, status: 'processed' });
      }
      throw new Error('Unexpected fetch ' + target);
    },
    Deno: { env: { get: (key) => env[key] }, serve: (fn) => { handler = fn; } },
    createClient: () => db,
  });
  const entry = read('supabase/functions/studioflow-payments/index.ts');
  const sharedFiles = [
    ['../_shared/sessionProtection.ts', 'supabase/functions/_shared/sessionProtection.ts'],
    ['../_shared/browserCors.ts', 'supabase/functions/_shared/browserCors.ts'],
    ['./payment-security.ts', 'supabase/functions/studioflow-payments/payment-security.ts'],
    ['./payment-link-security.ts', 'supabase/functions/studioflow-payments/payment-link-security.ts'],
    ['./salonCommerce.ts', 'supabase/functions/_shared/razorpayOrderRecovery.ts'],
    ['./salonCommerce.ts', 'supabase/functions/studioflow-payments/salonCommerce.ts'],
    ['../_shared/webhookSecurity.ts', 'supabase/functions/_shared/webhookSecurity.ts'],
    ['../_shared/safeLogger.ts', 'supabase/functions/_shared/safeLogger.ts'],
  ].filter(([needle]) => entry.includes(needle)).map(([, file]) => read(file));
  const stubs = `
    const sendBookingReceipts = async () => 0;
    const paymentReceiptTemplate = () => ({});
    const sendTransactionalEmail = async () => ({ success: true });
  `;
  const source = (sharedFiles.join('\n') + '\n' + stubs + '\n' + entry)
    .replace(/^import .*from .*;\s*$/mg, '')
    .replace(/^export /mg, '');
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  vm.runInContext(js, context);
  return { handler, state };
}

const webhookCall = (handler, event, refundEntity, eventId) => {
  const body = JSON.stringify({ event, created_at: Math.floor(Date.now() / 1000), payload: { refund: { entity: refundEntity } } });
  const signature = createHmac('sha256', WEBHOOK_SECRET).update(body).digest('hex');
  return handler(new Request('https://test.invalid', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-razorpay-signature': signature, 'x-razorpay-event-id': eventId },
    body,
  }));
};
const knownOrder = () => ({ order_id: 'order_known', payment_id: 'pay_known', booking_id: 'booking-1', status: 'refunding', amount_paise: 25000, currency: 'INR', created_at: new Date(Date.now() - 60 * 60_000).toISOString() });

// E1-E3: processed / failed / created recordings reach the amount-aware RPC.
{
  const { handler, state } = loadPaymentsHandler({ orders: [knownOrder()] });
  let response = await webhookCall(handler, 'refund.processed', { id: 'rfnd_1', payment_id: 'pay_known', amount: 25000, status: 'processed' }, 'evt_processed_1');
  assert.equal(response.status, 200);
  let recorded = state.rpc.find(([name]) => name === 'studioflow_record_refund_event');
  assert.equal(recorded[1].p_status, 'processed');
  assert.equal(recorded[1].p_order, 'order_known');
  response = await webhookCall(handler, 'refund.failed', { id: 'rfnd_2', payment_id: 'pay_known', amount: 25000, status: 'failed' }, 'evt_failed_1');
  assert.equal(response.status, 200);
  recorded = state.rpc.filter(([name]) => name === 'studioflow_record_refund_event').at(-1);
  assert.equal(recorded[1].p_status, 'failed');
  response = await webhookCall(handler, 'refund.created', { id: 'rfnd_3', payment_id: 'pay_known', amount: 25000, status: 'created' }, 'evt_created_1');
  assert.equal(response.status, 200);
  recorded = state.rpc.filter(([name]) => name === 'studioflow_record_refund_event').at(-1);
  assert.equal(recorded[1].p_status, 'pending', 'refund.created maps to a pending ledger event');
  console.log('PASS: refund.processed / refund.failed / refund.created webhooks all reach the refund ledger.');
}

// E4: a refund webhook that beats settlement is retried, never silently lost.
{
  const { handler, state } = loadPaymentsHandler({
    orders: [{ order_id: 'order_pending_settle', payment_id: null, booking_id: 'booking-1', status: 'created', amount_paise: 25000, currency: 'INR', created_at: new Date().toISOString() }],
  });
  const response = await webhookCall(handler, 'refund.processed', { id: 'rfnd_early', payment_id: 'pay_pending_settle', amount: 25000, status: 'processed' }, 'evt_early_1');
  assert.equal(response.status, 500, 'unsettled capture must produce a retryable 5xx, not a silent ACK');
  assert.ok(!state.rpc.some(([name]) => name === 'studioflow_record_refund_event'), 'no ledger write before settlement records the payment');
  assert.equal(state.claimedEvents.get('evt_early_1'), 'failed', 'the delivery stays reclaimable for redelivery');
  assert.ok(state.fetch.some((url) => /\/payments\/pay_pending_settle$/.test(url)), 'the provider payment is resolved to find the order');
  console.log('PASS: out-of-order refund webhooks fail closed for retry until settlement records the capture.');
}

// E5: signature-verified refunds for untracked payments are ACKed, not looped.
{
  const { handler, state } = loadPaymentsHandler({ orders: [] });
  const response = await webhookCall(handler, 'refund.processed', { id: 'rfnd_untracked', payment_id: 'pay_untracked', amount: 25000, status: 'processed' }, 'evt_untracked_1');
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.received, true);
  assert.ok(!state.rpc.some(([name]) => name === 'studioflow_record_refund_event'));
  assert.equal(state.claimedEvents.get('evt_untracked_1'), 'processed');
  console.log('PASS: untracked provider refunds are acknowledged with an audit trail instead of retrying forever.');
}

// A salon purchase refund stays in its own ledger, including after disabling new online sales.
{
  const { handler, state } = loadPaymentsHandler({ orders: [] });
  const response = await webhookCall(handler, 'refund.processed', {
    id: 'rfnd_salon', payment_id: 'pay_salon_purchase', amount: 45000, status: 'processed',
  }, 'evt_salon_refund');
  assert.equal(response.status, 200);
  assert.equal(state.claimedEvents.get('evt_salon_refund'), 'processed');
  assert.deepEqual(state.rpc.filter(([name]) => name === 'studioflow_mark_salon_purchase_refund').map(([,args]) => ({ ...args })), [
    { p_order: 'order_salon_purchase', p_payment: 'pay_salon_purchase' },
  ]);
  assert.ok(!state.rpc.some(([name]) => name === 'studioflow_record_refund_event'));
  console.log('PASS: a signed salon purchase refund suspends its benefit without touching booking payments.');
}

// E9: a refund for an unsettled QR/UPI collect (no provider order_id) is
// retried while any online order awaits settlement, never ACK-lost.
{
  const { handler, state } = loadPaymentsHandler({
    orders: [{ order_id: 'qr_unsettled', payment_id: null, booking_id: 'booking-1', status: 'created', amount_paise: 25000, currency: 'INR', created_at: new Date().toISOString() }],
  });
  const response = await webhookCall(handler, 'refund.processed', { id: 'rfnd_qr', payment_id: 'pay_qr_collect', amount: 25000, status: 'processed' }, 'evt_qr_1');
  assert.equal(response.status, 500, 'an unsettled QR collect refund must be retried, not silently dropped');
  assert.ok(!state.rpc.some(([name]) => name === 'studioflow_record_refund_event'), 'no ledger write before the QR capture is settled');
  assert.equal(state.claimedEvents.get('evt_qr_1'), 'failed', 'the delivery stays reclaimable for redelivery');
  console.log('PASS: refunds for unsettled QR/UPI collects fail closed for retry instead of being ACK-lost.');
}

// E6: duplicate deliveries are deduplicated by the webhook ledger.
{
  const { handler, state } = loadPaymentsHandler({ orders: [knownOrder()] });
  const entity = { id: 'rfnd_dup', payment_id: 'pay_known', amount: 25000, status: 'processed' };
  const first = await webhookCall(handler, 'refund.processed', entity, 'evt_dup_1');
  assert.equal(first.status, 200);
  const second = await webhookCall(handler, 'refund.processed', entity, 'evt_dup_1');
  assert.equal(second.status, 200);
  const body = await second.json();
  assert.equal(body.duplicate, true);
  assert.equal(state.rpc.filter(([name]) => name === 'studioflow_record_refund_event').length, 1, 'a replayed delivery never re-records the refund');
  console.log('PASS: duplicate refund webhook deliveries are deduplicated before any ledger write.');
}

// E7: payment health surfaces and alerts on aged refund_failed rows.
{
  const { handler } = loadPaymentsHandler({
    orders: [{ order_id: 'order_stuck', payment_id: 'pay_stuck', booking_id: 'booking-1', status: 'refund_failed', amount_paise: 25000, currency: 'INR', created_at: new Date(Date.now() - 60 * 60_000).toISOString() }],
  });
  const response = await handler(new Request('https://test.invalid', {
    method: 'POST',
    headers: { authorization: 'Bearer test-only-service', 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'paymentHealth' }),
  }));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.agedRefundFailed, 1, 'permanently failing refunds are visible to health/alerting');
  console.log('PASS: payment health counts aged refund_failed rows for alerting.');
}

// E10: cap-exhausted refunds surface a distinct health alert for manual action.
{
  const { handler } = loadPaymentsHandler({
    orders: [{ order_id: 'order_exhausted', payment_id: 'pay_exhausted', booking_id: 'booking-1', status: 'refund_failed', refund_attempts: 5, amount_paise: 25000, currency: 'INR', created_at: new Date(Date.now() - 60 * 60_000).toISOString() }],
  });
  const response = await handler(new Request('https://test.invalid', {
    method: 'POST',
    headers: { authorization: 'Bearer test-only-service', 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'paymentHealth' }),
  }));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.agedRefundExhausted, 1, 'cap-exhausted refunds are surfaced separately for manual intervention');
  console.log('PASS: payment health surfaces cap-exhausted refunds for manual intervention.');
}

// E8: refundBooking requeues hygienically and returns the post-refund payload.
{
  const { handler, state } = loadPaymentsHandler({
    orders: [{ order_id: 'order_known', payment_id: 'pay_known', booking_id: 'booking-1', status: 'captured', amount_paise: 25000, currency: 'INR', created_at: new Date().toISOString() }],
    booking: { id: 'booking-1', owner_id: 'owner-1', customer_id: 'customer-1', status: 'cancelled', payload: { servicePrice: 1000, amountPaid: 250, paymentStatus: 'paid_deposit' } },
  });
  const response = await handler(new Request('https://test.invalid', {
    method: 'POST',
    headers: { authorization: 'Bearer customer-token', 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'refundBooking', bookingId: 'booking-1' }),
  }));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.refunded, true);
  assert.equal(body.booking.paymentStatus, 'refunded', 'the response carries the fresh post-refund payload');
  assert.equal(body.booking.amountPaid, 0);
  const requeue = state.updates.find((u) => u.status === 'refund_required');
  assert.ok(requeue, 'captured orders are requeued for refund');
  assert.equal(requeue.refund_status, 'required');
  assert.equal(requeue.refund_error, null, 'requeue clears stale failure state');
  const ownership = state.from.find((entry) => entry.table === 'studioflow_bookings' && entry.filters.some(([k]) => k === 'or'));
  assert.ok(ownership.filters.find(([k]) => k === 'or')[1].includes('customer-1'), 'refund initiation stays scoped to the booking customer/owner');
  const idempotencyHeader = state.fetch.some((url) => /\/payments\/pay_known\/refund$/.test(url));
  assert.ok(idempotencyHeader, 'the provider refund request runs through the idempotent worker path');
  console.log('PASS: refundBooking requeues cleanly, uses the idempotent refund path, and returns fresh financial state.');
}

console.log('\nAll refund & cancellation sync checks passed.');
