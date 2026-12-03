import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveSubscriptionDatabaseTarget, resolveSubscriptionGatewayState } from '../supabase/functions/_shared/subscriptionEnvironment.mjs';

const prod = 'https://zilwgiuiygqqardzutxi.supabase.co';
const stage = 'https://nuwhwhlbhirzcrwzquzg.supabase.co';
const target = (url, mode, id, extra = {}) => resolveSubscriptionDatabaseTarget({
  authProjectUrl: url, authServiceKey: 'fixture-service-key',
  gatewayMode: mode, gatewayKeyId: id, ...extra
});
const live = target(prod, 'live', 'rzp_live_fixture');
assert.equal(live.allowed, true);
assert.equal(live.mode, 'production-live');
assert.equal(live.databaseUrl, prod);
assert.equal(live.serviceRoleKey, 'fixture-service-key');
const isolated = target(stage, 'test', 'rzp_test_fixture');
assert.equal(isolated.allowed, true);
assert.equal(isolated.databaseUrl, stage);
assert.equal(isolated.mode, 'isolated-staging');
for (const invalid of [
  target(prod, 'test', 'rzp_test_fixture'),
  target(prod, 'live', 'rzp_test_fixture'),
  target(prod, 'test', 'rzp_live_fixture'),
  target(prod, '', 'rzp_live_fixture'),
  target(stage, 'live', 'rzp_live_fixture'),
  target(stage, 'test', 'rzp_live_fixture'),
  target('https://unknown.supabase.co', 'live', 'rzp_live_fixture'),
  target(prod + '/wrong', 'live', 'rzp_live_fixture'),
  target(prod, 'live', 'rzp_live_fixture', {authServiceKey: ''}),
  target(prod, 'test', 'rzp_test_fixture', {stagingProjectUrl:stage,stagingServiceKey:'stage-key'}),
]) {
  assert.equal(invalid.allowed, false, 'mismatched or unknown targets must fail closed');
  assert.equal(invalid.databaseUrl, '');
  assert.equal(invalid.serviceRoleKey, '');
}
const ignored = target(prod,'live','rzp_live_fixture',{stagingProjectUrl:stage,stagingServiceKey:'stage-key'});
assert.equal(ignored.databaseUrl,prod);
assert.equal(ignored.serviceRoleKey,'fixture-service-key');
const settings = { databaseTarget:live,keySecret:'fixture-secret',webhookSecret:'fixture-webhook',checkoutEnabled:true,liveReleaseApproved:true,supplierTaxReady:true };
assert.deepEqual(resolveSubscriptionGatewayState(settings), {configured:true,checkoutReady:true});
for (const override of [{checkoutEnabled:false},{liveReleaseApproved:false},{supplierTaxReady:false},{webhookSecret:''},{keySecret:''},{databaseTarget:target(prod,'test','rzp_test_fixture')}]) {
  assert.equal(resolveSubscriptionGatewayState({...settings,...override}).checkoutReady,false);
}
assert.equal(resolveSubscriptionGatewayState({...settings,checkoutEnabled:false}).configured,true,'existing signed payment/refund events must remain processable with new checkout disabled');
assert.equal(resolveSubscriptionGatewayState({...settings,databaseTarget:isolated,liveReleaseApproved:false,supplierTaxReady:false}).checkoutReady,true);

