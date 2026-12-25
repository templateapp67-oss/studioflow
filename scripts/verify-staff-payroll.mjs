import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const read = (path) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const migration = read('supabase/migrations/20261203184000_staff_commission_payroll.sql');
const component = read('src/components/StaffPayroll.tsx');
const navigation = read('src/lib/ownerNavigation.ts');
const permissions = read('src/lib/staffPermissions.ts');
const workspace = read('src/components/OwnerWorkspace.tsx');
const history = JSON.parse(read('docs/integrations/restored-supabase-history.json'));
const pendingMigrations = JSON.parse(read('docs/integrations/release-pending-migrations.json'));

const payrollMigrationFile = '20261203184000_staff_commission_payroll.sql';
const payrollMigrationVersion = '20261203184000';
const payrollAppliedRecords = (history.post_export_applied_versions ?? []).filter(
  record => record.version === payrollMigrationVersion && record.file === payrollMigrationFile,
);
assert.equal(payrollAppliedRecords.length, 1,
  'production payroll migration has exactly one observed applied-history record');
const payrollAppliedRecord = payrollAppliedRecords[0];
const migrationBytes = Buffer.from(migration, 'utf8');
const migrationGitBlobSha = createHash('sha1')
  .update(Buffer.concat([
    Buffer.from('blob ' + migrationBytes.length),
    Buffer.from([0]),
    migrationBytes,
  ]))
  .digest('hex');
assert.equal(payrollAppliedRecord.git_blob_sha, migrationGitBlobSha,
  'observed production payroll migration points to the exact checked-in SQL source');
assert.ok(
  String(payrollAppliedRecord.evidence ?? '').includes('Production #199') &&
    String(payrollAppliedRecord.evidence ?? '').includes('Local and Remote'),
  'observed applied status is backed by the Production #199 Local/Remote migration check',
);

if ((pendingMigrations.migrations || []).length) {
  assert.equal(pendingMigrations.status, 'pending_owner_review',
    'the supplemental migration manifest remains owner-review scoped');
}
const pendingPayrollEntries = [
  ...(history.release_pending_migrations ?? []),
  ...(pendingMigrations.migrations ?? []),
].filter(record => record.version === payrollMigrationVersion || record.file === payrollMigrationFile);
assert.equal(pendingPayrollEntries.length, 0,
  'observed applied payroll migration must not remain in either pending migration manifest');
assert.match(navigation, /id:35,label:'Staff Commission & Payroll'/, 'owner navigation exposes the module');
assert.match(permissions, /35:\s*'owner_only'/, 'payroll stays owner-only');
assert.match(workspace, /import \{ StaffPayroll \} from '\.\/StaffPayroll';/, 'workspace imports the payroll feature');
assert.match(workspace, /active === 35 && actorRole === 'owner'.*<StaffPayroll \/>/, 'workspace routes only owners to payroll');

