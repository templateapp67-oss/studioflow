-- Read-only post-apply verification queries for the 2026-12-17 independent audit.
-- Run only after an owner-approved migration release, first in a disposable/staging
-- database and later as read-only checks after production deployment. This file is
-- not an executable migration and must never be passed to `supabase db push`.
--
-- Result sets 1-3 are the staff privacy contract. Result sets 4-5 inventory all
-- audit-listed absences; feature drafts and explicitly gated dependencies will
-- remain absent until their own reviewed migrations are approved and applied.

-- 1) Column-level contract. Expected: every public projection column is readable
-- by anon/authenticated; every sensitive column below is unreadable by both roles.
with expected(column_name, public_projection) as (
  values
    ('id', true), ('salon_id', true), ('name', true), ('full_name', true),
    ('role_title', true), ('bio', true), ('profile_photo_url', true),
    ('is_active', true), ('is_public', true), ('deleted_at', true),
    ('display_order', true), ('primary_role', true),
    ('phone', false), ('email', false), ('mobile', false),
    ('commission_rate', false), ('commission_percent', false),
    ('base_salary', false), ('monthly_allowance', false),
    ('auth_user_id', false), ('app_access_role', false), ('editor_key', false),
    ('employment_status', false), ('hide_mobile_public', false)
)
select
  column_name,
  public_projection,
  has_column_privilege('anon', 'public.staff', column_name, 'SELECT') as anon_can_select,
  has_column_privilege('authenticated', 'public.staff', column_name, 'SELECT') as authenticated_can_select,
  case
    when public_projection then
      has_column_privilege('anon', 'public.staff', column_name, 'SELECT')
      and has_column_privilege('authenticated', 'public.staff', column_name, 'SELECT')
    else
      not has_column_privilege('anon', 'public.staff', column_name, 'SELECT')
      and not has_column_privilege('authenticated', 'public.staff', column_name, 'SELECT')
  end as contract_pass
from expected
order by public_projection desc, column_name;

-- 2) Table DML contract. Expected: authenticated has INSERT/UPDATE/DELETE;
-- anon and PUBLIC do not. DML is safe only together with the owner-only RLS policy.
select
  has_table_privilege('anon', 'public.staff', 'INSERT') as anon_insert,
  has_table_privilege('anon', 'public.staff', 'UPDATE') as anon_update,
  has_table_privilege('anon', 'public.staff', 'DELETE') as anon_delete,
  has_table_privilege('authenticated', 'public.staff', 'INSERT') as authenticated_insert,
  has_table_privilege('authenticated', 'public.staff', 'UPDATE') as authenticated_update,
  has_table_privilege('authenticated', 'public.staff', 'DELETE') as authenticated_delete;

-- 3) RLS/policy and payroll-RPC contract. Expected: RLS enabled; staff_owner_all
-- applies to authenticated with identical owner checks for USING and WITH CHECK;
-- the broad public-read policy is absent; the payroll RPC is SECURITY DEFINER,
-- pins search_path=public, is not executable by anon, and is executable by auth.
select
  c.relrowsecurity as rls_enabled,
  exists (
    select 1 from pg_policies p
    where p.schemaname = 'public' and p.tablename = 'staff'
      and p.policyname = 'staff_owner_all' and p.cmd = 'ALL'
      and p.roles = array['authenticated']::name[]
      and p.qual ilike '%is_my_salon%'
      and p.with_check ilike '%is_my_salon%'
  ) as owner_all_policy_scopes_both_directions,
  not exists (
    select 1 from pg_policies p
    where p.schemaname = 'public' and p.tablename = 'staff'
      and p.policyname = 'staff_public_read'
  ) as broad_staff_public_read_removed,
  coalesce(payroll.prosecdef, false) as payroll_is_security_definer,
  coalesce(payroll.proconfig @> array['search_path=public']::text[], false) as payroll_search_path_is_public,
  coalesce(not has_function_privilege('anon', payroll.oid, 'EXECUTE'), false) as anon_cannot_execute_payroll,
  coalesce(has_function_privilege('authenticated', payroll.oid, 'EXECUTE'), false) as authenticated_can_execute_payroll