const reconciliation = readFileSync('supabase/migrations/20261203093200_shared_schema_manual_reconciliation.sql', 'utf8');
const manualSubscription = readFileSync('supabase/migrations/20261203093000_studioflow_subscription_manual_backfill.sql', 'utf8');
const lifecycle = readFileSync('supabase/migrations/20261203093100_studioflow_subscription_lifecycle_documents.sql', 'utf8');
const pending = JSON.parse(readFileSync('docs/integrations/release-pending-migrations.json', 'utf8'));
const history = JSON.parse(readFileSync('docs/integrations/restored-supabase-history.json', 'utf8'));
const releaseRecords = [...pending.migrations, ...history.post_export_applied_versions.filter(m => /^20261203(?:093[0-7]00|111354)_/.test(m.file))];
assert.equal(new Set(releaseRecords.map(m => m.file)).size, releaseRecords.length, 'a migration cannot be both pending and applied');
const staffQuota = readFileSync('supabase/migrations/20261203093300_subscription_staff_quota_enforcement.sql', 'utf8');
const reconciliationCompletion = readFileSync('supabase/migrations/20261203093400_shared_schema_reconciliation_completion.sql', 'utf8');
const sharedCatalog = readFileSync('supabase/migrations/20261203093500_shared_catalog_tenant_reconciliation.sql', 'utf8');
const privilegeAlignment = readFileSync('supabase/migrations/20261203093600_shared_catalog_privilege_alignment.sql', 'utf8');
const ownerRpcGrant = readFileSync('supabase/migrations/20261203093700_owner_workspace_rpc_service_grant.sql', 'utf8');

for (const column of [
  'banned_at timestamptz',
  'ban_reason text',
  'deleted_by uuid',
  'deleted_at timestamptz',
  'is_active boolean',
  'is_bookable_online boolean',
  'is_featured boolean',
  'price_paise bigint',
]) {
  assert.ok(reconciliation.includes(column), `manual production column must be reconciled: ${column}`);
}

for (const table of [
  'studioflow_customer_preferences',
  'studioflow_customer_reward_claims',
  'studioflow_templates_backup_20261106',
  'studioflow_payment_orders',
]) {
  assert.match(reconciliation, new RegExp(String.raw`create table if not exists public\.${table}`));
}

for (const functionName of [
  'nexora_save_owner_workspace',
  'nexora_catalog_uuid',
  'mens_points',
  'mens_reward_guard',
]) {
  assert.match(reconciliation, new RegExp(String.raw`create or replace function [a-z0-9_.]+${functionName}\s*\(`, 'i'));
}

assert.match(reconciliation, /enable row level security/);
assert.match(reconciliation, /reward_claim_participants/);
assert.match(reconciliation, /studioflow_templates_backup_service_role_only/);
assert.match(manualSubscription, /billing_profiles_service_only/);
assert.match(manualSubscription, /subscription_orders_service_only/);
assert.match(lifecycle, /subscription_invoices_immutable_row/);
assert.match(lifecycle, /subscription_credit_notes_immutable_row/);
assert.match(lifecycle, /claim_subscription_webhook_event/);
assert.ok(releaseRecords.some(m => m.file === '20261203093000_studioflow_subscription_manual_backfill.sql'));
assert.ok(releaseRecords.some(m => m.file === '20261203093100_studioflow_subscription_lifecycle_documents.sql'));
assert.ok(releaseRecords.some(m => m.file === '20261203093200_shared_schema_manual_reconciliation.sql'));

for (const file of [
  '20261203093000_studioflow_subscription_manual_backfill.sql',
  '20261203093100_studioflow_subscription_lifecycle_documents.sql',
  '20261203093200_shared_schema_manual_reconciliation.sql',
]) {
  assert.match(releaseRecords.find(m => m.file === file).reason, /release|production|staging|verified/i);
}


// These source-level contracts must remain executable in CI: the database
// migration itself is verified separately by the staging migration replay.
assert.match(staffQuota, /create or replace function public\.studioflow_staff_invite_accept/i);
assert.match(staffQuota, /studioflow_commercial\.effective_entitlements\(invite\.owner_id\)/i);
assert.match(staffQuota, /limits,active_staff,maximum/i);
assert.match(staffQuota, /from public\.studioflow_staff_members[\s\S]*?owner_id = invite\.owner_id[\s\S]*?is_active is true/i);
assert.match(staffQuota, /active_staff >= staff_limit/i);
assert.match(staffQuota, /for update/i);
assert.match(staffQuota, /STAFF_QUOTA_REACHED/);
assert.match(staffQuota, /revoke all on function public\.studioflow_staff_invite_accept\(text\) from public, anon/i);
assert.match(staffQuota, /grant execute on function public\.studioflow_staff_invite_accept\(text\) to authenticated, service_role/i);
assert.ok(releaseRecords.some(m => m.file === '20261203093300_subscription_staff_quota_enforcement.sql'));

