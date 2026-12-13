-- Durable, raw-payload webhook receipts and an independently authenticated worker claim.
-- This extends the existing live and Test Mode ledgers; it does not create parallel queues.
begin;

alter table studioflow_commercial.subscription_webhook_events
  add column if not exists raw_payload text;
alter table studioflow_commercial.subscription_test_webhook_events
  add column if not exists raw_payload text;

create index if not exists subscription_webhook_events_queue_idx
  on studioflow_commercial.subscription_webhook_events(status, received_at)
  where raw_payload is not null;
create index if not exists subscription_test_webhook_events_queue_idx
  on studioflow_commercial.subscription_test_webhook_events(status, received_at)
  where raw_payload is not null;

create or replace function studioflow_commercial.enqueue_subscription_webhook(
  p_provider_event_id text,
  p_event_type text,
  p_payload_sha256 text,
  p_raw_payload text
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_row studioflow_commercial.subscription_webhook_events%rowtype;
  v_payload jsonb;
begin
  if p_provider_event_id is null or length(p_provider_event_id) not between 4 and 255
     or p_event_type is null or length(p_event_type) not between 1 and 100
     or p_payload_sha256 is null or p_payload_sha256 !~ '^[0-9a-f]{64}$'
     or p_raw_payload is null or octet_length(convert_to(p_raw_payload, 'UTF8')) not between 1 and 65536 then
    raise exception 'INVALID_WEBHOOK_RECEIPT';
  end if;
  begin
    v_payload := p_raw_payload::jsonb;
  exception when others then
    raise exception 'INVALID_WEBHOOK_RECEIPT';
  end;
  if jsonb_typeof(v_payload) is distinct from 'object' or v_payload->>'event' is distinct from p_event_type then
    raise exception 'INVALID_WEBHOOK_RECEIPT';
  end if;

  insert into studioflow_commercial.subscription_webhook_events(
    provider,provider_event_id,event_type,payload_sha256,raw_payload,status,attempts,claimed_at
  ) values ('razorpay',p_provider_event_id,p_event_type,p_payload_sha256,p_raw_payload,'received',0,null)
  on conflict(provider,provider_event_id) do nothing
  returning * into v_row;

  if found then
    return jsonb_build_object('accepted',true,'duplicate',false,'status','received');
  end if;

  select * into v_row
    from studioflow_commercial.subscription_webhook_events
   where provider='razorpay' and provider_event_id=p_provider_event_id
   for update;
  if v_row.payload_sha256 <> p_payload_sha256
     or v_row.event_type <> p_event_type
     or (v_row.raw_payload is not null and v_row.raw_payload <> p_raw_payload) then
    raise exception 'WEBHOOK_EVENT_PAYLOAD_CONFLICT';
  end if;
  if v_row.raw_payload is null and v_row.status <> 'processed' then
    update studioflow_commercial.subscription_webhook_events
       set raw_payload=p_raw_payload
     where id=v_row.id;
  end if;
  return jsonb_build_object('accepted',true,'duplicate',true,'status',v_row.status);
end;
$function$;

create or replace function studioflow_commercial.claim_subscription_webhook_events(
  p_limit integer default 1
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare v_events jsonb;
begin
  if p_limit is null or p_limit not between 1 and 10 then
    raise exception 'INVALID_WEBHOOK_CLAIM_LIMIT';
  end if;
  with candidates as (
    select id
      from studioflow_commercial.subscription_webhook_events
     where raw_payload is not null
       and (status in ('received','failed') or
            (status='processing' and claimed_at < clock_timestamp()-interval '5 minutes'))
     order by received_at,id
     for update skip locked
     limit p_limit
  ), claimed as (
    update studioflow_commercial.subscription_webhook_events e
       set status='processing',attempts=e.attempts+1,claimed_at=clock_timestamp(),last_error=null
      from candidates c
     where e.id=c.id
     returning e.provider_event_id,e.event_type,e.payload_sha256,e.raw_payload,e.received_at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'provider_event_id',provider_event_id,
    'event_type',event_type,
    'payload_sha256',payload_sha256,
    'raw_payload',raw_payload
  ) order by received_at), '[]'::jsonb)
    into v_events
    from claimed;
  return jsonb_build_object('events',v_events);
