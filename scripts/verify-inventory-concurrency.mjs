// Category 3 (Stock / Slot Mismatch) regression coverage: the branch inventory
// lost-update race. updateQuantity used to write an ABSOLUTE quantity from a
// stale browser read, so two concurrent owner/staff editors silently overwrote
// each other's stock decrements (CHECK(quantity>=0) does not catch this).
//
// studioflow_set_branch_inventory_quantity is a compare-and-swap RPC: it locks
// the row FOR UPDATE and only applies the new quantity while it still matches
// the caller's expected baseline, raising a retryable 40001 otherwise. This
// suite runs against the full offline migrated catalog (real branches,
// studioflow_branch_inventory, staff members and owner/staff RLS) and proves:
//   * the CAS guard rejects a stale baseline (the lost-update race),
//   * a reload-and-retry applies the second edit,
//   * owner / inventory-capable staff succeed; outsiders, anon, cross-tenant
//     and non-inventory staff are denied by the existing RLS,
//   * input validation and the numeric(12,2) bound fail closed,
//   * the RPC is invoker-security, search_path-pinned, authenticated-only,
//   * the migration is idempotent,
//   * a negative control reproduces the old absolute-write lost update.
// PGlite is single-connection, so true multi-session blocking is proven by the
// disposable-PostgreSQL group in verify-postgres-booking-concurrency.mjs; here
// the stale-baseline conflict is exercised deterministically.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';

const { db } = await createOfflineMigratedDb();
await db.exec('alter role service_role bypassrls');

const OWNER = '13000000-0000-4000-8000-000000000001';
const STAFF = '13000000-0000-4000-8000-000000000002';
const OUTSIDER = '13000000-0000-4000-8000-000000000003';
const OTHER_OWNER = '13000000-0000-4000-8000-000000000004';
const NOSTOCK = '13000000-0000-4000-8000-000000000005';
const BRANCH = '13000000-0000-4000-8000-000000000101';
const OTHER_BRANCH = '13000000-0000-4000-8000-000000000102';
const ITEM = '13000000-0000-4000-8000-000000000201';
const OTHER_ITEM = '13000000-0000-4000-8000-000000000202';

const q = async (sql, params = []) => (await db.query(sql, params)).rows;
let checks = 0;
const ok = (label) => { checks += 1; console.log(`PASS: ${label}`); };
const asUser = async (id) => {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id || '']);
  await db.exec(id ? 'set role authenticated' : 'set role anon');
};
const cas = (item, expected, quantity) =>
  db.query('select public.studioflow_set_branch_inventory_quantity($1,$2,$3) as r', [item, expected, quantity]);
const casQty = async (item, expected, quantity) => Number((await cas(item, expected, quantity)).rows[0].r.quantity);
// Verification reads run as the superuser so RLS never hides the row from the
// assertion. Callers re-establish their acting role with asUser() before each
// compare-and-swap attempt.
const qty = async (item) => { await db.exec('reset role'); return Number((await q('select quantity from public.studioflow_branch_inventory where id=$1', [item]))[0].quantity); };
const resetQty = async (item, value) => { await db.exec('reset role'); await db.query('update public.studioflow_branch_inventory set quantity=$2 where id=$1', [item, value]); };

