import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';

const { db } = await createOfflineMigratedDb({ includeSubscriptions: true });
const id = index => 'bcc00000-0000-4000-8000-' + String(index).padStart(12, '0');
const owner = id(1), buyer = id(2), other = id(3), outsider = id(4);
const rows = async (sql, values = []) => (await db.query(sql, values)).rows;
const scalar = async (sql, values = []) => (await rows(sql, values))[0]?.value;

async function actor(uid, role = 'authenticated') {
  await db.exec('reset role');
  await rows("select set_config('request.jwt.claim.sub',$1,false)", [uid ?? '']);
  await db.exec('set role ' + role);
}

const publish = (uid, slug) => rows(`
  insert into public.studioflow_websites(owner_id,slug,content,published_at)
  values($1,$2,'{"services":[{"id":"cut","name":"Cut","price":300,"durationMinutes":30},{"id":"wash","name":"Wash","price":200,"durationMinutes":30}]}',now()-interval '1 hour')
`, [uid, slug]);
const product = (name, kind, count = 2, days = 60, existing = null) => scalar(`
  select to_jsonb(public.studioflow_save_salon_product($1,$2,$3,45000,$4,$5,'cut',true)) as value
`, [existing, kind, name, count, days]);
const purchase = (uuid, product = null, amount = 45000, channel = 'venue', slug = 'commerce-test') => scalar(`
  select to_jsonb(public.studioflow_request_salon_purchase($1,$2,$3,$4,$5)) as value
`, [uuid, slug, product, amount, channel]);
const venue = (sale, method = 'upi') =>
  scalar('select to_jsonb(public.studioflow_record_salon_venue_payment($1,$2)) as value', [sale, method]);
const redeem = (booking, sale = null) =>
  scalar('select public.studioflow_redeem_salon_purchase($1,$2) as value', [booking, sale]);
const available = (sale, field) =>
  scalar(`select ${field} as value from public.studioflow_salon_purchases where id=$1`, [sale]);
const onlineOrder = (sale, customer, create = false) =>
  scalar("select public.studioflow_salon_online_order($1,$2,'test',$3) as value", [sale, customer, create]);
const capture = (order, payment, amount, currency = 'INR') =>
  scalar("select public.studioflow_capture_salon_online_payment($1,$2,$3,$4,'test') as value", [order, payment, amount, currency]);

const booking = (bookingId, customer, seller = owner, price = 300, paid = 0, services = ['cut'], status = 'confirmed') =>
  rows(`
    insert into public.studioflow_bookings(id, owner_id, customer_id, stylist_id, starts_at, ends_at, status, payload,
      paid_amount, remaining_amount, total_amount, hold_expires_at)
    values ($1,$2,$3,$1::uuid::text,
      case when $7::text='pending' then now()+interval '1 hour' else now()-interval '2 hours' end,
      case when $7::text='pending' then now()+interval '2 hours' else now()-interval '1 hour' end,
      $7,jsonb_build_object('serviceId', ($6::jsonb)->>0, 'serviceIds',$6::jsonb,'servicePrice',$4::numeric,
        'amountPaid',$5::numeric,'clientName','Test Customer','clientPhone','9876543210'),
      $5::numeric,$4::numeric-$5::numeric,$4::numeric,case when $7::text='pending' then now()+interval '5 minutes' end)
  `, [bookingId, seller, customer, price, paid, JSON.stringify(services), status]);

