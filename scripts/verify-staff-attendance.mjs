import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');
const migration = read('supabase/migrations/20261210120400_staff_attendance.sql');
const panel = read('src/components/StaffAttendancePanel.tsx');
const edge = read('supabase/functions/staff-attendance/index.ts');
const owner = read('src/components/OwnerWorkspace.tsx');
const dashboard = read('src/components/SaaSDashboard.tsx');
const navigation = read('src/lib/ownerNavigation.ts');
const config = read('supabase/config.toml');
const denoConfig = JSON.parse(read('supabase/functions/staff-attendance/deno.json'));
const doc = read('docs/STAFF_ATTENDANCE.md');
const databaseTest = read('scripts/verify-staff-attendance-db.mjs');

const tables = [
  'salon_staff_attendance_settings',
  'salon_staff_attendance_profiles',
  'salon_staff_attendance_shifts',
  'salon_staff_attendance_records',
  'salon_staff_attendance_events',
  'salon_staff_leave_requests',
];
for (const table of tables) {
  assert.ok(migration.includes('create table if not exists public.' + table), 'Missing table: ' + table);
}
const rlsStart = migration.indexOf('-- Owner-facing operational tables are protected by strict salon ownership RLS.');
const rlsEnd = migration.indexOf('-- One audited punch engine', rlsStart);
const rlsBlock = migration.slice(rlsStart, rlsEnd);
assert.ok(rlsBlock.includes("execute format('alter table public.%I enable row level security', t)"));
for (const table of [
  'salon_staff_attendance_settings',
  'salon_staff_attendance_profiles',
  'salon_staff_attendance_shifts',
  'salon_staff_attendance_records',
  'salon_staff_attendance_events',
  'salon_staff_leave_requests',
]) assert.ok(rlsBlock.includes("'" + table + "'"), 'Missing RLS table registration: ' + table);

assert.ok(migration.includes('salon_staff_attendance_sync_roster'));
assert.ok(migration.includes('manually_deactivated_at timestamptz'), 'Manual staff deactivation is durable in the schema.');
assert.ok(migration.includes("'staff_deactivated','staff_reactivated'"), 'Staff lifecycle events are valid audit types.');

assert.ok(migration.includes('if jsonb_array_length(p_roster) = 0 then'), 'Staff are deactivated only when the owner explicitly syncs an empty roster.');
assert.ok(migration.includes('grant select, insert, update on public.salon_staff_attendance_profiles to authenticated'));
assert.ok(!migration.includes('grant select, insert, update, delete on public.salon_staff_attendance_profiles to authenticated'));
assert.ok(migration.includes('salon_staff_attendance_shift_nonzero'));
assert.ok(migration.includes('salon_staff_leave_period_limit'));
assert.ok(migration.includes('jsonb_array_length(p_roster) > 200'));
assert.ok(migration.includes('late_minutes integer not null default 0'));
assert.ok(migration.includes('grant all on public.salon_staff_attendance_events to service_role'));
assert.ok(migration.includes('grant all on public.salon_staff_attendance_profiles to service_role'));
assert.ok(migration.includes('for update'), 'Punch and manual-status paths must lock the staff profile row.');
assert.ok(migration.includes('salon_staff_attendance_service_punch'));
assert.ok(migration.includes('salon_staff_attendance_service_mark_status'));
assert.ok(migration.includes('salon_staff_attendance_service_resolve_open_shift'), 'Owners can resolve a missed check-out on a prior date.');
assert.ok(migration.includes('interval \'48 hours\''), 'Missed check-out correction has a 48-hour safety cap.');
assert.ok(migration.includes("'shift_force_closed'"), 'Missed check-out corrections are an auditable event type.');
assert.ok(migration.includes('grant execute on function public.salon_staff_attendance_service_resolve_open_shift'), 'Only the server-side Edge Function can execute the correction RPC.');

assert.ok(migration.includes("and r.attendance_date >= v_local_date - 90"), 'A forgotten check-out from any of the previous 90 days must block a new shift.');
assert.ok(migration.includes("p_status in ('absent','on_leave','holiday','weekly_off')"), 'A checked-in day cannot be overwritten as absent or leave.');
assert.ok(migration.includes('grant execute on function public.salon_staff_attendance_service_punch'));
assert.ok(migration.includes('to service_role'));
assert.ok(migration.includes('salon_staff_attendance_apply_leave_trigger'));
assert.ok(migration.includes('other_leave.id <> new.id'), 'Overlapping approved leave must be preserved.');
assert.ok(migration.includes("new.status = 'approved'"));
assert.ok(migration.includes("if v_shift_span <= interval '0' then"));

