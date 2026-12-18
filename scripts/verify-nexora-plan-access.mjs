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
    '20261204124000_nexora_promotion_action_access.sql',
    '20261204125100_nexora_payroll_action_access.sql',
    '20261218131726_studioflow_owner_expense_records.sql',
  ]) await db.exec(readFileSync(`supabase/migrations/${migration}`, 'utf8'));

  for (const [plan, maximum, unlimited] of [
    ['free', 0, false], ['lite', 3, false], ['grow', 7, false],
    ['standard', 14, false], ['premium', 2147483647, true],
  ]) {
    const { rows: [{ access }] } = await db.query('select studioflow_commercial.plan_access($1) as access', [plan]);
    assert.deepEqual(access.staff, { maximum, unlimited });
    assert.equal(Object.keys(access.features).length, 27);
    assert.equal(access.features.expenses, ['grow', 'standard', 'premium'].includes(plan) ? 'included' : null);
  }
  await db.query('insert into auth.users(id) values ($1), ($2)', [owner, staff]);
  await db.query('insert into public.studioflow_accounts(user_id) values ($1) on conflict do nothing', [owner]);
  const payrollSalon = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  await db.query('insert into public.salons(id,organization_id) values ($1,$1)', [payrollSalon]);
  await db.query("insert into public.organization_members(organization_id,user_id,role,status) values ($1,$2,'owner','active')", [payrollSalon, owner]);
  const addPayrollRun = () => db.query(`
    insert into public.staff_payout_runs(salon_id,period_start,period_end)
    values ($1,'2026-11-01','2026-11-30')
  `, [payrollSalon]);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [staff]);
  await assert.rejects(addPayrollRun(), /PAYROLL_WORKSPACE_ACCESS_DENIED/);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
  await assert.rejects(addPayrollRun(), /PLAN_FEATURE_UNAVAILABLE.*payroll/);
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
  await addPayrollRun();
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
  for (const [plan, period, expected] of [
    ['free', 'legacy', false], ['lite', 'annual', false], ['grow', 'annual', true],
    ['standard', 'annual', true], ['premium', 'annual', true], ['standard', 'trial', true],
  ]) {
    const { rows: [{ id: member }] } = await db.query('insert into auth.users(id) values (gen_random_uuid()) returning id');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [member]);
    await db.query('insert into public.studioflow_accounts(user_id) values ($1) on conflict do nothing', [member]);
    if (plan !== 'free') await db.query(`
      insert into studioflow_commercial.workspace_terms(owner_id, plan_version_id, policy_version_id, starts_at, request_key)
      select $1,p.id,q.id,now(),'promotion-plan-test'
      from studioflow_commercial.plan_versions p cross join studioflow_commercial.policy_versions q
      where p.plan_key=$2 and p.billing_period=$3 and q.policy_key='nexora_subscription'
      order by q.version desc limit 1
    `, [member, plan, period]);
    const { rows: [{ rate }] } = await db.query(
      "select studioflow_commercial.effective_entitlements($1)->>'commission_bps' as rate", [member],
    );
    assert.equal(rate, '0');
    await db.exec('set role authenticated');
    const { rows: [{ expensesAllowed }] } = await db.query('select public.studioflow_owner_has_expense_access() as "expensesAllowed"');
    assert.equal(expensesAllowed, expected, `${plan}/${period}/expenses`);
    for (const feature of ['ai-offer','ai-poster','unknown']) {
      const { rows: [{ allowed }] } = await db.query('select public.studioflow_can_generate_promotion($1) as allowed', [feature]);
      assert.equal(allowed, expected && feature !== 'unknown', `${plan}/${period}/${feature}`);
    }
    await db.exec('reset role');
  }
} finally {
  await db.close();
}
console.log('PASS: tier access levels, staff seat caps, and server-side staff and feature denial.');
