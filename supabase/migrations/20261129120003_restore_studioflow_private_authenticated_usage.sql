-- Restore browser-role USAGE on studioflow_private for the public wrappers.
--
-- Production recorded 20261129055123 and 20261129120000 (payment worker
-- schedule) which both ran:
--
--   revoke all on schema studioflow_private from public, anon, authenticated;
--   grant usage on schema studioflow_private to service_role;
--
-- Every public StudioFlow entry point that signed-in customers and owners
-- actually call is SECURITY INVOKER and routes into studioflow_private:
--
--   studioflow_available_slots, studioflow_branch_available_slots,
--   studioflow_branch_android_slots, studioflow_book, studioflow_branch_book,
--   studioflow_coupon_book, studioflow_branch_coupon_book,
--   studioflow_coupon_quote, studioflow_ensure_account,
--   studioflow_save_workspace, studioflow_publish, studioflow_update_booking,
--   studioflow_validate_ref
--
-- With USAGE revoked those calls fail with SQLSTATE 42501
-- ("permission denied for schema studioflow_private"), which breaks booking,
-- slot availability, workspace save/publish, referral validation and booking
-- cancel/complete for authenticated users. The owner dashboards have to load.
--
-- This migration restores exactly the privilege the applied worker schedule
-- removed and nothing else: USAGE on the schema only. No table, function,
-- sequence or default-privilege grant is re-created, so RLS and every
-- per-function EXECUTE grant stays exactly as recorded. `anon` deliberately
-- remains without USAGE because it is not part of the StudioFlow customer
-- surface (customers always sign in first).
--
-- Idempotent: re-running is a no-op.

grant usage on schema studioflow_private to authenticated;

-- Security regression guard: schema USAGE is the only privilege this repair
-- may add. These relations exist precisely so browser roles cannot reach them
-- directly (the payment worker holds a Vault-backed token hash and the Tawk
-- private tables hold connection secrets), so fail the migration — and with it
-- the dry-run or apply — if any of them is ever exposed to `authenticated`.
do $$
declare
  exposed integer;
begin
  -- to_regclass keeps the guard valid on a target that has not created one of
  -- the optional private schemas yet.
  select count(*) into exposed
  from (values (to_regclass('studioflow_private.payment_worker')),
               (to_regclass('studioflow_tawk_private.property_mappings')),
               (to_regclass('studioflow_tawk_private.widget_connections'))) as targets(rel)
  where rel is not null
    and (has_table_privilege('authenticated', rel, 'SELECT')
      or has_table_privilege('authenticated', rel, 'INSERT')
      or has_table_privilege('authenticated', rel, 'UPDATE')
      or has_table_privilege('authenticated', rel, 'DELETE'));
  if exposed > 0 then
    raise exception 'browser roles must not read or write % private relation(s) directly', exposed
      using errcode = '42501';
  end if;
end $$;