assert.equal(denoConfig.imports['@supabase/supabase-js'], 'npm:@supabase/supabase-js@2.117.3');
assert.ok(edge.includes('await admin.auth.getUser(token)'));
assert.ok(edge.includes("/^https:\\/\\/[a-z0-9-]+\\.nexorasalon\\.online$/"), 'CORS must allow published NEXORA salon subdomains.');
assert.ok(edge.includes("action === 'resolveOpenShift'"), 'The owner can resolve a missed check-out with a reason.');
assert.ok(edge.includes('salon_staff_attendance_service_resolve_open_shift'), 'The Edge Function calls the protected correction RPC.');

assert.ok(panel.includes(".trim().toUpperCase()"), 'Manual employee codes are normalized in the register.');
assert.ok(edge.includes("p_method: 'manual'"), 'Attendance API accepts manual punches only.');
assert.ok(migration.includes("p_method not in ('manual')"), 'Privileged punch RPC rejects non-manual methods.');
assert.ok(edge.includes('salon_staff_attendance_service_punch'));
assert.ok(edge.includes("action === 'deactivateStaff'") && edge.includes("action === 'reactivateStaff'"), 'Owner can deactivate and reactivate attendance profiles.');
assert.ok(edge.includes("event_type: 'staff_deactivated'") && edge.includes("event_type: 'staff_reactivated'"), 'Staff lifecycle changes are audited.');
assert.ok(edge.includes("manually_deactivated_at: null"), 'Deactivation rollback clears its durable marker.');


assert.ok(panel.includes("supabase.rpc('salon_staff_attendance_sync_roster'"));
assert.ok(panel.includes("attendanceDate: registerDate, status, notes: 'Marked by salon owner'"), 'Manual status must use the date selected in the register.');
assert.ok(panel.includes("supabase.functions.invoke('staff-attendance'"));
assert.ok(panel.includes('todayRecords'));
assert.ok(panel.includes('const todayRows = todayRecords;'), 'Today register must use its independent query.');
assert.ok(panel.includes('liveWorkedMinutes'));
assert.ok(panel.includes('Late minutes'));
assert.ok(panel.includes('break_start'));
assert.ok(panel.includes('break_end'));
assert.ok(panel.includes('salon_staff_attendance_shifts'));
assert.ok(panel.includes('salon_staff_leave_requests'));
assert.ok(panel.includes('Export CSV'));
assert.ok(panel.includes("invoke('deactivateStaff'") && panel.includes("invoke('reactivateStaff'"), 'Owner UI can deactivate and reactivate individual staff.');
assert.ok(panel.includes('Inactive staff'), 'The owner can see and manage inactive attendance profiles.');

assert.ok(panel.includes("['history','Activity history']"), 'The attendance audit log must be visible in the owner UI.');
assert.ok(panel.includes("invoke('resolveOpenShift'"), 'The owner UI provides a historical missed-checkout action.');
assert.ok(panel.includes('Actual check-out time') && panel.includes('Close old shift'), 'The owner must confirm the actual check-out time for historical corrections.');

assert.doesNotMatch(panel, /SUPABASE_SERVICE_ROLE_KEY|service_role/i);

assert.ok(owner.includes("import { StaffAttendancePanel } from './StaffAttendancePanel';"));
assert.ok(owner.includes('<StaffAttendancePanel profile={profile} stylists={stylists}/>'));
assert.ok(owner.includes("if (active === 37 && actorRole === 'owner') return <StaffAttendancePanel"), 'Manual Staff Attendance is routed through its unique owner-only module ID.');
assert.ok(owner.includes("if (active === 36 && actorRole === 'owner') return <PhoneReceptionistPanel"), 'The established Phone Receptionist module route remains intact.');
assert.ok(dashboard.includes("import { StaffAttendancePanel } from './StaffAttendancePanel';"));
assert.ok(dashboard.includes("activeTab === 'attendance'"));
assert.ok(navigation.includes("{id:37,label:'Staff Attendance',icon:'calendar'}"));
assert.ok(navigation.includes("{id:36,label:'AI Phone Receptionist',icon:'support_agent'}"));
assert.ok(config.includes('[functions.staff-attendance]'));
assert.ok(config.includes('verify_jwt = true'));

assert.ok(databaseTest.includes('new PGlite()'));
assert.ok(databaseTest.includes('half_day'));
assert.ok(databaseTest.includes('weekly_off_leave'));
assert.ok(databaseTest.includes('RLS must hide another salon owner'));

console.log('PASS staff attendance static contract (shared workspace, RLS, owner API and manual attendance actions).');
console.log('Note: static checks do not replace TypeScript, Postgres migration, or browser E2E verification.');

assert.doesNotMatch(panel, /navigator\.credentials|Biometric devices/);
assert.doesNotMatch(edge, /simplewebauthn|devicePunch|listBiometrics/);
assert.doesNotMatch(migration, /attendance_biometrics|webauthn_challenges|attendance_devices|service_device_punch/);