// --- seed as the superuser --------------------------------------------------
await db.exec('reset role');
for (const [id, email] of [[OWNER, 'owner@inv.test'], [STAFF, 'staff@inv.test'], [OUTSIDER, 'outsider@inv.test'], [OTHER_OWNER, 'other@inv.test'], [NOSTOCK, 'nostock@inv.test']]) {
  await db.query(`insert into auth.users(id,email,raw_user_meta_data,raw_app_meta_data,is_anonymous) values($1,$2,'{}'::jsonb,'{}'::jsonb,false)`, [id, email]);
}
await db.query(`insert into public.studioflow_accounts(user_id,template_id,draft,revision) values($1,'beauty_parlour','{}'::jsonb,1)`, [OWNER]);
await db.query(`insert into public.studioflow_accounts(user_id,template_id,draft,revision) values($1,'beauty_parlour','{}'::jsonb,1)`, [OTHER_OWNER]);
await db.query(`insert into public.branches(id,site_id,name,is_active) values($1,$2,'Main',true)`, [BRANCH, OWNER]);
await db.query(`insert into public.branches(id,site_id,name,is_active) values($1,$2,'Other',true)`, [OTHER_BRANCH, OTHER_OWNER]);
await db.query(`insert into public.studioflow_branch_staff_members(site_id,branch_id,user_id,role,can_manage_inventory,is_active) values($1,$2,$3,'staff',true,true)`, [OWNER, BRANCH, STAFF]);
await db.query(`insert into public.studioflow_branch_staff_members(site_id,branch_id,user_id,role,can_manage_inventory,is_active) values($1,$2,$3,'staff',false,true)`, [OWNER, BRANCH, NOSTOCK]);
await db.query(`insert into public.studioflow_branch_inventory(id,site_id,branch_id,name,sku,quantity,unit,reorder_level) values($1,$2,$3,'Shampoo','SH-01',10,'bottle',2)`, [ITEM, OWNER, BRANCH]);
await db.query(`insert into public.studioflow_branch_inventory(id,site_id,branch_id,name,sku,quantity,unit,reorder_level) values($1,$2,$3,'Other Shampoo','SH-02',10,'bottle',2)`, [OTHER_ITEM, OTHER_OWNER, OTHER_BRANCH]);

// --- 1. catalog contract: invoker security, pinned search_path, grants ------
const fn = (await q(`select p.prosecdef, p.proconfig,
    has_function_privilege('authenticated',p.oid,'execute') auth_exec,
    has_function_privilege('anon',p.oid,'execute') anon_exec,
    has_function_privilege('service_role',p.oid,'execute') service_exec
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='studioflow_set_branch_inventory_quantity'`))[0];
assert.ok(fn, 'the CAS RPC exists in the migrated catalog');
assert.equal(fn.prosecdef, false, 'the RPC is SECURITY INVOKER so existing RLS is the permission surface');
assert.ok((fn.proconfig || []).some((c) => /^search_path=/.test(c) && /""|''/.test(c)), 'search_path is pinned empty');
assert.equal(fn.auth_exec, true, 'authenticated may execute the RPC');
assert.equal(fn.anon_exec, false, 'anon may not execute the RPC');
ok('CAS RPC is invoker-security, search_path-pinned and authenticated-only');

// --- 2. owner compare-and-swap success --------------------------------------
await asUser(OWNER);
assert.equal(await casQty(ITEM, 10, 8), 8, 'owner CAS applies the new quantity');
assert.equal(await qty(ITEM), 8, 'stored quantity reflects the CAS');
ok('owner compare-and-swap updates stock and returns the new quantity');

// --- 3. the lost-update race: a stale baseline is rejected ------------------
await resetQty(ITEM, 10);
await asUser(OWNER);
// Writer A and writer B both loaded quantity=10.
assert.equal(await casQty(ITEM, 10, 8), 8, 'writer A sells 2 (10 -> 8)');
await asUser(STAFF);
// Writer B still holds the stale baseline 10 and tries to set 7 (sell 3).
await assert.rejects(cas(ITEM, 10, 7), /Stock changed on another device/i, 'stale baseline must be rejected');
assert.equal(await qty(ITEM), 8, "writer A's decrement is preserved; B did not silently overwrite it");
// B reloads the fresh baseline (8) and retries.
await asUser(STAFF);
assert.equal(await casQty(ITEM, 8, 7), 7, 'reload-and-retry applies the second edit');
assert.equal(await qty(ITEM), 7, 'both decrements are accounted for (10 - 2 - 1)');
ok('concurrent stale stock edit is rejected (40001) and a reload-and-retry succeeds');

// --- 4. negative control: the OLD absolute write loses an update ------------
await resetQty(ITEM, 10);
await db.exec('reset role');
// Two editors both read 10, then write absolute values with no CAS guard.
await db.query('update public.studioflow_branch_inventory set quantity=8 where id=$1', [ITEM]);
await db.query('update public.studioflow_branch_inventory set quantity=7 where id=$1', [ITEM]);
assert.equal(await qty(ITEM), 7, 'the legacy absolute path silently loses the first decrement (the bug the RPC fixes)');
ok('negative control reproduces the legacy absolute-write lost update');

