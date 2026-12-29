-- Reconcile the live payment-order MFA policy with the original
-- StudioFlow Auth access-hardening migration. Payment records remain private;
-- the service_role grants used by payment/webhook workers are not changed.
begin;

alter table public.studioflow_payment_orders enable row level security;
drop policy if exists studioflow_verified_mfa on public.studioflow_payment_orders;
create policy studioflow_verified_mfa
  on public.studioflow_payment_orders
  as restrictive
  for all
  to authenticated
  using ((select studioflow_private.mfa_session_allowed()))
  with check ((select studioflow_private.mfa_session_allowed()));

do $verification$
begin
  if not has_table_privilege('service_role', 'public.studioflow_payment_orders', 'SELECT')
     or not has_table_privilege('service_role', 'public.studioflow_payment_orders', 'INSERT')
     or not has_table_privilege('service_role', 'public.studioflow_payment_orders', 'UPDATE')
     or not has_table_privilege('service_role', 'public.studioflow_payment_orders', 'DELETE') then
    raise exception 'Service-role payment worker privileges must remain intact';
  end if;
  if not exists (
    select 1
    from pg_catalog.pg_policy p
    where p.polrelid = 'public.studioflow_payment_orders'::regclass
      and p.polname = 'studioflow_verified_mfa'
      and p.polpermissive is false
  ) then
    raise exception 'Payment-order MFA policy was not installed as RESTRICTIVE';
  end if;
end
$verification$;

notify pgrst, 'reload schema';
commit;
