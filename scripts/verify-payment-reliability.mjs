// Offline PostgreSQL contract tests for failed payment attempts and
// amount-aware, idempotent refund processing. Auto-discovered by npm test.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const sql = (path) => readFile(path, 'utf8');
const db = new PGlite();
const owner = '10000000-0000-4000-8000-000000000001';
const customer = '10000000-0000-4000-8000-000000000002';
const failedBooking = '10000000-0000-4000-8000-000000000003';
const refundBooking = '10000000-0000-4000-8000-000000000004';
const workerBooking = '10000000-0000-4000-8000-000000000005';
const q = async (statement, params = []) => (await db.query(statement, params)).rows;

try {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create schema studioflow_private;
    create publication supabase_realtime;
    create function auth.role() returns text language sql stable as 'select current_setting(''request.jwt.claim.role'', true)';
    create table public.studioflow_accounts (id uuid primary key);
    create table public.studioflow_websites (id uuid primary key);
    create table public.studioflow_bookings (
      id uuid primary key, owner_id uuid not null, customer_id uuid,
      stylist_id text not null, status text not null, starts_at timestamptz,
      ends_at timestamptz, hold_expires_at timestamptz, payload jsonb not null default '{}'::jsonb,
      booking_source text
    );
  `);
  await db.exec(await sql('backend/studioflow-payments-realtime.sql'));
  await db.exec(await sql('supabase/migrations/20261116021507_nexora_whatsapp_refund_ledger.sql'));
  await db.exec(await sql('supabase/migrations/20261122045445_studioflow_refund_queue_rpc.sql'));
  await db.exec(await sql('supabase/migrations/20261128195000_studioflow_payment_attempts_refund_ledger.sql'));
  await db.exec(await sql('supabase/migrations/20261203120100_studioflow_refund_booking_financial_sync.sql'));
  await db.exec(await sql('supabase/migrations/20261203130000_studioflow_refund_completion_guards.sql'));

  await db.query(`
    insert into public.studioflow_bookings(id,owner_id,customer_id,stylist_id,status,payload)
    values
      ($1,$2,$3,'stylist-failed','pending','{}'::jsonb),
      ($4,$2,$3,'stylist-refund','cancelled','{}'::jsonb),
      ($5,$2,$3,'stylist-worker','cancelled','{}'::jsonb)
  `, [failedBooking,owner,customer,refundBooking,workerBooking]);
  await db.query(`
    insert into public.studioflow_payment_orders
      (booking_id,order_id,payment_id,amount_paise,currency,status,verified_at,refund_status)
    values
      ($1,'order_failed',null,10000,'INR','created',now(),null),
      ($2,'order_refund','pay_refund',10000,'INR','refund_required',now(),'required'),
      ($3,'order_worker','pay_worker',5000,'INR','refund_required',now(),'required')
  `, [failedBooking,refundBooking,workerBooking]);

  await db.exec("set role service_role; select set_config('request.jwt.claim.role','service_role',false)");
  const failure = (payment, amount = 10000) => db.query(
    `select public.studioflow_record_payment_failure(
      'order_failed',$1,$2,'INR','BAD_REQUEST_ERROR','Issuer declined',now()
    )`, [payment,amount]);
  await failure('pay_failed');
  await failure('pay_failed'); // duplicate provider delivery is idempotent
  const attemptRows = await q(`select payment_id,amount_paise,error_code
    from public.studioflow_payment_attempts where order_id='order_failed'`);
  assert.equal(attemptRows.length,1);
  assert.deepEqual(attemptRows[0], {
    payment_id:'pay_failed', amount_paise:10000, error_code:'BAD_REQUEST_ERROR'
  });
  const [failedOrder] = await q(`select status,last_payment_failed_at,last_payment_error_code
    from public.studioflow_payment_orders where order_id='order_failed'`);
  assert.equal(failedOrder.status,'created','failed attempt must not mark order captured/refunded');
  assert.ok(failedOrder.last_payment_failed_at);
  assert.equal(failedOrder.last_payment_error_code,'BAD_REQUEST_ERROR');
  await assert.rejects(failure('pay_wrong_amount',9000),/does not match/);
  console.log('PASS: payment.failed creates one idempotent attempt record and leaves the order retryable.');

  const record = (id, amount, status) => db.query(
    `select public.studioflow_record_refund_event(
      'order_refund','pay_refund',$1,$2,$3,null
    )`,[id,amount,status]);
  await record('rfnd_partial',3000,'pending');
  let [order] = await q(`select status,refund_status,refunded_amount_paise,refund_claimed_at
    from public.studioflow_payment_orders where order_id='order_refund'`);
  assert.equal(order.status,'refunding');
  assert.equal(order.refund_status,'pending');
  assert.equal(order.refunded_amount_paise,0);
  const pendingRequest = (await q(
    `select public.studioflow_prepare_refund_request('order_refund','pay_refund',10000) as result`
  ))[0].result;
  assert.equal(pendingRequest.pending,true,'an in-flight provider refund must block a second refund request');
  assert.equal(pendingRequest.amount_paise,0);

  await record('rfnd_partial',3000,'processed');
  [order] = await q(`select status,refund_status,refunded_amount_paise
    from public.studioflow_payment_orders where order_id='order_refund'`);
  assert.equal(order.status,'refund_required','a partial refund on a full refund request must remain queued for its balance');
  assert.equal(order.refund_status,'partial');
  assert.equal(order.refunded_amount_paise,3000);
  let [booking] = await q(`select payload->>'paymentStatus' as payment_status,
    (payload->>'refundedAmountPaise')::bigint as refunded from public.studioflow_bookings where id=$1`,[refundBooking]);
  assert.equal(booking.payment_status,'partially_refunded');
  assert.equal(Number(booking.refunded),3000);

  const prepare = async () => (await q(
    `select public.studioflow_prepare_refund_request('order_refund','pay_refund',10000) as result`
  ))[0].result;
  const first = await prepare();
  const duplicate = await prepare();
  assert.equal(first.amount_paise,7000);
  assert.equal(duplicate.amount_paise,7000);
  assert.equal(duplicate.idempotency_key,first.idempotency_key);
  const [attemptCount] = await q(`select refund_attempts from public.studioflow_payment_orders where order_id='order_refund'`);
  assert.equal(attemptCount.refund_attempts,1,'retry must reuse the same provider idempotency key');

  await record('rfnd_balance',7000,'processed');
  [order] = await q(`select status,refund_status,refunded_amount_paise
    from public.studioflow_payment_orders where order_id='order_refund'`);
  assert.equal(order.status,'refunded');
  assert.equal(order.refund_status,'processed');
  assert.equal(order.refunded_amount_paise,10000);
  [booking] = await q(`select payload->>'paymentStatus' as payment_status,
    (payload->>'refundedAmountPaise')::bigint as refunded from public.studioflow_bookings where id=$1`,[refundBooking]);
  assert.equal(booking.payment_status,'refunded');
  assert.equal(Number(booking.refunded),10000);
  const fullyReconciled = await prepare();
  assert.equal(fullyReconciled.complete,true,'provider reconciliation may finish a refund before the next worker claim');
  assert.equal(fullyReconciled.refunded_amount_paise,10000);
  await assert.rejects(record('rfnd_excess',1,'processed'),/Cumulative provider refunds exceed/);
  console.log('PASS: partial refund accounting is amount-aware, capped at captured amount and reaches refunded only at full balance.');

  const claimed = await q(`select * from public.studioflow_claim_refunds(10)`);
  assert.ok(claimed.some((item)=>item.order_id==='order_worker'));
  let [worker] = await q(`select status,refund_claimed_at from public.studioflow_payment_orders where order_id='order_worker'`);
  assert.equal(worker.status,'refunding');
  await db.query(`select public.studioflow_record_refund_event(
    'order_worker','pay_worker','rfnd_worker_failed',5000,'failed',null
  )`);
  [worker] = await q(`select status,refund_claimed_at from public.studioflow_payment_orders where order_id='order_worker'`);
  assert.equal(worker.status,'refund_failed','a provider failure must remain retryable');
  const retryClaimed = await q(`select * from public.studioflow_claim_refunds(10)`);
  assert.ok(retryClaimed.some((item)=>item.order_id==='order_worker'),
    'the refund worker must reclaim a provider-failed refund');
  [worker] = await q(`select status,refund_claimed_at from public.studioflow_payment_orders where order_id='order_worker'`);
  assert.equal(worker.status,'refunding');
  await db.query(`update public.studioflow_payment_orders
    set refund_claimed_at=clock_timestamp()-interval '11 minutes'
    where order_id='order_worker'`);
  const reclaimed = await q(`select * from public.studioflow_claim_refunds(10)`);
  assert.ok(reclaimed.some((item)=>item.order_id==='order_worker'));
  [worker] = await q(`select status,refund_claimed_at from public.studioflow_payment_orders where order_id='order_worker'`);
  assert.equal(worker.status,'refunding');
  console.log('PASS: provider-failed refunds and abandoned worker claims are recoverable.');

  // Retry cap: a refund that exhausted its automatic attempts is no longer
  // auto-claimed, and the worker-failure RPC increments the budget atomically.
  await db.exec('reset role');
  await db.query(`insert into public.studioflow_bookings(id,owner_id,customer_id,stylist_id,status,payload)
    values ('20000000-0000-4000-8000-0000000000c1',$1,$2,'stylist-capped','cancelled','{}'::jsonb)`,[owner,customer]);
  await db.query(`insert into public.studioflow_payment_orders
    (booking_id,order_id,payment_id,amount_paise,currency,status,verified_at,refund_attempts)
    values ('20000000-0000-4000-8000-0000000000c1','order_capped','pay_capped',5000,'INR','refund_failed',now(),5)`);
  await db.exec("set role service_role; select set_config('request.jwt.claim.role','service_role',false)");
  const cappedClaim = await q(`select * from public.studioflow_claim_refunds(50)`);
  assert.ok(!cappedClaim.some((item)=>item.order_id==='order_capped'),
    'a refund at the attempt cap is no longer auto-claimed');
  const [beforeFail] = await q(`select refund_attempts from public.studioflow_payment_orders where order_id='order_worker'`);
  await db.query(`select public.studioflow_note_refund_worker_failure('order_worker','provider rejected')`);
  const [afterFail] = await q(`select status,refund_attempts from public.studioflow_payment_orders where order_id='order_worker'`);
  assert.equal(afterFail.status,'refund_failed','a worker failure stays retryable until capped');
  assert.equal(Number(afterFail.refund_attempts),Number(beforeFail.refund_attempts)+1,
    'a worker failure increments the retry budget');
  console.log('PASS: claim_refunds caps exhausted retries and the worker-failure RPC counts attempts.');

  await db.exec("reset role; reset request.jwt.claim.role");
  const privileges = await q(`
    select
      has_table_privilege('anon','public.studioflow_payment_attempts','select') as anon_attempt_read,
      has_table_privilege('authenticated','public.studioflow_payment_attempts','select') as auth_attempt_read,
      has_table_privilege('service_role','public.studioflow_payment_attempts','select') as service_attempt_read,
      has_table_privilege('authenticated','public.studioflow_refund_events','select') as auth_refund_read
  `);
  assert.equal(privileges[0].anon_attempt_read,false);
  assert.equal(privileges[0].auth_attempt_read,false);
  assert.equal(privileges[0].service_attempt_read,true);
  assert.equal(privileges[0].auth_refund_read,false);
  const [rls] = await q(`
    select
      (select relrowsecurity from pg_class where oid='public.studioflow_payment_attempts'::regclass) as attempts_rls,
      (select relrowsecurity from pg_class where oid='public.studioflow_refund_events'::regclass) as refunds_rls
  `);
  assert.equal(rls.attempts_rls,true);
  assert.equal(rls.refunds_rls,true);

  const handler=await sql('supabase/functions/studioflow-payments/index.ts');
  assert.match(handler,/body\.event==='payment\.failed'/);
  assert.match(handler,/studioflow_record_payment_failure/);
  assert.match(handler,/studioflow_record_refund_event/);
  assert.match(handler,/studioflow_note_refund_worker_failure/,
    'the worker must record failed attempts through the retry-budget RPC');
  assert.match(handler,/refund_attempts:0/,
    'an explicit refundBooking requeue must reset the automatic retry budget');
  assert.match(handler,/agedRefundExhausted/,
    'payment health must surface cap-exhausted refunds for manual intervention');
  assert.match(handler,/X-Refund-Idempotency/);
  assert.match(handler,/payments\/qr_codes\//,
    'the scheduled worker must reconcile QR-code payments through the QR payments endpoint');
  assert.match(handler,/studioflow_settle_payment/,
    'QR reconciliations must use the same row-locked settlement RPC');
  assert.match(handler,/range\(offset,offset\+batchSize-1\)/,
    'stale-order reconciliation must rotate pages rather than starving records after the first batch');
  assert.match(handler,/lookupFailed/,
    'provider lookup failures must be visible in the worker response');
  assert.match(handler,/return respond\(\{error:'Payment service could not complete the request\. Check payment status before retrying\.'\},\s*503\)/);
  console.log('PASS: ledger tables are RLS-protected, browser roles have no read access, and Edge webhook wiring uses the new RPCs.');

  // Reproduce the existing payment-attempt table seen by Supabase Preview.
  await db.exec('alter table public.studioflow_payment_attempts drop column recorded_at');
  await db.exec(await sql('supabase/migrations/20261128195000_studioflow_payment_attempts_refund_ledger.sql'));
  await db.exec("set role service_role; select set_config('request.jwt.claim.role','service_role',false)");
  const [legacyAttempt] = await q(`select recorded_at from public.studioflow_payment_attempts where payment_id='pay_failed'`);
  assert.equal(legacyAttempt.recorded_at,null,'the legacy row retains an unknown recording time');
  await failure('pay_after_upgrade');
  const [newAttempt] = await q(`select recorded_at from public.studioflow_payment_attempts where payment_id='pay_after_upgrade'`);
  assert.ok(newAttempt.recorded_at,'attempts inserted after the migration get a recording time');
  console.log('PASS: the migration upgrades an existing payment-attempt ledger without losing historical rows.');
} finally {
  await db.close();
}
