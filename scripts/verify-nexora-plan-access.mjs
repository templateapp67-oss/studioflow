import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';

const { db } = await createOfflineMigratedDb({ includeSubscriptions: true });
const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const staff = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
try {
  for (const migration of [
    '20261203111354_studioflow_free_forever_plan_fallback.sql',
    '20261204121000_nexora_plan_access.sql',
  ]) await db.exec(readFileSync(`supabase/migrations/${migration}`, 'utf8'));

  for (const [plan, maximum, unlimited] of [
    ['free', 0, false], ['lite', 3, false], ['grow', 7, false],
    ['standard', 14, false], ['premium', 2147483647, true],
  ]) {
    const { rows: [{ access }] } = await db.query('select studioflow_commercial.plan_access($1) as access', [plan]);
    assert.deepEqual(access.staff, { maximum, unlimited });
    assert.equal(Object.keys(access.features).length, 26);
  }
  await db.query('insert into auth.users(id) values ($1), ($2)', [owner, staff]);
  await db.query('insert into public.studioflow_accounts(user_id) values ($1) on conflict do nothing', [owner]);
  await assert.rejects(db.query('select studioflow_commercial.assert_plan_feature($1,$2)', [owner, 'inventory']), /PLAN_FEATURE_UNAVAILABLE/);
  await assert.rejects(db.query(`
    insert into public.studioflow_staff_members(owner_id, user_id, staff_id)
    values ($1, $2, 'staff-1')
  `, [owner, staff]), /STAFF_QUOTA_REACHED/);

  await db.query(`
    insert into studioflow_commercial.workspace_terms(owner_id,plan_version_id,policy_version_id,starts_at,request_key)
    select $1, p.id, q.id, now(), 'paid-test'
    from studioflow_commercial.plan_versions p
    cross join studioflow_commercial.policy_versions q
    where p.plan_key = 'grow' and p.billing_period = 'annual' and q.policy_key = 'nexora_subscription'
    order by q.version desc limit 1
  `, [owner]);
  await db.query('select studioflow_commercial.assert_plan_feature($1,$2)', [owner, 'inventory']);
  await assert.rejects(db.query('select studioflow_commercial.assert_plan_feature($1,$2)', [owner, 'branches']), /PLAN_FEATURE_UNAVAILABLE/);
  await db.query(`
    insert into public.studioflow_staff_members(owner_id, user_id, staff_id)
    values ($1, $2, 'staff-1')
  `, [owner, staff]);
  const { rows: additionalStaff } = await db.query(`
    insert into auth.users(id) select gen_random_uuid() from generate_series(1, 7)
    returning id
  `);
  for (const [index, member] of additionalStaff.entries()) {
    const add = () => db.query(`
      insert into public.studioflow_staff_members(owner_id,user_id,staff_id)
      values ($1,$2,$3)
    `, [owner, member.id, `new-staff-${index}`]);
    if (index < 6) await add();
    else await assert.rejects(add(), /STAFF_QUOTA_REACHED/);
  }
} finally {
  await db.close();
}
console.log('PASS: tier access levels, staff seat caps, and server-side staff and feature denial.');