assert.match(reconciliationCompletion, /alter column customer_id set default auth\.uid\(\)/i);
assert.match(reconciliationCompletion, /studioflow_customer_preferences_theme_check/);
assert.match(reconciliationCompletion, /studioflow_customer_preferences_language_check/);
assert.match(reconciliationCompletion, /studioflow_customer_reward_claims_customer_owner/);
assert.match(reconciliationCompletion, /studioflow_customer_reward_claims_owner/);
assert.match(reconciliationCompletion, /studioflow_payment_orders_payment_link_id_uidx/);
assert.match(reconciliationCompletion, /grant all on table public\.studioflow_payment_orders to service_role/i);
assert.ok(releaseRecords.some(m => m.file === '20261203093400_shared_schema_reconciliation_completion.sql'));

assert.match(sharedCatalog, /create or replace function public\.nexora_owner_salon_ids\(\)/i);
assert.match(sharedCatalog, /om\.role = 'owner'/i);
assert.match(sharedCatalog, /om\.status = 'active'/i);
assert.match(sharedCatalog, /s\.deleted_at is null/i);
assert.match(sharedCatalog, /s\.is_active = true/i);
assert.match(sharedCatalog, /set row_security to 'off'/i);
assert.match(sharedCatalog, /grant execute on function public\.nexora_owner_salon_ids\(\) to authenticated, service_role/i);
assert.match(sharedCatalog, /salons_owner_all/);
assert.match(sharedCatalog, /services_owner_all/);
assert.match(sharedCatalog, /public_live_site_salons_read/);
assert.match(sharedCatalog, /deleted_at is null/i);
assert.match(sharedCatalog, /salon_services_duration_check/);
assert.match(sharedCatalog, /services_salon_id_fkey/);
assert.match(sharedCatalog, /growth_partners_live_idx/);
assert.match(sharedCatalog, /salons_slug_lower_uidx/);
assert.ok(releaseRecords.some(m => m.file === '20261203093500_shared_catalog_tenant_reconciliation.sql'));
assert.match(privilegeAlignment, /grant select, insert, update, delete on table public\.salons to authenticated/i);
assert.match(privilegeAlignment, /grant select, insert, update, delete on table public\.services to authenticated/i);
assert.doesNotMatch(privilegeAlignment, /grant all on table public\.salons to authenticated/i);
assert.doesNotMatch(privilegeAlignment, /grant all on table public\.services to authenticated/i);
assert.ok(releaseRecords.some(m => m.file === '20261203093600_shared_catalog_privilege_alignment.sql'));
assert.match(ownerRpcGrant, /grant execute on function public\.nexora_save_owner_workspace\(jsonb\) to authenticated, service_role/i);
assert.match(ownerRpcGrant, /from public, anon/i);
assert.ok(releaseRecords.some(m => m.file === '20261203093700_owner_workspace_rpc_service_grant.sql'));





// A production-only retimestamp must preserve the exact reviewed SQL.
for (const migration of releaseRecords.filter(m => m.original_file)) {
  assert.equal(migration.archived_file, 'supabase/reconciled-migrations/' + migration.original_file);
  assert.equal(readFileSync('supabase/migrations/' + migration.file, 'utf8'), readFileSync(migration.archived_file, 'utf8'), 'retimestamped SQL must be byte-identical to its reviewed archive');
}

console.log('PASS: manual production schema reconciliation, owner-only RLS, immutable financial ledgers and applied/pending migration ledger.');