for (const table of [
  'staff_products',
  'staff_commission_rules',
  'staff_incentive_rules',
  'staff_booking_stylist_mappings',
  'staff_product_sales',
]) {
  assert.match(migration, new RegExp('create table if not exists public\\.' + table + '\\b'), table + ' table exists');
  assert.match(migration, new RegExp('alter table public\\.' + table + ' enable row level security'), table + ' has RLS enabled');
}
assert.match(migration, /staff_payroll_owner_salons/, 'salon context is served by a tracked owner-checked RPC');
assert.match(migration, /staff_payroll_update_salary/, 'staff salary updates use an owner-checked RPC');
assert.match(migration, /staff_payroll_generate/, 'monthly payroll generator exists');
assert.match(migration, /staff_payroll_available_stylists/, 'booking stylist mapping RPC exists');
assert.match(migration, /staff_payroll_adjustments/, 'draft payroll adjustments have a separate owner-checked RPC');
assert.match(migration, /staff_payroll_set_status/, 'payroll approval / payment recording RPC exists');
assert.match(migration, /Payroll approval blocked: map every completed booking/, 'unmapped completed sales block payroll approval');
assert.match(migration, /staff_payroll_is_owner_salon/, 'payroll RLS and RPCs use the tracked owner-salon checker');
for (const policy of [
  'staff_payroll_owner_select',
  'staff_payroll_services_owner_select',
  'staff_payroll_salon_services_owner_select',
  'staff_payroll_records_owner_select',
  'staff_payout_runs_owner_select',
]) {
  assert.match(migration, new RegExp('create policy ' + policy), policy + ' scopes legacy reads to the owner');
}
assert.doesNotMatch(migration, /public\.is_my_salon\(/, 'payroll migration does not rely on the untracked legacy owner helper');
assert.match(migration, /lower\(b\.status\) = 'completed'/, 'legacy completed bookings only');
assert.match(migration, /b\.status = 'completed'/, 'StudioFlow completed bookings only');
assert.match(migration, /staff_booking_stylist_mappings mapping/, 'StudioFlow stylist IDs can be mapped');
assert.match(migration, /staff_product_sales ps/, 'product sales feed commission calculations');
assert.match(migration, /select distinct on \(rule\.metric_type\)/, 'incentives are assessed per metric');
assert.match(migration, /staff_payroll_record_amount_guard/, 'payroll totals are constrained by a database trigger');
assert.match(migration, /grant select on public\.staff_payroll_records/, 'owner payroll history has authenticated SELECT grant');
assert.match(migration, /grant select on public\.staff_payroll_records[^;]*public\.staff_payout_runs/s, 'payroll runs have SELECT grants');
assert.doesNotMatch(migration, /grant [^;]*update[^;]*staff_payroll_records/i, 'payroll records do not receive broad client UPDATE privileges');
assert.match(migration, /revoke insert, update, delete on public\.staff_payroll_commissions from public, anon, authenticated/, 'commission ledger is not client-writable');
assert.match(migration, /revoke insert, update, delete on public\.staff_payout_items from public, anon, authenticated/, 'payout ledger is not client-writable');
assert.match(migration, /check \(reward_type <> 'percent' or reward_value <= 100\)/, 'percentage incentives are capped');
assert.match(migration, /staff_commission_percent_range/, 'fallback commission percentage is constrained');

assert.match(component, /supabase\.rpc\('staff_payroll_adjustments'/, 'UI does not update payroll records directly');
assert.match(component, /supabase\.rpc\('staff_payroll_update_salary'/, 'UI updates salary through its owner-checked RPC');
assert.doesNotMatch(component, /from\('staff'\)[\s\S]{0,160}\.update\(/, 'UI does not directly update staff salary fields');
assert.doesNotMatch(component, /from\('staff_payroll_records'\)[\s\S]{0,150}\.update\(/, 'UI avoids direct payroll row updates');
assert.match(component, /supabase\.rpc\('staff_payroll_owner_staff'/, 'private staff fields are read through the owner-only projection');
assert.match(component, /isMissingRpc\(loadError, 'staff_payroll_owner_staff'\)/, 'missing projection is identified as deployment debt');
assert.match(component, /if \(!payrollDataReady\)/, 'payroll controls remain hidden until all owner-only data loads');
assert.match(component, /direct public\.staff access is intentionally disabled/, 'missing payroll projection never falls back to public.staff');
assert.doesNotMatch(component, /\.from\(['\"]staff['\"]\)/, 'payroll UI never reads the private staff table directly');

for (const token of [
  'Commission slabs',
  'Product sales',
  'Payroll',
  'Incentives',
  'staff_commission_rules',
  'staff_incentive_rules',
  'staff_product_sales',
  'staff_booking_stylist_mappings',
  'staff_payroll_owner_salons',
  'staff_payroll_update_salary',
  'staff_payroll_generate',
  'staff_payroll_set_status',
  'Commission calculation ledger',
  'Payslip CSV',
  'does not send money',
  'does not decrement stock',
  'does not file statutory payroll returns',
]) {
  assert.ok(component.includes(token), 'UI includes ' + token);
}

console.log('PASS staff commission & payroll: navigation, owner-only access, RLS, commission inputs, per-metric incentives, payroll controls and disclosures');
const payrollUi = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/verify-staff-payroll-ui.tsx'], { stdio: 'inherit' });
if (payrollUi.error) throw payrollUi.error;
assert.equal(payrollUi.status, 0, 'missing staff_payroll_owner_staff projection fails closed in the UI');
