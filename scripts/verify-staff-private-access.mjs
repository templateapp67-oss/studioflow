import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const migrationPath = 'supabase/migrations/20261217110000_staff_public_projection_and_owner_payroll.sql';
const migration = readFileSync(migrationPath, 'utf8');
const postApplySql = readFileSync('supabase/verification/20261217_audit_dependency_post_apply.sql', 'utf8');
const payrollUi = readFileSync('src/components/StaffPayroll.tsx', 'utf8');

assert.match(migration, /drop policy if exists staff_public_read on public\.staff/i,
  'the broad active-only public policy must be removed');
assert.match(migration, /create policy public_live_site_staff_read[\s\S]*?is_public is true[\s\S]*?deleted_at is null[\s\S]*?salon\.is_active is true[\s\S]*?salon\.deleted_at is null/i,
  'public rows must be public, active, undeleted, and belong to an active salon');
assert.match(migration, /revoke all privileges on table public\.staff from public, anon, authenticated/i,
  'table-wide grants must be revoked');
assert.match(migration, /revoke all privileges \([\s\S]*?base_salary,\s*monthly_allowance\s*\)[\s\S]*?on table public\.staff from public, anon, authenticated/i,
  'any historical column-level grants must also be revoked');
assert.match(migration, /alter table public\.staff enable row level security/i,
  'row-level security must be enabled before owner writes are granted');
assert.match(migration, /drop policy if exists staff_owner_all on public\.staff[\s\S]*?create policy staff_owner_all on public\.staff\s+for all to authenticated\s+using \(public\.is_my_salon\(salon_id\)\)\s+with check \(public\.is_my_salon\(salon_id\)\)/i,
  'owner CRUD must be constrained by the authenticated owner tenant in USING and WITH CHECK');
assert.match(migration, /revoke insert, update, delete on table public\.staff from public, anon, authenticated/i,
  'no default/public/anonymous direct staff writes may remain');
assert.match(migration, /grant insert, update, delete on table public\.staff to authenticated/i,
  'authenticated owners need direct CRUD privileges behind the owner-only RLS policy');

const publicGrant = migration.match(/grant select \(([\s\S]*?)\) on table public\.staff to anon, authenticated/i)?.[1];
assert.ok(publicGrant, 'a narrow public staff projection must be granted');
for (const privateColumn of [
  'phone', 'email', 'mobile', 'commission_rate', 'commission_percent',
  'base_salary', 'monthly_allowance', 'auth_user_id', 'app_access_role', 'editor_key',
]) {
  assert.doesNotMatch(publicGrant, new RegExp(`\\b${privateColumn}\\b`, 'i'), `${privateColumn} must not be in the public projection`);
}
// The live invoker SQL function get_public_website_by_slug(text) reads these
// staff columns directly. Keep this list aligned with that public-site contract.
for (const requiredPublicColumn of [
  'id', 'salon_id', 'name', 'full_name', 'role_title', 'bio',
  'profile_photo_url', 'primary_role', 'display_order', 'is_active',
  'is_public', 'deleted_at',
]) {
  assert.match(publicGrant, new RegExp(`\\b${requiredPublicColumn}\\b`, 'i'), `${requiredPublicColumn} must remain available to the published-site projection`);
}

const ownerRpc = migration.split('create or replace function public.staff_payroll_owner_staff')[1]?.split('$function$;')[0] || '';
assert.ok(ownerRpc, 'payroll must use a dedicated owner-scoped function');
assert.match(ownerRpc, /security definer/i);
assert.match(ownerRpc, /set search_path\s*=\s*public/i,
  'new SECURITY DEFINER RPCs must pin search_path to public');
assert.match(ownerRpc, /auth\.uid\(\) is null[\s\S]*staff_payroll_is_owner_salon\(p_salon_id\)/i,
  'payroll projection must require an authenticated owner of the requested salon');
assert.match(ownerRpc, /s\.base_salary[\s\S]*s\.monthly_allowance[\s\S]*s\.commission_rate[\s\S]*s\.commission_percent/i,
  'the authorized RPC must preserve all salary fields needed by payroll');
assert.match(migration, /revoke all privileges on function public\.staff_payroll_owner_staff\(uuid\) from public, anon, authenticated/i);
assert.match(migration, /grant execute on function public\.staff_payroll_owner_staff\(uuid\) to authenticated/i);

assert.match(payrollUi, /rpc\('staff_payroll_owner_staff',\s*\{\s*p_salon_id:\s*salonId\s*\}\)/,
  'the payroll screen must call the owner-checked projection');