// --- 5. inventory-capable staff succeed; non-inventory staff denied ---------
await resetQty(ITEM, 10);
await asUser(STAFF);
assert.equal(await casQty(ITEM, 10, 9), 9, 'inventory-capable staff may adjust stock');
await asUser(NOSTOCK);
await assert.rejects(cas(ITEM, 9, 5), /not found or access denied/i, 'staff without manage_inventory is denied by RLS');
assert.equal(await qty(ITEM), 9, 'denied staff did not change stock');
ok('inventory-capable staff succeed; staff without the capability are denied');

// --- 6. outsiders, anon and cross-tenant are denied -------------------------
await asUser(OUTSIDER);
await assert.rejects(cas(ITEM, 9, 5), /not found or access denied/i, 'a non-member outsider is denied');
await asUser(null);
await assert.rejects(cas(ITEM, 9, 5), /permission denied/i, 'anon has no execute grant');
await asUser(OTHER_OWNER);
await assert.rejects(cas(ITEM, 9, 5), /not found or access denied/i, "another tenant's owner cannot touch this item");
assert.equal(await qty(ITEM), 9, 'no unauthorized writer changed stock');
// The other tenant CAN edit its own item.
await asUser(OTHER_OWNER);
assert.equal(await casQty(OTHER_ITEM, 10, 6), 6, 'a tenant edits only its own inventory');
ok('outsiders, anon and cross-tenant writers are denied; tenants stay isolated');

// --- 7. input validation and the numeric(12,2) bound fail closed ------------
await asUser(OWNER);
await resetQty(ITEM, 10);
await asUser(OWNER);
await assert.rejects(cas(ITEM, 10, -1), /non-negative/i, 'negative quantity rejected');
await assert.rejects(cas(ITEM, 10, null), /non-negative/i, 'null quantity rejected');
await assert.rejects(cas(ITEM, -1, 5), /non-negative/i, 'negative expected rejected');
await assert.rejects(cas(ITEM, 10, 10000000000), /exceeds the supported maximum/i, 'overflow beyond numeric(12,2) rejected');
await assert.rejects(cas(null, 10, 5), /Choose an inventory item/i, 'null item rejected');
assert.equal(await qty(ITEM), 10, 'invalid calls never change stock');
ok('validation and the numeric(12,2) bound fail closed without mutating stock');

// --- 8. updated_at advances on a successful CAS -----------------------------
await asUser(OWNER);
const before = (await q('select updated_at from public.studioflow_branch_inventory where id=$1', [ITEM]))[0].updated_at;
await db.query("select pg_sleep(0.01)");
await casQty(ITEM, 10, 11);
const after = (await q('select updated_at from public.studioflow_branch_inventory where id=$1', [ITEM]))[0].updated_at;
assert.ok(new Date(after) > new Date(before), 'updated_at advances on a successful stock edit');
ok('successful CAS advances updated_at');

// --- 9. idempotent re-application -------------------------------------------
await db.exec('reset role');
const migration = readFileSync('supabase/migrations/20261203150000_studioflow_inventory_quantity_cas.sql', 'utf8');
await db.exec(migration);
await db.exec(migration);
await asUser(OWNER);
assert.equal(await casQty(ITEM, 11, 12), 12, 'the RPC still works after replaying the migration twice');
ok('migration is idempotent and the RPC survives re-application');

// --- 10. optional-SKU uniqueness shape --------------------------------------
await db.exec('reset role');
const totalUnique = await q(`select conname from pg_constraint
  where conrelid='public.studioflow_branch_inventory'::regclass and contype='u'`);
assert.deepEqual(totalUnique, [], 'the total UNIQUE(site_id,branch_id,sku) constraint is replaced');
const skuIndex = (await q(`select indexdef from pg_indexes
  where tablename='studioflow_branch_inventory' and indexname='studioflow_branch_inventory_sku_unique'`))[0];
assert.ok(skuIndex, 'the partial SKU unique index exists');
assert.match(skuIndex.indexdef, /UNIQUE/, 'SKU index is unique');
assert.match(skuIndex.indexdef, /WHERE \(sku <> ''::text\)/, 'SKU uniqueness only covers supplied SKUs');
ok('SKU uniqueness is a partial unique index over supplied SKUs only');

