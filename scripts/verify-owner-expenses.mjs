import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';

const { db } = await createOfflineMigratedDb({ includeSubscriptions: true });
const rows = async (sql, args = []) => (await db.query(sql, args)).rows;
const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const staff = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const branch = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const otherBranch = 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb';
const expenseTable = 'public.studioflow_expenses';

async function as(user, role = 'authenticated') {
  await db.exec('reset role');
  await rows("select set_config('request.jwt.claim.sub', $1, false)", [user ?? '']);
  await db.exec(role === 'anon' ? 'set role anon' : 'set role authenticated');
}

async function plan(user, key, period = 'annual') {
  await db.exec('reset role');
  const terms = await rows(`
    insert into studioflow_commercial.workspace_terms(owner_id, plan_version_id, policy_version_id, starts_at, request_key)
    select $1, p.id, q.id, clock_timestamp(), gen_random_uuid()::text
    from studioflow_commercial.plan_versions p cross join studioflow_commercial.policy_versions q
    where p.plan_key = $2 and p.billing_period = $3 and q.policy_key = 'nexora_subscription'
    order by p.version desc, q.version desc limit 1 returning id
  `, [user, key, period]);
  assert.equal(terms.length, 1, `Expected seeded plan ${key}/${period}`);
  await as(user);
}

const allowed = async () => (await rows('select public.studioflow_can_manage_expenses() as allowed'))[0].allowed;
const create = (location, category = 'rent', amount = 12345, date = '2026-12-01') => rows(`
  insert into ${expenseTable}(branch_id, category, amount_paise, payment_method, expense_date, notes, receipt_reference)
  values ($1,$2,$3,'upi',$4,'Rent and maintenance','REF-1') returning id, amount_paise, revision
`, [location, category, amount, date]);

try {
  await db.exec(readFileSync('supabase/migrations/20261212000100_studioflow_expenses.sql', 'utf8'));
  await rows('insert into auth.users(id) values ($1), ($2), ($3)', [owner, other, staff]);
  await rows('insert into public.studioflow_accounts(user_id) values ($1), ($2)', [owner, other]);
  await rows("insert into public.branches(id, site_id, name) values ($1,$2,'Main'),($3,$4,'Other Salon')", [branch, owner, otherBranch, other]);

  await as(owner);
  assert.equal(await allowed(), false);
  await assert.rejects(create(null), { code: '42501' });
  await plan(owner, 'lite');
  assert.equal(await allowed(), false);
  await assert.rejects(create(null), { code: '42501' });
  await plan(owner, 'grow');
  assert.equal(await allowed(), true);
  const [rent] = await create(branch);
  assert.equal(Number(rent.amount_paise), 12345);
  assert.equal(rent.revision, 1);
  const [supplies] = await create(null, 'supplies', 5599, '2026-12-02');
  const filtered = await rows(`select id from ${expenseTable}
    where branch_id=$1 and category='rent' and expense_date between '2026-12-01' and '2026-12-01'`, [branch]);
  assert.deepEqual(filtered, [{ id: rent.id }]);
  assert.deepEqual(await rows(`select id from ${expenseTable} where branch_id is null`), [{ id: supplies.id }]);
  console.log('PASS: Grow creates expenses in exact paise and filters by date, category, and branch or salon-wide.');

  const edit = (revision, amount) => rows(`update ${expenseTable} set amount_paise=$3 where id=$1 and revision=$2 returning revision`, [rent.id, revision, amount]);
  assert.deepEqual(await edit(1, 25000), [{ revision: 2 }]);
  assert.deepEqual(await edit(1, 40000), []);
  assert.deepEqual(await rows(`delete from ${expenseTable} where id=$1 and revision=1 returning id`, [rent.id]), []);
  assert.deepEqual(await rows(`delete from ${expenseTable} where id=$1 and revision=2 returning id`, [rent.id]), [{ id: rent.id }]);
  await assert.rejects(create(otherBranch), { code: '23503' });
  await assert.rejects(create(null, 'invalid'), { code: '23514' });
  await assert.rejects(create(null, 'rent', 0), { code: '23514' });
  await assert.rejects(rows(`update ${expenseTable} set owner_id=$1`, [other]), { code: '42501' });
  console.log('PASS: edits and deletions check revision, and SQL rejects invalid amounts, categories and foreign branches.');

  await plan(other, 'standard');
  assert.equal(await allowed(), true);
  assert.deepEqual(await rows(`select id from ${expenseTable}`), []);
  await assert.rejects(rows(`insert into ${expenseTable}(owner_id, category, amount_paise, payment_method, expense_date)
    values ($1,'rent',100,'cash','2026-12-02')`, [owner]), { code: '42501' });
  assert.deepEqual(await rows(`delete from ${expenseTable} where id=$1 returning id`, [supplies.id]), []);
  await as(staff);
  assert.equal(await allowed(), false);
  assert.deepEqual(await rows(`select id from ${expenseTable}`), []);
  await as(null, 'anon');
  await assert.rejects(rows(`select id from ${expenseTable}`), { code: '42501' });
  console.log('PASS: RLS blocks other salons and staff, and anonymous users lack table privileges.');

  await plan(owner, 'premium');
  assert.equal(await allowed(), true);
  await plan(owner, 'standard', 'trial');
  assert.equal(await allowed(), true);
  assert.deepEqual(await rows(`select id from ${expenseTable}`), [{ id: supplies.id }]);
  await plan(owner, 'lite');
  assert.equal(await allowed(), false);
  assert.deepEqual(await rows(`select id from ${expenseTable}`), []);
  assert.deepEqual(await rows(`delete from ${expenseTable} returning id`), []);
  console.log('PASS: Standard trial and Premium grant access, and a downgrade revokes access without deleting history.');
} finally {
  await db.close();
}
