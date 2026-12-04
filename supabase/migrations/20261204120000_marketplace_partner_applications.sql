begin;

-- A dedicated zero-subscription catalogue entry, outside the monthly and
-- yearly checkout catalogue. The version is referenced by applications.
insert into studioflow_commercial.plan_versions
  (plan_key, version, billing_period, currency, price_paise, entitlements)
select 'marketplace_partner', 1, 'partner', 'INR', 0,
  jsonb_set(
    jsonb_set(free.entitlements, '{commission_bps}', '1000'::jsonb),
    '{features,payments}', 'true'::jsonb
  )
from studioflow_commercial.plan_versions free
where free.plan_key = 'free' and free.billing_period = 'legacy'
order by free.version desc
limit 1
on conflict (plan_key, version, billing_period) do nothing;

-- An application records commercial interest without changing the owner's
-- current term or making their bookings eligible for commission.
create function public.studioflow_request_marketplace_partner()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  actor uuid := auth.uid();
  requested_at timestamptz;
  partner_plan_id uuid;
begin
  if actor is null or public.studioflow_is_salon_owner(actor) is not true then
    raise exception 'WORKSPACE_ACCESS_DENIED' using errcode = '42501';
  end if;

  perform 1 from public.studioflow_accounts
  where user_id = actor
  for update;

  if not found then
    raise exception 'WORKSPACE_NOT_FOUND';
  end if;

  select id into strict partner_plan_id
  from studioflow_commercial.plan_versions
  where plan_key = 'marketplace_partner' and billing_period = 'partner'
    and version = 1 and price_paise = 0 and entitlements->>'commission_bps' = '1000';

  insert into studioflow_commercial.audit_events
    (owner_id, actor_id, event_type, subject_id, request_key)
  values
    (actor, actor, 'marketplace_partner.applied', partner_plan_id, 'marketplace-partner-application-v1')
  on conflict (owner_id, request_key) do nothing;

  select recorded_at into strict requested_at
  from studioflow_commercial.audit_events
  where owner_id = actor and request_key = 'marketplace-partner-application-v1';

  return jsonb_build_object('status', 'pending_review', 'requested_at', requested_at);
end;
$$;

revoke all on function public.studioflow_request_marketplace_partner() from public, anon;
grant execute on function public.studioflow_request_marketplace_partner() to authenticated;

commit;