end;
$function$;

create or replace function studioflow_commercial.enqueue_subscription_test_webhook(
  p_provider_event_id text,
  p_event_type text,
  p_payload_sha256 text,
  p_raw_payload text
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_row studioflow_commercial.subscription_test_webhook_events%rowtype;
  v_payload jsonb;
begin
  if p_provider_event_id is null or length(p_provider_event_id) not between 4 and 255
     or p_event_type is null or length(p_event_type) not between 1 and 100
     or p_payload_sha256 is null or p_payload_sha256 !~ '^[0-9a-f]{64}$'
     or p_raw_payload is null or octet_length(convert_to(p_raw_payload, 'UTF8')) not between 1 and 65536 then
    raise exception 'INVALID_TEST_WEBHOOK_RECEIPT';
  end if;
  begin
    v_payload := p_raw_payload::jsonb;
  exception when others then
    raise exception 'INVALID_TEST_WEBHOOK_RECEIPT';
  end;
  if jsonb_typeof(v_payload) is distinct from 'object' or v_payload->>'event' is distinct from p_event_type then
    raise exception 'INVALID_TEST_WEBHOOK_RECEIPT';
  end if;

  insert into studioflow_commercial.subscription_test_webhook_events(
    provider,provider_event_id,event_type,payload_sha256,raw_payload,status,attempts,claimed_at
  ) values ('razorpay',p_provider_event_id,p_event_type,p_payload_sha256,p_raw_payload,'received',0,null)
  on conflict(provider,provider_event_id) do nothing
  returning * into v_row;

  if found then
    return jsonb_build_object('accepted',true,'duplicate',false,'status','received');
  end if;

  select * into v_row
    from studioflow_commercial.subscription_test_webhook_events
   where provider='razorpay' and provider_event_id=p_provider_event_id
   for update;
  if v_row.payload_sha256 <> p_payload_sha256
     or v_row.event_type <> p_event_type
     or (v_row.raw_payload is not null and v_row.raw_payload <> p_raw_payload) then
    raise exception 'TEST_WEBHOOK_EVENT_PAYLOAD_CONFLICT';
  end if;
  if v_row.raw_payload is null and v_row.status <> 'processed' then
    update studioflow_commercial.subscription_test_webhook_events
       set raw_payload=p_raw_payload
     where id=v_row.id;
  end if;
  return jsonb_build_object('accepted',true,'duplicate',true,'status',v_row.status);
end;
$function$;

create or replace function studioflow_commercial.claim_subscription_test_webhook_events(
  p_limit integer default 1
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare v_events jsonb;
begin
  if p_limit is null or p_limit not between 1 and 10 then
    raise exception 'INVALID_TEST_WEBHOOK_CLAIM_LIMIT';
  end if;
  with candidates as (
    select id
      from studioflow_commercial.subscription_test_webhook_events
     where raw_payload is not null
       and (status in ('received','failed') or
            (status='processing' and claimed_at < clock_timestamp()-interval '5 minutes'))
     order by received_at,id
     for update skip locked
     limit p_limit
  ), claimed as (
    update studioflow_commercial.subscription_test_webhook_events e
       set status='processing',attempts=e.attempts+1,claimed_at=clock_timestamp(),last_error=null
      from candidates c
     where e.id=c.id
     returning e.provider_event_id,e.event_type,e.payload_sha256,e.raw_payload,e.received_at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'provider_event_id',provider_event_id,
    'event_type',event_type,
    'payload_sha256',payload_sha256,
    'raw_payload',raw_payload
  ) order by received_at), '[]'::jsonb)
    into v_events
    from claimed;
  return jsonb_build_object('events',v_events);
end;
$function$;

