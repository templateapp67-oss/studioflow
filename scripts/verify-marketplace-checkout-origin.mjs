import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';

const { db } = await createOfflineMigratedDb({ includeSubscriptions: true });
const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const customer = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const query = async (sql, args = []) => (await db.query(sql, args)).rows;
const reserve = 'select public.studioflow_marketplace_book($1,$2,$3,$4,$5,$6,$7,$8,$9) as booking';
const regular = 'select public.studioflow_android_book($1,$2,$3,$4,$5,$6,$7,$8,$9) as booking';
const loginAs = (id) => query("select set_config('request.jwt.claim.sub',$1,false)", [id]);

try {
  for (const filename of [
    '20261203111354_studioflow_free_forever_plan_fallback.sql',
    '20261204120000_marketplace_partner_applications.sql',
    '20261204123000_marketplace_booking_accounting.sql',
    '20261204125000_nexora_marketplace_checkout_origin.sql',
  ]) await db.exec(readFileSync(`supabase/migrations/${filename}`, 'utf8'));

  await query('insert into auth.users(id,email) values ($1,$3),($2,$4)', [owner, customer, 'owner@example.invalid', 'customer@example.invalid']);
  await loginAs(owner);
  const operatingHours = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day => ({ day, enabled: true, fromTime: '09:00', toTime: '18:00' }));
  const content = {
    profile: { businessName: 'Marketplace fixture', operatingHours },
    services: [{ id: 'haircut', name: 'Haircut', category: 'Hair', description: '', price: 1000, durationMinutes: 30 }],
    stylists: [{ id: 'one', name: 'Staff', status: 'Available', assignedServices: ['haircut'], schedule: operatingHours }],
    extras: { bookingLeadHours: 0 },
  };
  await query('insert into public.studioflow_accounts(user_id,draft) values ($1,$2) on conflict (user_id) do update set draft=excluded.draft', [owner, content]);
  await query('insert into public.studioflow_websites(owner_id,slug,content) values ($1,$2,$3)', [owner, 'marketplace-fixture', content]);
  await query('update public.branches set operating_hours=$2 where site_id=$1', [owner, JSON.stringify(operatingHours)]);
  await query(`
    insert into studioflow_commercial.workspace_terms(owner_id,plan_version_id,policy_version_id,starts_at,request_key)
    select $1,p.id,q.id,now()-interval '1 day','origin-fixture'
    from studioflow_commercial.plan_versions p cross join studioflow_commercial.policy_versions q
    where p.plan_key='marketplace_partner' and q.policy_key='nexora_subscription' limit 1
  `, [owner]);
  await loginAs(customer);
  const [{ day }] = await query("select ((now() at time zone 'Asia/Kolkata')::date + 2)::text as day");
  const args = (time) => ['marketplace-fixture','["haircut"]',day,time,'one','Test Customer','9876543210','',crypto.randomUUID()];
  const directArgs = args('10:00');
  const marketArgs = args('11:00');
  await db.exec('set role authenticated');
  const [{ booking: direct }] = await query(regular, directArgs);
  assert.equal((await query(reserve, directArgs))[0].booking.id, direct.id);
  const [{ booking: market }] = await query(reserve, marketArgs);
  assert.equal((await query(reserve, marketArgs))[0].booking.id, market.id);
  await assert.rejects(query('select public.studioflow_attribute_marketplace_checkout($1)', [market.id]), { code: '42501' });
  await db.exec('reset role');

  assert.deepEqual(await query('select booking_id,service_paise::int as amount from studioflow_commercial.marketplace_reservations'), [
    { booking_id: market.id, amount: 100000 },
  ]);
  await db.exec('set role service_role');
  const attribute = (id) => query('select public.studioflow_attribute_marketplace_checkout($1) as attributed', [id]);
  assert.deepEqual(await attribute(direct.id), [{ attributed: false }]);
  await assert.rejects(attribute(market.id), /does not match the reservation/);
  await query("select public.studioflow_prepare_web_checkout($1,$2,'customer@example.invalid','online',false)", [market.id, customer]);
  await query("select public.studioflow_register_web_advance_payment($1,'order_marketplacefixture',25000)", [market.id]);
  assert.deepEqual(await attribute(market.id), [{ attributed: true }]);
  assert.deepEqual(await attribute(market.id), [{ attributed: true }]);
  await db.exec('reset role');
  assert.deepEqual(await query('select platform_advance_paise::int as fee,owner_advance_paise::int as owner from studioflow_commercial.booking_snapshots'), [
    { fee: 10000, owner: 15000 },
  ]);
  // Only a completed booking with a verified advance can accrue commission.
  const accrue = () => query('select public.studioflow_accrue_marketplace_commissions(10) as posted');
  assert.deepEqual(await accrue(), [{ posted: 0 }]);
  await query("select public.studioflow_settle_payment('order_marketplacefixture','pay_marketplacefixture',25000)");
  assert.deepEqual(await accrue(), [{ posted: 0 }]);
  await query("update public.studioflow_bookings set status='completed' where id=$1", [market.id]);
  assert.deepEqual(await accrue(), [{ posted: 1 }]);
  assert.deepEqual(await accrue(), [{ posted: 0 }]);
  await query("select set_config('request.jwt.claim.role','service_role',false)");
  await db.exec('set role service_role');
  await query(`
    select public.studioflow_record_refund_event(
      'order_marketplacefixture','pay_marketplacefixture','rfnd_marketplacefixture',20000,'processed',null
    )
  `);
  const reverse = () => query('select public.studioflow_reconcile_marketplace_service_refunds(10) as reversed');
  assert.deepEqual(await reverse(), [{ reversed: 1 }]);
  assert.deepEqual(await reverse(), [{ reversed: 0 }]);
  await db.exec('reset role');
  assert.deepEqual(await query(`
    select entry_kind,amount_paise::int as amount from studioflow_commercial.earnings_entries order by entry_kind
  `), [{ entry_kind: 'allocation', amount: 10000 }, { entry_kind: 'reversal', amount: 2000 }]);
} finally {
  await db.close();
}
console.log('PASS: actual marketplace reservation, direct replay isolation, service-only attribution, canonical price and idempotent 10% split.');
