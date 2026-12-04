import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';

const { db } = await createOfflineMigratedDb({ includeSubscriptions: true });
const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const booking = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const query = async (sql, params = []) => (await db.query(sql, params)).rows;
const attribute = () => query(
  "select public.studioflow_attribute_marketplace_booking($1,'marketplace-fixture',100000,100000) as booking",
  [booking],
);
try {
  for (const file of [
    '20261203111354_studioflow_free_forever_plan_fallback.sql',
    '20261204120000_marketplace_partner_applications.sql',
    '20261204121000_nexora_plan_access.sql',
    '20261204122000_nexora_action_guards.sql',
    '20261204123000_marketplace_booking_accounting.sql',
    '20261204124000_nexora_promotion_action_access.sql',
  ]) await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));

  await query('insert into auth.users(id) values ($1)', [owner]);
  await query('insert into public.studioflow_accounts(user_id) values ($1) on conflict do nothing', [owner]);
  assert.ok((await query("select 1 from public.branches where site_id=$1 and is_active", [owner])).length);
  await assert.rejects(query("insert into public.branches(site_id,name) values ($1,'Second')", [owner]), /PLAN_FEATURE_UNAVAILABLE/);
  await assert.rejects(query('insert into studioflow_private.retention_settings(owner_id,birthday_enabled) values ($1,true)', [owner]), /PLAN_FEATURE_UNAVAILABLE/);

  await db.exec('alter table public.studioflow_bookings disable trigger studioflow_booking_branch_guard');
  await assert.rejects(query(`
    insert into public.studioflow_bookings(owner_id,stylist_id,starts_at,ends_at,status,payload)
    values ($1,'fixture',now(),now()+interval '1 hour','confirmed','{"origin":"owner_pos"}')
  `, [owner]), /PLAN_FEATURE_UNAVAILABLE.*pos/);
  await query(`insert into public.studioflow_bookings(id, owner_id, stylist_id, starts_at, ends_at, status, payload)
    values ($1,$2,'fixture',now()-interval '2 days',now()-interval '2 days'+interval '1 hour','confirmed','{}')`, [booking, owner]);
  await db.exec('alter table public.studioflow_bookings enable trigger studioflow_booking_branch_guard');

  await db.exec('set role authenticated');
  await assert.rejects(attribute(), { code: '42501' });
  await db.exec('reset role');
  await assert.rejects(attribute());

  await query(`insert into studioflow_commercial.workspace_terms
      (owner_id,plan_version_id,policy_version_id,starts_at,request_key)
    select $1,p.id,q.id,now()-interval '1 day','marketplace-test'
    from studioflow_commercial.plan_versions p cross join studioflow_commercial.policy_versions q
    where p.plan_key='marketplace_partner' and q.policy_key='nexora_subscription'
    order by q.version desc limit 1`, [owner]);
  await query(`insert into public.studioflow_payment_orders
    (booking_id,order_id,payment_id,amount_paise,status,verified_at)
    values ($1,'order_marketplace','pay_marketplace',25000,'captured',now())`, [booking]);
  await db.exec('set role service_role');
  assert.deepEqual(await attribute(), [{ booking }]);
  assert.deepEqual(await attribute(), [{ booking }]);
  const post = () => query('select public.studioflow_post_marketplace_commission($1)::integer as fee', [booking]);
  await assert.rejects(post(), /NOT_COMPLETED/);
  await db.exec('reset role');
  await query("update public.studioflow_bookings set status='completed' where id=$1", [booking]);
  await db.exec('set role service_role');
  const accrue = () => query('select public.studioflow_accrue_marketplace_commissions(10) as processed');
  assert.deepEqual(await accrue(), [{ processed: 1 }]);
  assert.deepEqual(await accrue(), [{ processed: 0 }]);
  assert.deepEqual(await post(), [{ fee: 10000 }]);
  await db.exec('reset role');
  await query(`insert into public.studioflow_refund_events
    (provider_refund_id,order_id,payment_id,amount_paise,status)
    values ('rfnd_marketplace','order_marketplace','pay_marketplace',20000,'processed')`);
  await db.exec('set role service_role');
  const reverse = (amount) => query(
    "select public.studioflow_reverse_marketplace_commission('rfnd_marketplace',$1)::integer as reversal",
    [amount],
  );
  const reconcile = () => query('select public.studioflow_reconcile_marketplace_service_refunds(10) as processed');
  assert.deepEqual(await reconcile(), [{ processed: 1 }]);
  assert.deepEqual(await reconcile(), [{ processed: 0 }]);
  assert.deepEqual(await reverse(20000), [{ reversal: 2000 }]);
  await assert.rejects(reverse(19999), /ATTRIBUTION_CONFLICT/);
  await db.exec('reset role');
  assert.deepEqual(await query(`select entry_kind, amount_paise::integer as amount
    from studioflow_commercial.earnings_entries where booking_id=$1 order by entry_kind`, [booking]), [
    { entry_kind: 'allocation', amount: 10000 },
    { entry_kind: 'reversal', amount: 2000 },
  ]);
  // A fully captured service-only booking can reverse the entire fee.
  // A mixed booking must wait for a verified service-line breakdown.
  for (const [suffix, service, expectedFee, explicitServiceRefund, expectedReversal] of [
    ['full', 100000, 10000, null, 10000],
    ['mixed', 80000, 8000, 6000, 600],
  ]) {
    await db.exec('alter table public.studioflow_bookings disable trigger studioflow_booking_branch_guard');
    const { id } = (await query(`
      insert into public.studioflow_bookings(owner_id, stylist_id, starts_at, ends_at, status, payload)
      values ($1,$2,now()-interval '2 days',now()-interval '2 days'+interval '1 hour','confirmed','{}')
      returning id
    `, [owner, suffix]))[0];
    await db.exec('alter table public.studioflow_bookings enable trigger studioflow_booking_branch_guard');
    const order = `order_${suffix}`;
    const payment = `pay_${suffix}`;
    const refund = `rfnd_${suffix}`;
    await query(`
      insert into public.studioflow_payment_orders(booking_id,order_id,payment_id,amount_paise,status,verified_at)
      values ($1,$2,$3,100000,'captured',now())
    `, [id, order, payment]);
    await query('select public.studioflow_attribute_marketplace_booking($1,$2,$3,100000)', [id, suffix, service]);
    await query("update public.studioflow_bookings set status='completed' where id=$1", [id]);
    assert.deepEqual(await query('select public.studioflow_post_marketplace_commission($1)::integer as fee', [id]), [{ fee: expectedFee }]);
    await query(`
      insert into public.studioflow_refund_events(provider_refund_id,order_id,payment_id,amount_paise,status)
      values ($1,$2,$3,$4,'processed')
    `, [refund, order, payment, explicitServiceRefund === null ? 100000 : 10000]);
    const expectedAutomatic = explicitServiceRefund === null ? 1 : 0;
    assert.deepEqual(await reconcile(), [{ processed: expectedAutomatic }]);
    if (explicitServiceRefund !== null) {
      await assert.rejects(query('select public.studioflow_reverse_marketplace_commission($1,10001)', [refund]), /INVALID_MARKETPLACE_SERVICE_REFUND/);
      assert.deepEqual(
        await query('select public.studioflow_reverse_marketplace_commission($1,$2)::integer as reversal', [refund, explicitServiceRefund]),
        [{ reversal: expectedReversal }],
      );
    }
    assert.deepEqual(await query(`
      select amount_paise::integer as reversal from studioflow_commercial.earnings_entries
      where booking_id=$1 and provider_refund_id=$2
    `, [id, refund]), [{ reversal: expectedReversal }]);
  }
} finally {
  await db.close();
}
console.log('PASS: branch and retention denial, marketplace provenance, completion and capture gates, commission and refund replay.');