from pg_class c
join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
left join pg_proc payroll on payroll.oid = to_regprocedure('public.staff_payroll_owner_staff(uuid)')
where c.relname = 'staff';

-- 4) Audit RPC inventory: returns one row for each of the 32 observed missing RPC
-- names and whether at least one public overload exists. Do not mistake repository
-- source or a partially approved rollout for live catalog presence.
with expected(name) as (
  values
    ('create_branch_booking'),
    ('get_aura_editable_salon_id'),
    ('get_branch_available_slots'),
    ('studioflow_academy_enquire_with_city'),
    ('studioflow_academy_enquiry_set_status'),
    ('studioflow_clinic_enquire'),
    ('studioflow_owner_walk_in'),
    ('studioflow_prism_enquire'),
    ('studioflow_prism_moderate_review'),
    ('studioflow_prism_newsletter'),
    ('studioflow_prism_site'),
    ('studioflow_save_booking_message'),
    ('staff_payroll_owner_staff'),
    ('studioflow_ziya_admin_adjust_points'),
    ('studioflow_ziya_admin_dashboard'),
    ('studioflow_ziya_admin_delete_loyalty_reward'),
    ('studioflow_ziya_admin_delete_promotion'),
    ('studioflow_ziya_admin_save_loyalty_reward'),
    ('studioflow_ziya_admin_save_loyalty_settings'),
    ('studioflow_ziya_admin_save_promotion'),
    ('studioflow_ziya_public_offers_and_loyalty'),
    ('studioflow_ziya_redeem_loyalty_reward'),
    ('studioflow_ziya_submit_enquiry'),
    ('get_subscription_billing_profile_for_checkout'),
    ('get_subscription_invoice_generation_context'),
    ('queue_subscription_operational_alert'),
    ('record_subscription_recurring_invoice_context'),
    ('studioflow_customer_catalog_gstins'),
    ('studioflow_owner_has_expense_access'),
    ('studioflow_owner_subscription_test_receipts'),
    ('studioflow_snapshot_subscription_order'),
    ('studioflow_subscription_order_status')
)
select
  expected.name as rpc_name,
  count(p.oid) > 0 as present_in_public_catalog,
  coalesce(bool_or(p.prosecdef), false) as any_overload_security_definer,
  coalesce(bool_and(
    not p.prosecdef
    or p.proconfig @> array['search_path=public']::text[]
  ), true) as all_security_definer_overloads_pin_public_search_path
from expected
left join pg_proc p on p.pronamespace = 'public'::regnamespace and p.proname = expected.name
group by expected.name
order by expected.name;

-- 5) Audit relation inventory: seven app relations plus the backend-only clinic
-- service audit relation. Expected presence is release-scope dependent; the
-- optional accounts-backup table and quarantined feature drafts are not automatic.
with expected(name, release_note) as (
  values
    ('studioflow_academy_enquiries', 'feature draft/backend SQL; needs reviewed migration'),
    ('studioflow_accounts_backup', 'optional snapshot runbook; require explicit approval'),
    ('studioflow_clinic_enquiries', 'backend SQL; needs reviewed migration'),
    ('studioflow_enquiries', 'Prism feature draft; needs reviewed migration'),
    ('studioflow_newsletter_subscribers', 'Prism feature draft; needs reviewed migration'),
    ('studioflow_offers', 'Prism feature draft; needs reviewed migration'),
    ('studioflow_owner_expenses', 'approved-pending migration 20261214200000'),
    ('studioflow_clinic_service_audit', 'backend-only trigger dependency; needs reviewed migration')
)
select
  expected.name as relation_name,
  to_regclass(format('public.%I', expected.name)) is not null as present_in_public_catalog,
  expected.release_note
from expected
order by expected.name;
