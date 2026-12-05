// Category 2 pass 4 regression coverage: consumed reward voucher + earned
// referral bonus reversal on cancellation / refund.
//
// Runs against the full offline migrated catalog (real reward_claims,
// coupon_holds, referrals, bookings, payment_orders and the released
// consume_booking_coupon trigger) plus the new reversal migration. Only the
// triggers under test are enabled so seeding/status transitions are deterministic.
import assert from 'node:assert/strict';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';

const { db } = await createOfflineMigratedDb();
await db.exec('alter role service_role bypassrls');

const OWNER = '12000000-0000-4000-8000-000000000001';
const CUSTOMER = '12000000-0000-4000-8000-000000000002';
const INVITER = '12000000-0000-4000-8000-000000000003';
const booking = (n) => `12000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
const claim = (n) => `12000000-0000-4000-8000-0000000002${String(n).padStart(2, '0')}`;

const q = async (sql, params = []) => (await db.query(sql, params)).rows;
let checks = 0;
const ok = (label) => { checks += 1; console.log(`PASS: ${label}`); };

// Seed as the superuser; isolate the triggers under test so the branch/web/
// template/push guards do not interfere with direct status transitions.
await db.exec('reset role');
for (const [id, email] of [[OWNER, 'owner@reversal.test'], [CUSTOMER, 'customer@reversal.test'], [INVITER, 'inviter@reversal.test']]) {
  await db.query(
    `insert into auth.users(id,email,raw_user_meta_data,raw_app_meta_data,is_anonymous)
     values($1,$2,'{}'::jsonb,'{}'::jsonb,false)`, [id, email]);
}
await db.query(`insert into public.studioflow_accounts(user_id,template_id,draft,revision) values($1,'beauty_parlour','{}'::jsonb,1)`, [OWNER]);
await db.exec(`
  alter table public.studioflow_bookings disable trigger user;
  alter table public.studioflow_bookings enable trigger studioflow_consume_booking_coupon;
  alter table public.studioflow_bookings enable trigger studioflow_release_rewards_on_cancel;
  alter table public.studioflow_payment_orders disable trigger user;
  alter table public.studioflow_payment_orders enable trigger studioflow_release_rewards_on_refund;