assert.doesNotMatch(payrollUi, /\.from\(['"]staff['"]\)/,
  'the payroll screen must not directly select private columns from public.staff');

const db = new PGlite();
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    grant usage on schema auth to anon, authenticated;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    grant execute on function auth.uid() to anon, authenticated;

    create table public.salons (
      id uuid primary key, is_active boolean not null, deleted_at timestamptz
    );
    create table public.staff (
      id uuid primary key, salon_id uuid not null, role_id uuid, name text not null,
      full_name text, role_title text, bio text, profile_photo_url text, avatar_path text,
      phone text, email text, specialties jsonb not null default '[]'::jsonb,
      employment_status text not null default 'active', is_active boolean not null,
      is_public boolean not null, commission_rate numeric not null default 0,
      editor_key text not null default '', created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(), deleted_at timestamptz,
      display_order integer not null default 0, auth_user_id uuid, primary_role text,
      app_access_role text, mobile text, commission_percent numeric,
      hide_mobile_public boolean not null default true, base_salary numeric not null default 0,
      monthly_allowance numeric not null default 0
    );
    create table public.staff_payroll_test_owners (user_id uuid not null, salon_id uuid not null);
    insert into public.salons values
      ('00000000-0000-0000-0000-000000000010', true, null),
      ('00000000-0000-0000-0000-000000000020', false, null),
      ('00000000-0000-0000-0000-000000000030', true, now());
    insert into public.staff(id,salon_id,name,full_name,role_title,phone,email,is_active,is_public,deleted_at,base_salary,monthly_allowance,commission_rate,commission_percent)
    values
      ('00000000-0000-0000-0000-000000000101','00000000-0000-0000-0000-000000000010','Public active','Public active','Stylist','+91 9000000001','private@example.invalid',true,true,null,42000,2500,10,12),
      ('00000000-0000-0000-0000-000000000102','00000000-0000-0000-0000-000000000010','Private profile','Private profile','Stylist','+91 9000000002','private@example.invalid',true,false,null,51000,0,15,15),
      ('00000000-0000-0000-0000-000000000103','00000000-0000-0000-0000-000000000010','Inactive profile','Inactive profile','Stylist','+91 9000000003','private@example.invalid',false,true,null,32000,0,8,8),
      ('00000000-0000-0000-0000-000000000104','00000000-0000-0000-0000-000000000020','Inactive salon row','Inactive salon row','Stylist','+91 9000000004','private@example.invalid',true,true,null,31000,0,8,8),
      ('00000000-0000-0000-0000-000000000105','00000000-0000-0000-0000-000000000030','Deleted salon row','Deleted salon row','Stylist','+91 9000000005','private@example.invalid',true,true,null,30000,0,8,8),
      ('00000000-0000-0000-0000-000000000106','00000000-0000-0000-0000-000000000010','Deleted staff row','Deleted staff row','Stylist','+91 9000000006','private@example.invalid',true,true,now(),29000,0,8,8);
    insert into public.staff_payroll_test_owners values
      ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000010');

    create function public.staff_payroll_is_owner_salon(p_salon_id uuid) returns boolean
    language sql stable security definer set search_path = '' as $$
      select exists (
        select 1 from public.staff_payroll_test_owners o
        where o.user_id = auth.uid() and o.salon_id = p_salon_id
      )
    $$;
    grant execute on function public.staff_payroll_is_owner_salon(uuid) to authenticated;
    create function public.is_my_salon(p_salon_id uuid) returns boolean
    language sql stable as $$ select public.staff_payroll_is_owner_salon(p_salon_id) $$;
    grant execute on function public.is_my_salon(uuid) to authenticated;
    alter table public.staff enable row level security;
    create policy staff_public_read on public.staff for select using (is_active is true);
    create policy public_live_site_staff_read on public.staff for select to anon, authenticated
      using (is_active is true and is_public is true and exists (
        select 1 from public.salons salon where salon.id=staff.salon_id and salon.is_active is true
      ));
    create policy staff_owner_all on public.staff for all to authenticated
      using (public.is_my_salon(salon_id))
      with check (public.is_my_salon(salon_id));
    create policy staff_payroll_owner_select on public.staff for select to authenticated
      using (public.staff_payroll_is_owner_salon(salon_id));
    grant select on public.salons to anon, authenticated;
    grant all on public.staff to anon, authenticated;
  `);
  await db.exec(migration);
  // The supplied post-apply SQL is read-only; execute it against this disposable
  // catalog as a syntax/contract smoke check, never against a hosted database.
  await db.exec(postApplySql);

  await db.exec('set role anon');
  const publicRows = await db.query(
    `select id, salon_id, name, full_name, role_title, bio, profile_photo_url, primary_role, display_order
       from public.staff
      where salon_id = $1::uuid and is_active is true and is_public is true and deleted_at is null
      order by display_order, coalesce(full_name, name)`,
    ['00000000-0000-0000-0000-000000000010'],
  );
  assert.deepEqual(publicRows.rows.map(row => row.id), ['00000000-0000-0000-0000-000000000101'],
    'the invoker public-site staff projection must work and return only active, public, undeleted staff at active salons');
  await assert.rejects(db.query('select phone from public.staff'), /permission denied/i,
    'anonymous callers must not select staff contact details');
  await assert.rejects(db.query('select base_salary from public.staff'), /permission denied/i,
    'anonymous callers must not select payroll columns');
  await assert.rejects(
    db.query(`insert into public.staff(id,salon_id,name,is_active,is_public)
      values ('00000000-0000-0000-0000-000000000107','00000000-0000-0000-0000-000000000010','Anon write',true,false)`),
    /permission denied/i,
    'anonymous callers must not write staff rows',
  );
  await assert.rejects(db.query(`update public.staff set name='Anon update' where id='00000000-0000-0000-0000-000000000101'`),
    /permission denied/i, 'anonymous callers must not update staff rows');
  await assert.rejects(db.query(`delete from public.staff where id='00000000-0000-0000-0000-000000000101'`),
    /permission denied/i, 'anonymous callers must not delete staff rows');
  await db.exec('reset role');

  await db.exec("select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false)");
  await db.exec('set role authenticated');
  await assert.rejects(db.query('select base_salary from public.staff'), /permission denied/i,
    'even an owner must use the authorized RPC for private payroll columns');
  const ownerRows = await db.query(
    'select id, base_salary, monthly_allowance, commission_rate, commission_percent from public.staff_payroll_owner_staff($1::uuid) order by id',
    ['00000000-0000-0000-0000-000000000010'],
  );
  assert.equal(ownerRows.rows.length, 3, 'the owner RPC returns undeleted staff in the authorized salon');
  assert.equal(ownerRows.rows[0].base_salary, '42000');

  const inserted = await db.query(`
    insert into public.staff(id,salon_id,name,is_active,is_public)
    values ('00000000-0000-0000-0000-000000000107','00000000-0000-0000-0000-000000000010','Owner inserted',true,false)
    returning id
  `);
  assert.equal(inserted.rows[0].id, '00000000-0000-0000-0000-000000000107',
    'an authenticated owner must be able to insert staff in their own salon');
  const updated = await db.query(`
    update public.staff set phone='+91 9000000007', base_salary=43000
    where id='00000000-0000-0000-0000-000000000107'
  `);
  assert.equal(updated.rowCount, 1,
    'an authenticated owner must be able to update private staff fields in their own salon without selecting them');
  await assert.rejects(db.query(`
    insert into public.staff(id,salon_id,name,is_active,is_public)
    values ('00000000-0000-0000-0000-000000000108','00000000-0000-0000-0000-000000000020','Cross-tenant insert',true,false)
  `), /row-level security/i, 'an owner must not insert staff into a different salon');
  await assert.rejects(db.query(`
    update public.staff set salon_id='00000000-0000-0000-0000-000000000020'
    where id='00000000-0000-0000-0000-000000000101'
  `), /row-level security/i, 'an owner must not move a staff row to a different salon');
  const deleted = await db.query(`
    delete from public.staff where id='00000000-0000-0000-0000-000000000107'
  `);
  assert.equal(deleted.rowCount, 1, 'an authenticated owner must be able to delete staff in their own salon');

  await db.exec("select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false)");
  await assert.rejects(
    db.query('select * from public.staff_payroll_owner_staff($1::uuid)', ['00000000-0000-0000-0000-000000000010']),
    /Salon owner access required/,
    'a different signed-in user must not read another salon\'s payroll projection',
  );
  const nonOwnerUpdate = await db.query(`
    update public.staff set name='Non-owner update'
    where id='00000000-0000-0000-0000-000000000101'
  `);
  assert.equal(nonOwnerUpdate.rowCount, 0, 'a different tenant must not update another salon\'s staff');
  const nonOwnerDelete = await db.query(`
    delete from public.staff where id='00000000-0000-0000-0000-000000000101'
  `);
  assert.equal(nonOwnerDelete.rowCount, 0, 'a different tenant must not delete another salon\'s staff');
  await assert.rejects(db.query(`
    insert into public.staff(id,salon_id,name,is_active,is_public)
    values ('00000000-0000-0000-0000-000000000109','00000000-0000-0000-0000-000000000010','Non-owner insert',true,false)
  `), /row-level security/i, 'a non-owner must not create staff in another tenant');
  await db.exec('reset role');
} finally {
  await db.close();
}

console.log('PASS staff privacy: anonymous private-column access is denied; authenticated owner CRUD is tenant-scoped; payroll reads are owner-only through the tested RPC.');