-- Remove customer/payment payload text immediately after successful processing;
-- hashes and non-sensitive ledger metadata remain available for idempotency/audit.
create or replace function studioflow_commercial.finish_subscription_webhook_event(
  p_provider_event_id text,p_processed boolean,p_error text default null
) returns boolean language plpgsql security definer set search_path = ''
as $function$
begin
  update studioflow_commercial.subscription_webhook_events
     set status=case when p_processed then 'processed' else 'failed' end,
         processed_at=case when p_processed then clock_timestamp() else null end,
         last_error=case when p_processed then null else left(coalesce(p_error,'PROCESSING_FAILED'),200) end,
         raw_payload=case when p_processed then null else raw_payload end
   where provider='razorpay' and provider_event_id=p_provider_event_id;
  return found;
end;
$function$;

create or replace function studioflow_commercial.finish_subscription_test_webhook_event(
  p_provider_event_id text,p_processed boolean,p_error text default null
) returns boolean language plpgsql security definer set search_path = ''
as $function$
begin
  update studioflow_commercial.subscription_test_webhook_events
     set status=case when p_processed then 'processed' else 'failed' end,
         processed_at=case when p_processed then clock_timestamp() else null end,
         last_error=case when p_processed then null else left(coalesce(p_error,'PROCESSING_FAILED'),200) end,
         raw_payload=case when p_processed then null else raw_payload end
   where provider='razorpay' and provider_event_id=p_provider_event_id;
  return found;
end;
$function$;

create or replace function public.enqueue_subscription_webhook(
  p_provider_event_id text,p_event_type text,p_payload_sha256 text,p_raw_payload text
) returns jsonb language sql security invoker set search_path = ''
as $function$ select studioflow_commercial.enqueue_subscription_webhook($1,$2,$3,$4); $function$;
create or replace function public.claim_subscription_webhook_events(p_limit integer default 1)
returns jsonb language sql security invoker set search_path = ''
as $function$ select studioflow_commercial.claim_subscription_webhook_events($1); $function$;
create or replace function public.enqueue_subscription_test_webhook(
  p_provider_event_id text,p_event_type text,p_payload_sha256 text,p_raw_payload text
) returns jsonb language sql security invoker set search_path = ''
as $function$ select studioflow_commercial.enqueue_subscription_test_webhook($1,$2,$3,$4); $function$;
create or replace function public.claim_subscription_test_webhook_events(p_limit integer default 1)
returns jsonb language sql security invoker set search_path = ''
as $function$ select studioflow_commercial.claim_subscription_test_webhook_events($1); $function$;

revoke all on function studioflow_commercial.finish_subscription_webhook_event(text,boolean,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.enqueue_subscription_webhook(text,text,text,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.claim_subscription_webhook_events(integer) from public,anon,authenticated;
revoke all on function studioflow_commercial.enqueue_subscription_test_webhook(text,text,text,text) from public,anon,authenticated;
revoke all on function studioflow_commercial.claim_subscription_test_webhook_events(integer) from public,anon,authenticated;
revoke all on function public.enqueue_subscription_webhook(text,text,text,text) from public,anon,authenticated;
revoke all on function public.claim_subscription_webhook_events(integer) from public,anon,authenticated;
revoke all on function public.enqueue_subscription_test_webhook(text,text,text,text) from public,anon,authenticated;
revoke all on function public.claim_subscription_test_webhook_events(integer) from public,anon,authenticated;

grant execute on function studioflow_commercial.finish_subscription_webhook_event(text,boolean,text) to service_role;
grant execute on function studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text) to service_role;
grant execute on function studioflow_commercial.enqueue_subscription_webhook(text,text,text,text) to service_role;
grant execute on function studioflow_commercial.claim_subscription_webhook_events(integer) to service_role;
grant execute on function studioflow_commercial.enqueue_subscription_test_webhook(text,text,text,text) to service_role;
grant execute on function studioflow_commercial.claim_subscription_test_webhook_events(integer) to service_role;
grant execute on function public.enqueue_subscription_webhook(text,text,text,text) to service_role;
grant execute on function public.claim_subscription_webhook_events(integer) to service_role;
grant execute on function public.enqueue_subscription_test_webhook(text,text,text,text) to service_role;
grant execute on function public.claim_subscription_test_webhook_events(integer) to service_role;

commit;