try {
  for (const migration of [
    '20261204121000_nexora_plan_access.sql',
    '20261204123000_marketplace_booking_accounting.sql',
    '20261204125000_nexora_marketplace_checkout_origin.sql',
    '20261208180000_marketplace_route_preparation.sql',
    '20261211000100_customer_booking_optional_receipt_email.sql',
    '20261212000200_studioflow_salon_commerce.sql',
  ]) await db.exec(readFileSync('supabase/migrations/' + migration, 'utf8'));

  await rows('insert into auth.users(id) values ($1),($2),($3),($4)', [owner, buyer, other, outsider]);
  await rows('insert into public.studioflow_accounts(user_id) values ($1),($2)', [owner, other]);
  await publish(owner, 'commerce-test');
  await publish(other, 'commerce-other');
  await actor(owner);
  await assert.rejects(product('Hair visits', 'package'), { code: '42501' });
  await db.exec('reset role');
  await rows(`
    insert into studioflow_commercial.workspace_terms(owner_id,plan_version_id,policy_version_id,starts_at,request_key)
    select $1,p.id,q.id,now(),'commerce-suite'
    from studioflow_commercial.plan_versions p cross join studioflow_commercial.policy_versions q
    where p.plan_key='grow' and p.billing_period='annual' and q.policy_key='nexora_subscription'
    order by p.version desc,q.version desc limit 1
  `, [owner]);
  await rows(`
    insert into studioflow_commercial.route_linked_accounts(owner_id,environment,razorpay_linked_account_id,verification_status,kyc_verified,verified_at)
    values ($1,'test','acc_SalonTest','verified',true,now())
  `, [owner]);

  await actor(owner);
  const packageItem = await product('Hair visits', 'package');
  const membership = await product('Season membership', 'membership', 4, 45);
  await actor(null, 'anon');
  const catalogue = await scalar("select public.studioflow_salon_catalogue('commerce-test') as value");
  assert.equal(catalogue.products.length, 2);
  assert.equal(catalogue.ownerId, undefined);
  await assert.rejects(purchase(id(11)), { code: '42501' });
  await actor(buyer);
  await assert.rejects(purchase(id(11), packageItem.id, 1), /price or availability/);
  await assert.rejects(purchase(id(11), packageItem.id, 45000, 'venue', 'commerce-other'), /unavailable/);
  const creditA = await purchase(id(11), null, 15000);
  assert.equal((await purchase(id(11), null, 15000)).id, creditA.id);
  await assert.rejects(purchase(id(11), null, 16000), /different terms/);
  const creditB = await purchase(id(12), null, 20000);
  const bookedPackage = await purchase(id(13), packageItem.id);
  const bookedMembership = await purchase(id(14), membership.id);
  await assert.rejects(venue(creditA.id), { code: '42501' });
  await actor(other);
  await assert.rejects(venue(creditA.id), { code: '42501' });
  await actor(owner);
  await product('Updated package', 'package', 9, 90, packageItem.id);
  await venue(creditA.id);
  await venue(creditA.id);
  await venue(creditB.id, 'card');
  const packageSale = await venue(bookedPackage.id, 'cash');
  const memberSale = await venue(bookedMembership.id, 'card');
  assert.equal(packageSale.remaining_visits, 2);
  assert.equal(packageSale.name, 'Hair visits');
  assert.equal(memberSale.remaining_visits, 4);
  assert.ok(Date.parse(memberSale.expires_at) > Date.parse(memberSale.paid_at));
  console.log('PASS: purchase catalogue is plan-gated, locks the quoted terms and isolates salon-owned venue payments.');

  // Keep the new reversal and run fixtures against normal SQL tables without sending booking notifications.
  await db.exec('reset role');
  await db.exec('alter table public.studioflow_bookings disable trigger user; alter table public.studioflow_bookings enable trigger studioflow_reverse_salon_redemption');
  await booking(id(21), buyer);
  await booking(id(22), buyer, owner, 450, 50);
  await booking(id(23), buyer, owner, 300, 0, ['cut','wash']);
  await booking(id(24), buyer);
  await booking(id(25), buyer, owner, 300, 0, ['cut'], 'pending');
  await booking(id(26), buyer);
  await booking(id(27), outsider);
  await actor(owner);
  assert.equal((await redeem(id(21))).balanceMethod, 'salon_credit');
  assert.equal(await available(creditA.id, 'remaining_paise'), 0);
  assert.equal(await available(creditB.id, 'remaining_paise'), 5000);
  await redeem(id(21));
  assert.equal(await available(creditB.id, 'remaining_paise'), 5000);
  await assert.rejects(redeem(id(22)), /does not cover/);
  assert.equal(await available(creditB.id, 'remaining_paise'), 5000);
  await assert.rejects(redeem(id(22), packageSale.id), /matching/);
  await assert.rejects(redeem(id(23), packageSale.id), /single-service/);
  await assert.rejects(redeem(id(27), packageSale.id), /unexpired/);
  assert.equal((await redeem(id(24), packageSale.id)).balanceMethod, 'package');
  assert.equal(await available(packageSale.id, 'remaining_visits'), 1);
  console.log('PASS: FIFO credit applies atomically with exact paise, and visits require the right buyer, service and unpaid booking.');

  await actor(null, 'service_role');
  const confirm = (customer) =>
    scalar('select public.studioflow_prepare_salon_prepaid_checkout($1,$2,null,false) as value', [id(25), customer]);
  await assert.rejects(confirm(outsider), { code: '42501' });
  assert.equal((await confirm(buyer)).status, 'confirmed');
  assert.equal((await confirm(buyer)).amountPaid, 300);
  await db.exec('reset role');
  await rows("update public.studioflow_salon_purchases set expires_at=now()-interval '1 hour' where id=$1", [bookedMembership.id]);
  await actor(owner);
  await assert.rejects(redeem(id(26), bookedMembership.id), /unexpired/);
  await db.exec('reset role');
  await rows("update public.studioflow_bookings set status='cancelled' where id in ($1,$2,$3)", [id(21),id(24),id(25)]);
  await rows("update public.studioflow_bookings set status='cancelled' where id in ($1,$2,$3)", [id(21),id(24),id(25)]);
  await actor(buyer);
  assert.equal(await available(creditA.id, 'remaining_paise'), 15000);
  assert.equal(await available(creditB.id, 'remaining_paise'), 20000);
  assert.equal(await available(packageSale.id, 'remaining_visits'), 2);
  assert.equal(await scalar('select paid_amount::int as value from public.studioflow_bookings where id=$1', [id(21)]), 0);
  assert.equal((await rows('select * from public.studioflow_salon_redemptions where reversed_at is not null')).length, 4);
  assert.equal((await rows("select * from public.studioflow_my_salon_usage('commerce-test')")).length, 4);
  assert.equal((await rows("select * from public.studioflow_my_salon_usage('commerce-other')")).length, 0);
  await actor(outsider);
  assert.equal((await rows('select * from public.studioflow_salon_redemptions')).length, 0);
  assert.equal((await rows('select * from public.studioflow_salon_purchases')).length, 0);
  console.log('PASS: prepaid booking eligibility is buyer-scoped; expiry blocks spending and cancellation restores each allocation exactly once.');

  await actor(buyer);
  const online = await purchase(id(15), null, 85000, 'online');
  await assert.rejects(onlineOrder(online.id, buyer, true), { code: '42501' });
  await actor(null, 'service_role');
  assert.equal(await onlineOrder(online.id, outsider, true), null);
  assert.equal(await scalar("select public.studioflow_can_checkout_salon_online('commerce-test','test') as value"), true);
  assert.equal(await scalar("select public.studioflow_can_checkout_salon_online('commerce-test','live') as value"), false);
  const order = await onlineOrder(online.id, buyer, true);
  assert.equal(order.claimed, true);
  assert.equal(order.recipient, 'acc_SalonTest');
  assert.equal((await onlineOrder(online.id, buyer, true)).claimed, false);
  await scalar("select public.studioflow_bind_salon_online_order($1,'order_Test123',$2,85000,'test') as value", [online.id, order.receipt]);
  await assert.rejects(capture('order_Test123', 'pay_Test123', 45000), /does not match/);
  await assert.rejects(capture('order_Test123', 'pay_Test123', 85000, 'USD'), /does not match/);
  assert.equal(await capture('order_Test123', 'pay_Test123', 85000), true);
  assert.equal(await capture('order_Test123', 'pay_Test123', 85000), true);
  await actor(owner);
  assert.equal(await available(online.id, 'environment'), 'test');
  await assert.rejects(redeem(id(22)), /does not cover/);
  await actor(null, 'service_role');
  assert.equal(await scalar("select public.studioflow_mark_salon_purchase_refund('order_Test123','pay_Test123') as value"), true);
  assert.equal(await capture('order_Test123', 'pay_Test123', 85000), true);
  await actor(buyer);
  assert.equal(await available(online.id, 'status'), 'refund_review');
  await actor(null, 'anon');
  await assert.rejects(capture('order_Test123', 'pay_Test123', 85000), { code: '42501' });
  console.log('PASS: verified salon linking, checkout ownership, exact INR capture, duplicate handling, test-credit isolation and refund review.');
} finally {
  await db.close();
}