// --- 11. blank SKUs coexist; a supplied SKU stays unique ---------------------
await db.query(`insert into public.studioflow_branch_inventory(site_id,branch_id,name,sku,quantity) values($1,$2,'No-SKU Towels','',3)`, [OWNER, BRANCH]);
await db.query(`insert into public.studioflow_branch_inventory(site_id,branch_id,name,sku,quantity) values($1,$2,'No-SKU Caps','',4)`, [OWNER, BRANCH]);
const blank = (await q(`select count(*)::int n from public.studioflow_branch_inventory where site_id=$1 and branch_id=$2 and sku=''`, [OWNER, BRANCH]))[0].n;
assert.equal(blank, 2, 'two distinct SKU-less products coexist in one branch (previously 23505)');
await assert.rejects(
  db.query(`insert into public.studioflow_branch_inventory(site_id,branch_id,name,sku,quantity) values($1,$2,'Duplicate SKU','SH-01',1)`, [OWNER, BRANCH]),
  /duplicate key/i, 'a supplied SKU is still unique per branch');
ok('blank SKUs no longer collide while duplicate supplied SKUs are still rejected');

// --- 12. production canonical staff-membership policy path ------------------
// The offline catalog replays the legacy branch-staff inventory policy but not
// 20261122052400, which adds the canonical staff-membership policy production
// runs. Apply it here and prove the invoker-security CAS RPC also works for a
// Manager who is NOT in studioflow_branch_staff_members.
const MEMB_OWNER = '13000000-0000-4000-8000-000000000006';
const MEMB_STAFF = '13000000-0000-4000-8000-000000000007';
const MEMB_BRANCH = '13000000-0000-4000-8000-000000000103';
const MEMB_ITEM = '13000000-0000-4000-8000-000000000203';
// Seed as the superuser with NO acting user: `reset role` alone leaves the JWT
// claim set, and the starter-package trigger rejects another user's workspace.
await db.exec('reset role');
await db.query("select set_config('request.jwt.claim.sub','',false)");
for (const [id, email] of [[MEMB_OWNER, 'memb-owner@inv.test'], [MEMB_STAFF, 'memb-staff@inv.test']]) {
  await db.query(`insert into auth.users(id,email,raw_user_meta_data,raw_app_meta_data,is_anonymous) values($1,$2,'{}'::jsonb,'{}'::jsonb,false)`, [id, email]);
}
await db.query(`insert into public.studioflow_accounts(user_id,template_id,draft,revision) values($1,'beauty_parlour',$2,1)`,
  [MEMB_OWNER, JSON.stringify({ profile: { branches: [{ id: MEMB_BRANCH, name: 'Membership', isActive: true }] } })]);
// The owner-draft sync trigger may already project this branch.
await db.query(`insert into public.branches(id,site_id,name,is_active) values($1,$2,'Membership',true) on conflict (id) do update set is_active=true`, [MEMB_BRANCH, MEMB_OWNER]);
await db.query(`insert into public.studioflow_branch_inventory(id,site_id,branch_id,name,sku,quantity) values($1,$2,$3,'Membership Stock','MB-01',10)`, [MEMB_ITEM, MEMB_OWNER, MEMB_BRANCH]);
await db.exec(readFileSync('supabase/migrations/20261122052400_staff_inventory_membership_access.sql', 'utf8'));
await db.query(`insert into public.studioflow_staff_members(owner_id,user_id,staff_id,role,branch_ids,all_branches,is_active)
  values($1,$2,'staff-m','Manager (Full Access)','{}',true,true)`, [MEMB_OWNER, MEMB_STAFF]);
await asUser(MEMB_STAFF);
const helpers = (await q(`select public.studioflow_current_staff_can($1,'manage_inventory') can,
  public.studioflow_is_assigned_branch($1,$2) assigned`, [MEMB_OWNER, MEMB_BRANCH]))[0];
assert.equal(helpers.can, true, 'canonical manager holds manage_inventory');
assert.equal(helpers.assigned, true, 'canonical manager is scoped to the branch');
assert.equal(await casQty(MEMB_ITEM, 10, 7), 7, 'canonical manager adjusts stock through the membership policy');
await assert.rejects(cas(MEMB_ITEM, 10, 6), /Stock changed on another device/i, 'the CAS guard also protects the membership path');
ok('canonical staff-membership policy works through the CAS RPC and keeps its guard');

console.log(`PASS: ${checks} branch inventory concurrency checks (compare-and-swap stock guard, RLS, validation, idempotence, optional-SKU uniqueness, membership policy).`);