`);

const seedBooking = async (id, status = 'pending') => {
  await db.query(
    `insert into public.studioflow_bookings(id,owner_id,customer_id,stylist_id,status,starts_at,ends_at,hold_expires_at,payload)
     values($1,$2,$3,$4,$5,now()+interval '1 day',now()+interval '1 day 1 hour',now()+interval '15 minutes',
       jsonb_build_object('servicePrice',1000,'amountPaid',250,'clientName','Reversal Customer'))`,
    [id, OWNER, CUSTOMER, 'sty-' + id.slice(-2), status]);
};
const seedOrder = async (id, orderId, status = 'captured') => {
  await db.query(
    `insert into public.studioflow_payment_orders(booking_id,order_id,payment_id,amount_paise,currency,status,verified_at)
     values($1,$2,$3,25000,'INR',$4,now())`, [id, orderId, 'pay_' + orderId, status]);
};
const seedVoucher = async (claimId, bookingId, code) => {
  await db.query(
    `insert into public.studioflow_customer_reward_claims
       (id,customer_id,owner_id,reward_id,reward_title,reward_terms,points_spent,coupon_code,request_id,status)
     values($1,$2,$3,'reward-1','₹100 Off','{"rewardType":"flat_discount","discountValue":100}'::jsonb,200,$4,gen_random_uuid(),'active')`,
    [claimId, CUSTOMER, OWNER, code]);
  await db.query(`insert into studioflow_private.coupon_holds(claim_id,booking_id) values($1,$2)`, [claimId, bookingId]);
};
const setStatus = (id, status) => db.query(`update public.studioflow_bookings set status=$2 where id=$1`, [id, status]);
const setOrderStatus = (orderId, status) => db.query(`update public.studioflow_payment_orders set status=$2 where order_id=$1`, [orderId, status]);
const claimStatus = async (claimId) => (await q(`select status, used_at from public.studioflow_customer_reward_claims where id=$1`, [claimId]))[0];
const holdCount = async (bookingId) => Number((await q(`select count(*)::int as n from studioflow_private.coupon_holds where booking_id=$1`, [bookingId]))[0].n);

// --- 1. consumption then cancellation restores the voucher ------------------
await seedBooking(booking(1));
await seedVoucher(claim(1), booking(1), 'NX-REVERSAL-01');
await setStatus(booking(1), 'confirmed');
assert.equal((await claimStatus(claim(1))).status, 'used', 'confirmation consumes the held voucher');
assert.ok((await claimStatus(claim(1))).used_at, 'consumption stamps used_at');
await setStatus(booking(1), 'cancelled');
let restored = await claimStatus(claim(1));
assert.equal(restored.status, 'active', 'cancellation restores the consumed voucher to active');
assert.equal(restored.used_at, null, 'cancellation clears used_at');
assert.equal(await holdCount(booking(1)), 0, 'cancellation releases the coupon reservation');
ok('a cancelled booking restores its consumed voucher and releases the hold.');

// --- 2. a restored voucher can be reserved and consumed again ---------------
await seedBooking(booking(2));
await db.query(`insert into studioflow_private.coupon_holds(claim_id,booking_id) values($1,$2)`, [claim(1), booking(2)]);
await setStatus(booking(2), 'confirmed');
assert.equal((await claimStatus(claim(1))).status, 'used', 'the restored voucher is reusable on a new booking');
await setStatus(booking(2), 'cancelled');
assert.equal((await claimStatus(claim(1))).status, 'active', 'the reused voucher reverses again on cancellation');
ok('a restored voucher is reusable and reverses again (no permanent burn, no double spend).');

// --- 3. full refund of a cancelled booking keeps the voucher restored -------
await seedBooking(booking(3));
await seedVoucher(claim(3), booking(3), 'NX-REVERSAL-03');
await seedOrder(booking(3), 'order_rev_3', 'captured');
await setStatus(booking(3), 'confirmed');
await setStatus(booking(3), 'cancelled');
await setOrderStatus('order_rev_3', 'refund_required');
await setOrderStatus('order_rev_3', 'refunded');
assert.equal((await claimStatus(claim(3))).status, 'active', 'refund of a cancelled booking leaves the voucher active');
assert.equal(await holdCount(booking(3)), 0);
ok('a full refund after cancellation keeps the voucher restored (idempotent).');

// --- 4. provider refund of a STILL-LIVE booking never frees the voucher -----
await seedBooking(booking(4));
await seedVoucher(claim(4), booking(4), 'NX-REVERSAL-04');
await seedOrder(booking(4), 'order_rev_4', 'captured');
await setStatus(booking(4), 'confirmed');
await setOrderStatus('order_rev_4', 'refunded'); // booking still confirmed
assert.equal((await claimStatus(claim(4))).status, 'used', 'a live confirmed booking keeps its voucher used (no double use)');
assert.equal(await holdCount(booking(4)), 1, 'the live booking keeps its reservation');
await setStatus(booking(4), 'cancelled');
assert.equal((await claimStatus(claim(4))).status, 'active', 'cancelling the live booking then restores the voucher');
ok('a provider refund of a live booking cannot free a voucher for double use; cancellation restores it.');

// --- 5. refund of a COMPLETED booking restores the voucher ------------------
await seedBooking(booking(5));
await seedVoucher(claim(5), booking(5), 'NX-REVERSAL-05');
await seedOrder(booking(5), 'order_rev_5', 'captured');
await setStatus(booking(5), 'confirmed');
await db.query(`update public.studioflow_bookings set starts_at=now()-interval '2 hours', ends_at=now()-interval '1 hour' where id=$1`, [booking(5)]);
await setStatus(booking(5), 'completed');
assert.equal((await claimStatus(claim(5))).status, 'used');
await setOrderStatus('order_rev_5', 'refunded');
assert.equal((await claimStatus(claim(5))).status, 'active', 'a refunded completed booking restores its voucher');
ok('a post-visit refund of a completed booking restores the consumed voucher.');

// --- 6. earned referral bonus is reversed on cancellation -------------------
await seedBooking(booking(6));
await db.query(
  `insert into public.studioflow_customer_referrals(invitee_id,inviter_id,booking_id,owner_id,points,awarded_at)
   values($1,$2,$3,$4,200,now())`, [CUSTOMER, INVITER, booking(6), OWNER]);
await setStatus(booking(6), 'confirmed');
await setStatus(booking(6), 'cancelled');
let ref = (await q(`select points, awarded_at, booking_id, owner_id from public.studioflow_customer_referrals where invitee_id=$1`, [CUSTOMER]))[0];
assert.equal(Number(ref.points), 0, 'cancellation un-awards the referral bonus');
assert.equal(ref.awarded_at, null);
assert.equal(ref.booking_id, null);
assert.equal(ref.owner_id, null);
ok('a cancelled visit reverses the earned referral bonus (constraint-safe un-award).');

// --- 7. referral bonus reversed on refund of a completed booking ------------
await seedBooking(booking(7));
await seedOrder(booking(7), 'order_rev_7', 'captured');
// Re-award the same invitee's referral on a new completed visit (one row per
// invitee), then prove a refund reverses it again.
await db.query(
  `update public.studioflow_customer_referrals set booking_id=$2, owner_id=$3, points=200, awarded_at=now()
   where invitee_id=$1`, [CUSTOMER, booking(7), OWNER]);
await setStatus(booking(7), 'confirmed');
await db.query(`update public.studioflow_bookings set starts_at=now()-interval '2 hours', ends_at=now()-interval '1 hour' where id=$1`, [booking(7)]);
await setStatus(booking(7), 'completed');
await setOrderStatus('order_rev_7', 'refunded');
ref = (await q(`select points, awarded_at from public.studioflow_customer_referrals where invitee_id=$1`, [CUSTOMER]))[0];
assert.equal(Number(ref.points), 0, 'a refunded completed visit un-awards the referral bonus');
assert.equal(ref.awarded_at, null);
ok('a refunded completed visit reverses the earned referral bonus.');

// --- 8. idempotency + no-coupon bookings are safe no-ops --------------------
await setStatus(booking(1), 'cancelled'); // already cancelled
await setOrderStatus('order_rev_3', 'refunded'); // already refunded
await seedBooking(booking(8));
await seedOrder(booking(8), 'order_rev_8', 'captured');
await setStatus(booking(8), 'confirmed');
await setStatus(booking(8), 'cancelled');
await setOrderStatus('order_rev_8', 'refunded');
assert.equal(await holdCount(booking(8)), 0, 'a booking with no voucher reverses cleanly');
ok('repeated cancellation/refund and no-voucher bookings are safe idempotent no-ops.');

// --- 9. Android reschedule's guarded transient cancel keeps the voucher -----
// The reschedule RPC (20261015151721) flips a confirmed booking to 'cancelled'
// and back to 'confirmed' inside ONE transaction, guarding side-effect triggers
// with studioflow.android_temporary_move='yes'. The reversal trigger must honor
// that guard: releasing on the transient cancel would delete the coupon hold,
// and the later 'confirmed' write cannot re-consume the voucher, letting the
// customer reuse it while keeping this booking's discount (double use).
await seedBooking(booking(10));
await seedVoucher(claim(10), booking(10), 'NX-REVERSAL-10');
await setStatus(booking(10), 'confirmed');
assert.equal((await claimStatus(claim(10))).status, 'used', 'confirmation consumes the voucher before the reschedule');
// Replicate the reschedule RPC's guarded transient move in a single transaction.
await db.exec(`
  begin;
  select set_config('studioflow.android_temporary_move','yes',true);
  update public.studioflow_bookings set status='cancelled' where id='${booking(10)}';
  select set_config('studioflow.android_temporary_move','no',true);
  update public.studioflow_bookings set status='confirmed' where id='${booking(10)}';
  commit;
