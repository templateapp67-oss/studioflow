begin;

-- Review requests are consent records only. The enrollment RPC remains closed.
create function public.studioflow_request_marketplace_partner_review(
  p_agreement_version text,
  p_accepted boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  partner_plan_id uuid;
  review_event studioflow_commercial.audit_events%rowtype;
  agreement_key constant text := 'marketplace-partner-v1';
begin
  if actor is null or public.studioflow_is_salon_owner(actor) is not true then
    raise exception 'WORKSPACE_ACCESS_DENIED' using errcode = '42501';
  end if;

  if p_accepted is distinct from true or p_agreement_version is distinct from agreement_key then
    raise exception 'MARKETPLACE_PARTNER_AGREEMENT_REQUIRED' using errcode = '22023';
  end if;

  perform 1 from public.studioflow_accounts where user_id = actor for update;
  if not found then
    raise exception 'WORKSPACE_NOT_FOUND';
  end if;

  select id into strict partner_plan_id
  from studioflow_commercial.plan_versions
  where plan_key = 'marketplace_partner' and billing_period = 'partner'
    and version = 1 and price_paise = 0 and entitlements->>'commission_bps' = '1000';

  insert into studioflow_commercial.audit_events (owner_id, actor_id, event_type, subject_id, request_key)
  values (actor, actor, 'marketplace_partner.review_requested', partner_plan_id, agreement_key)
  on conflict (owner_id, request_key) do nothing;

  select * into strict review_event
  from studioflow_commercial.audit_events
  where owner_id = actor and request_key = agreement_key
    and event_type = 'marketplace_partner.review_requested';

  return jsonb_build_object(
    'status', 'pending_review',
    'reference', review_event.id,
    'agreement_version', agreement_key,
    'accepted_at', review_event.recorded_at
  );
end;
$$;

revoke all on function public.studioflow_request_marketplace_partner_review(text, boolean) from public, anon;
grant execute on function public.studioflow_request_marketplace_partner_review(text, boolean) to authenticated;

commit;
