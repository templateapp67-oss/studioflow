-- Separate delivery age from future timestamp skew for Razorpay. Preserve the
-- service-only claim API and Meta's existing tolerance and duplicate behavior.
create or replace function public.studioflow_claim_webhook_event(
  p_provider text,
  p_event_id text,
  p_event_type text default null,
  p_created_at timestamptz default null,
  p_max_age_seconds integer default 300
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_max interval := (greatest(least(coalesce(p_max_age_seconds, 300), 86400), 1)) * interval '1 second';
  v_future_max interval := case when p_provider = 'razorpay'
    then least(v_max, interval '5 minutes') else v_max end;
  v_type text := nullif(left(btrim(coalesce(p_event_type, '')), 80), '');
  v_id bigint;
begin
  if p_provider is null or p_provider not in ('razorpay', 'meta_whatsapp') then
    raise exception 'Unknown webhook provider' using errcode = '22023';
  end if;
  if p_event_id is null or btrim(p_event_id) = '' or length(p_event_id) > 256 then
    raise exception 'Invalid webhook event id' using errcode = '22023';
  end if;

  if p_provider = 'razorpay' and p_created_at is null then
    raise exception 'Razorpay event timestamp required' using errcode = '22023';
  end if;

  -- Stale / not-yet-valid deliveries: record for audit, then refuse.
  if p_created_at is not null and p_created_at > v_now + v_future_max then
    insert into public.processed_webhook_events (provider, event_id, event_type, event_created_at, status)
    values (p_provider, btrim(p_event_id), v_type, p_created_at, 'stale')
    on conflict (provider, event_id) do nothing;
    return jsonb_build_object('claimed', false, 'reason', 'future');
  end if;
  if p_created_at is not null and p_created_at < v_now - v_max then
    insert into public.processed_webhook_events (provider, event_id, event_type, event_created_at, status)
    values (p_provider, btrim(p_event_id), v_type, p_created_at, 'stale')
    on conflict (provider, event_id) do nothing;
    return jsonb_build_object('claimed', false, 'reason', 'stale');
  end if;

  insert into public.processed_webhook_events (provider, event_id, event_type, event_created_at, status)
  values (p_provider, btrim(p_event_id), v_type, p_created_at, 'claimed')
  on conflict (provider, event_id) do nothing
  returning id into v_id;
  if v_id is not null then
    return jsonb_build_object('claimed', true, 'reason', null);
  end if;

  -- A crashed worker may reclaim an abandoned claim; a failed or previously
  -- refused (stale) row may be retried. Rows that reached 'processed' are
  -- never re-claimed.
  update public.processed_webhook_events
     set status = 'claimed',
         received_at = v_now,
         processed_at = null,
         event_type = coalesce(v_type, event_type),
         event_created_at = coalesce(p_created_at, event_created_at)
   where provider = p_provider
     and event_id = btrim(p_event_id)
     and (status in ('failed', 'stale')
          or (status = 'claimed' and received_at < v_now - interval '10 minutes'))
  returning id into v_id;
  if v_id is not null then
    return jsonb_build_object('claimed', true, 'reason', 'reclaimed');
  end if;

  -- A second delivery can arrive while the first is still working. Razorpay
  -- should retry until the original claim completes or its lease expires.
  if p_provider = 'razorpay' and exists (
    select 1 from public.processed_webhook_events
     where provider = p_provider and event_id = btrim(p_event_id) and status = 'claimed'
  ) then
    return jsonb_build_object('claimed', false, 'reason', 'in_progress');
  end if;

  return jsonb_build_object('claimed', false, 'reason', 'duplicate');
end;
$$;

revoke all on function public.studioflow_claim_webhook_event(text, text, text, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.studioflow_claim_webhook_event(text, text, text, timestamptz, integer) to service_role;
