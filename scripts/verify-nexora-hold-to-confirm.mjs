import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');
const dialog = read('src/components/HoldToConfirmDialog.tsx');
const css = read('src/components/holdToConfirm.css');
const staff = read('src/components/staff/StaffAccessPanel.tsx');
const staffRpc = read('supabase/migrations/20261119120000_staff_invites_and_staff_login.sql');
const whatsappPanel = read('src/components/NexoraWhatsAppPanel.tsx');
const whatsappEdge = read('supabase/functions/nexora-whatsapp-connect/index.ts');
const hub = read('src/components/SalonWhatsAppHub.tsx');
const hubPolicy = read('supabase/migrations/20261221130000_salon_wa_hub.sql');
const packageJson = JSON.parse(read('package.json'));

assert.match(dialog, /holdDurationMs = 1500/);
assert.match(dialog, /requestAnimationFrame/);
assert.match(dialog, /cancelAnimationFrame/);
assert.match(dialog, /onPointerDown/);
assert.match(dialog, /onPointerUp/);
assert.match(dialog, /onPointerLeave/);
assert.match(dialog, /onPointerCancel/);
assert.match(dialog, /event\.key !== ' '/);
assert.match(dialog, /event\.key !== 'Enter'/);
assert.match(dialog, /Confirm without holding/);
assert.match(dialog, /type="checkbox"/);
assert.match(dialog, /role="alertdialog"/);
assert.match(dialog, /aria-modal="true"/);
assert.match(dialog, /role="progressbar"/);
assert.match(dialog, /aria-valuenow/);
assert.match(dialog, /completedRef\.current/);
assert.match(dialog, /inFlightRef\.current/);
assert.match(dialog, /role="alert"/);
assert.match(dialog, /aria-live="polite"/);
assert.match(css, /\.nx-hold-confirm__hold-button:focus-visible/);
assert.match(css, /prefers-reduced-motion:\s*reduce/);
assert.match(css, /touch-action:\s*none/);

assert.match(staff, /HoldToConfirmDialog/);
assert.match(staff, /onConfirm=\{\(\) => handleRevoke\(confirmingInvite\)\}/);
assert.match(staff, /onConfirm=\{\(\) => handleDeactivate\(confirmingAccount\)\}/);
assert.match(staff, /revokeStaffInvite\(invite\.inviteId\)/);
assert.match(staff, /deactivateStaffMember\(account\.memberId\)/);
assert.match(staffRpc, /create or replace function public\.studioflow_staff_invite_revoke/);
assert.match(staffRpc, /create or replace function public\.studioflow_staff_member_deactivate/);
assert.match(staffRpc, /security definer/i);
assert.match(staffRpc, /actor uuid := \(select auth\.uid\(\)\)/);
assert.match(staffRpc, /where id = p_member_id and owner_id = actor/);

assert.match(whatsappPanel, /HoldToConfirmDialog/);
assert.match(whatsappPanel, /result\.data\?\.disconnected !== true/);
assert.doesNotMatch(whatsappPanel, /window\.confirm\('Disconnect this salon/);
assert.match(whatsappEdge, /admin\.auth\.getUser\(bearer\)/);
assert.match(whatsappEdge, /protectSession\(admin, bearer, authData\.user, 'nexora-whatsapp-connect'/);
assert.match(whatsappEdge, /\.eq\('owner_id', ownerId\)/);
assert.match(whatsappEdge, /\.eq\('connection_status', 'connected'\)/);
assert.match(whatsappEdge, /if \(!disconnected\) return respond\(\{ error: 'This WhatsApp number is no longer connected/);

assert.match(hub, /HoldToConfirmDialog/);
assert.match(hub, /\.from\("wa_agents"\)/);
assert.match(hub, /\.match\(\{ owner_id: owner, agent_id: agentId \}\)/);
assert.match(hubPolicy, /create policy own on public\.wa_agents/);
assert.match(hubPolicy, /owner_id=\(select auth\.uid\(\)\)/);

assert.ok(packageJson.scripts['test:nexora-contracts'].includes('tests/holdToConfirm.test.tsx'));
console.log('PASS NEXORA Task 09: hold progress, cancellation, keyboard and accessible alternative, retry semantics, owner/RLS authorization wiring.');