`);
assert.equal((await claimStatus(claim(10))).status, 'used', 'a guarded reschedule keeps the voucher consumed (no double use)');
assert.ok((await claimStatus(claim(10))).used_at, 'a guarded reschedule preserves used_at');
assert.equal(await holdCount(booking(10)), 1, 'a guarded reschedule keeps the coupon reservation');
// A genuine cancellation afterwards still reverses normally.
await setStatus(booking(10), 'cancelled');
assert.equal((await claimStatus(claim(10))).status, 'active', 'a genuine cancel after a reschedule still restores the voucher');
assert.equal(await holdCount(booking(10)), 0, 'a genuine cancel after a reschedule still releases the hold');
ok('a guarded Android reschedule never frees the voucher; a later genuine cancel still reverses it.');

// --- 10. reversal trigger functions stay closed to browser roles ------------
const privs = (await q(`select
  has_function_privilege('authenticated','studioflow_private.release_booking_rewards(uuid)','execute') as auth_helper,
  has_function_privilege('anon','studioflow_private.release_rewards_on_cancel()','execute') as anon_cancel,
  has_function_privilege('authenticated','studioflow_private.release_rewards_on_refund()','execute') as auth_refund`))[0];
assert.equal(privs.auth_helper, false);
assert.equal(privs.anon_cancel, false);
assert.equal(privs.auth_refund, false);
ok('reversal helpers are revoked from browser roles (trigger-only execution).');

await db.close();
console.log(`\nAll reward/coupon reversal checks passed (${checks} groups).`);
