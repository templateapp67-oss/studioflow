-- Reconcile the durable webhook tables with the existing tokenized dispatch
-- queue and expose one claim/finalize/retry protocol for Live and Test events.
begin;

alter table studioflow_commercial.subscription_webhook_events
  add column if not exists retry_count integer,
  add column if not exists next_retry_at timestamptz,
  add column if not exists dispatch_status text,
  add column if not exists dispatch_token uuid,
  add column if not exists dispatch_expires_at timestamptz,
  add column if not exists dispatch_error text,
  add column if not exists dispatch_completed_at timestamptz,
  add column if not exists last_dispatch_at timestamptz,
  add column if not exists processing_result jsonb;
alter table studioflow_commercial.subscription_test_webhook_events
  add column if not exists retry_count integer,
  add column if not exists next_retry_at timestamptz,
  add column if not exists dispatch_status text,
  add column if not exists dispatch_token uuid,
  add column if not exists dispatch_expires_at timestamptz,
  add column if not exists dispatch_error text,
  add column if not exists dispatch_completed_at timestamptz,
  add column if not exists last_dispatch_at timestamptz,
  add column if not exists processing_result jsonb;

update studioflow_commercial.subscription_webhook_events
   set retry_count=coalesce(retry_count,0),
       dispatch_status=case when dispatch_status is null or dispatch_status='legacy'
         then case when status='processed' then 'completed'
                   when raw_payload is null then 'legacy'
                   when status='failed' then 'retry' else 'queued' end
         else dispatch_status end,
       next_retry_at=case when raw_payload is not null and status<>'processed'
                          then coalesce(next_retry_at,clock_timestamp()) else next_retry_at end;
update studioflow_commercial.subscription_test_webhook_events
   set retry_count=coalesce(retry_count,0),
       dispatch_status=case when dispatch_status is null or dispatch_status='legacy'
         then case when status='processed' then 'completed'
                   when raw_payload is null then 'legacy'
                   when status='failed' then 'retry' else 'queued' end
         else dispatch_status end,
       next_retry_at=case when raw_payload is not null and status<>'processed'
                          then coalesce(next_retry_at,clock_timestamp()) else next_retry_at end;

alter table studioflow_commercial.subscription_webhook_events
  alter column retry_count set default 0,
  alter column retry_count set not null,
  alter column dispatch_status set default 'queued',
  alter column dispatch_status set not null;
alter table studioflow_commercial.subscription_test_webhook_events
  alter column retry_count set default 0,
  alter column retry_count set not null,
  alter column dispatch_status set default 'queued',
  alter column dispatch_status set not null;

DO $constraints$
declare v_table text; v_name text;
begin
  foreach v_table in array array['subscription_webhook_events','subscription_test_webhook_events'] loop
    v_name:=v_table||'_retry_count_check';
    if not exists(select 1 from pg_constraint where conrelid=('studioflow_commercial.'||v_table)::regclass and conname=v_name) then
      execute format('alter table studioflow_commercial.%I add constraint %I check (retry_count>=0)',v_table,v_name);
    end if;
    v_name:=v_table||'_dispatch_status_check';
    if not exists(select 1 from pg_constraint where conrelid=('studioflow_commercial.'||v_table)::regclass and conname=v_name) then
      execute format('alter table studioflow_commercial.%I add constraint %I check (dispatch_status in (''legacy'',''queued'',''processing'',''retry'',''completed'',''dead_letter'',''review''))',v_table,v_name);
    end if;
  end loop;
end;
$constraints$;

create index if not exists subscription_webhook_dispatch_due_idx
  on studioflow_commercial.subscription_webhook_events(dispatch_status,next_retry_at,received_at)
  where raw_payload is not null;
create index if not exists subscription_test_webhook_dispatch_due_idx
  on studioflow_commercial.subscription_test_webhook_events(dispatch_status,next_retry_at,received_at)
  where raw_payload is not null;

-- Reconcile the already provisioned one-minute Cron dispatcher with the actual
-- Edge Function slug, worker action, and header. Keep the existing schedule
-- untouched; Phase 07 owns activation and secret provisioning.
create or replace function studioflow_commercial.dispatch_subscription_webhook_worker()
returns void language plpgsql security definer set search_path = ''
as $function$
declare v_token text; v_pending boolean;
begin
  select exists (
    select 1 from studioflow_commercial.subscription_webhook_events
     where raw_payload is not null
       and ((dispatch_status in ('queued','retry') and coalesce(next_retry_at,clock_timestamp()) <= clock_timestamp())
         or (dispatch_status='processing' and dispatch_expires_at <= clock_timestamp()))
    union all
    select 1 from studioflow_commercial.subscription_test_webhook_events
     where raw_payload is not null
       and ((dispatch_status in ('queued','retry') and coalesce(next_retry_at,clock_timestamp()) <= clock_timestamp())
         or (dispatch_status='processing' and dispatch_expires_at <= clock_timestamp()))
  ) into v_pending;
  if not v_pending then return; end if;

  select decrypted_secret into v_token
    from vault.decrypted_secrets
   where name='studioflow_subscription_webhook_worker'
   limit 1;
  if v_token is null or length(v_token)<32 then
    raise warning 'SUBSCRIPTION_WEBHOOK_WORKER_NOT_CONFIGURED';
    return;
  end if;

  perform net.http_post(
    url := 'https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/studioflow-subscriptions',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'x-subscription-webhook-worker-token',v_token
    ),
    body := jsonb_build_object('action','process_subscription_webhook_events'),
    timeout_milliseconds := 120000
  );
end;
$function$;
revoke all on function studioflow_commercial.dispatch_subscription_webhook_worker() from public,anon,authenticated,service_role;
grant execute on function studioflow_commercial.dispatch_subscription_webhook_worker() to postgres;

-- No-side-effect Phase 07 probe. It posts only the Vault-held credential to
-- the Edge Function's token-check action; callers receive a request ID, never
-- the credential. Check net._http_response.status_code/body for HTTP 200 and
-- {"authorized":true} before relying on the active Cron schedule.
create or replace function studioflow_commercial.verify_subscription_webhook_worker_token()
returns bigint language plpgsql security definer set search_path = ''
as $verify$
declare v_token text; v_request_id bigint;
begin
  select decrypted_secret into v_token
    from vault.decrypted_secrets
   where name='studioflow_subscription_webhook_worker'
   limit 1;
  if v_token is null or length(v_token)<32 then
    raise exception 'SUBSCRIPTION_WEBHOOK_WORKER_VAULT_SECRET_MISSING';
  end if;
  select net.http_post(
    url := 'https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/studioflow-subscriptions',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'x-subscription-webhook-worker-token',v_token
    ),
    body := jsonb_build_object('action','verify_subscription_webhook_worker_token'),
    timeout_milliseconds := 10000
  ) into v_request_id;
  return v_request_id;
end;
$verify$;
revoke all on function studioflow_commercial.verify_subscription_webhook_worker_token() from public,anon,authenticated,service_role;
grant execute on function studioflow_commercial.verify_subscription_webhook_worker_token() to postgres;

-- Preserve the currently deployed unified five-argument ingress RPC during
-- Edge version cutover, but route it through the same validated Live/Test
-- enqueue implementations so there is never a second receipt write path.
create or replace function public.enqueue_subscription_webhook(
  p_mode text,p_event_id text,p_event_type text,p_payload_hash text,p_raw_payload text
) returns jsonb language plpgsql security definer set search_path = ''
as $compat$
begin
  if p_mode='live' then
    return public.enqueue_subscription_webhook(p_event_id,p_event_type,p_payload_hash,p_raw_payload);
  elsif p_mode='test' then
    return public.enqueue_subscription_test_webhook(p_event_id,p_event_type,p_payload_hash,p_raw_payload);
  end if;
  raise exception 'INVALID_GATEWAY_MODE';
end;
$compat$;
revoke all on function public.enqueue_subscription_webhook(text,text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.enqueue_subscription_webhook(text,text,text,text,text) to service_role;

create or replace function public.claim_subscription_webhook_dispatch(p_mode text)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare v_table regclass; v_job record; v_token uuid:=gen_random_uuid();
begin
  if p_mode='live' then
    v_table:='studioflow_commercial.subscription_webhook_events'::regclass;
  elsif p_mode='test' then
    v_table:='studioflow_commercial.subscription_test_webhook_events'::regclass;
  else raise exception 'INVALID_GATEWAY_MODE'; end if;

  execute format(
    'update %s set dispatch_status=''dead_letter'',dispatch_error=''RETRY_LIMIT_EXCEEDED'',dispatch_token=null,dispatch_expires_at=null,next_retry_at=null,status=''failed'',last_error=''RETRY_LIMIT_EXCEEDED'' where raw_payload is not null and retry_count>=20 and (dispatch_status in (''queued'',''retry'') or (dispatch_status=''processing'' and dispatch_expires_at<=clock_timestamp()))',
    v_table
  );
  execute format(
    'with candidate as (select id from %s where raw_payload is not null and retry_count<20 and ((dispatch_status in (''queued'',''retry'') and coalesce(next_retry_at,clock_timestamp())<=clock_timestamp()) or (dispatch_status=''processing'' and dispatch_expires_at<=clock_timestamp())) order by next_retry_at nulls first,received_at,id for update skip locked limit 1) update %s e set status=''processing'',attempts=e.attempts+1,claimed_at=clock_timestamp(),dispatch_status=''processing'',dispatch_token=$1,dispatch_expires_at=clock_timestamp()+interval ''10 minutes'',last_dispatch_at=clock_timestamp(),retry_count=e.retry_count+1,last_error=null,dispatch_error=null from candidate c where e.id=c.id returning e.id,e.provider_event_id,e.event_type,e.payload_sha256,e.raw_payload,e.retry_count,e.dispatch_token,e.status',
    v_table,v_table
  ) into v_job using v_token;
  if v_job.id is null then return null; end if;
  return to_jsonb(v_job);
end;
$function$;

create or replace function public.finish_subscription_webhook_dispatch(
  p_mode text,p_id uuid,p_dispatch_token uuid,p_result text,p_error text,p_processing_result jsonb
) returns boolean language plpgsql security definer set search_path = ''
as $function$
declare v_table regclass; v_affected integer; v_error text;
begin
  if p_mode='live' then
    v_table:='studioflow_commercial.subscription_webhook_events'::regclass;
  elsif p_mode='test' then
    v_table:='studioflow_commercial.subscription_test_webhook_events'::regclass;
  else raise exception 'INVALID_GATEWAY_MODE'; end if;
  if p_id is null or p_dispatch_token is null or p_result is null or p_result not in ('completed','retry','dead_letter','review')
     or (p_result='completed' and jsonb_typeof(p_processing_result) is distinct from 'object') then
    raise exception 'INVALID_WEBHOOK_DISPATCH_FINISH';
  end if;
  v_error:=case when p_error is null then null
    when p_error ~ '^[A-Z0-9_:-]{1,120}$' then p_error else 'WEBHOOK_PROCESSING_FAILED' end;
  execute format(
    'update %s set dispatch_status=case when $3=''retry'' and retry_count>=20 then ''dead_letter'' else $3 end,dispatch_error=case when $3=''completed'' then null else $4 end,dispatch_completed_at=case when $3=''completed'' then clock_timestamp() else null end,processing_result=case when $3=''completed'' then $5 else null end,next_retry_at=case when $3=''retry'' and retry_count<20 then clock_timestamp()+make_interval(secs=>least(3600,(30*power(2,least(retry_count,7)))::integer)) else null end,dispatch_token=null,dispatch_expires_at=null,status=case when $3=''completed'' then ''processed'' else ''failed'' end,processed_at=case when $3=''completed'' then clock_timestamp() else null end,last_error=case when $3=''completed'' then null else $4 end where id=$1 and dispatch_token=$2 and dispatch_status=''processing''',
    v_table
  ) using p_id,p_dispatch_token,p_result,v_error,p_processing_result;
  get diagnostics v_affected=row_count;
  return v_affected=1;
end;
$function$;

create table if not exists studioflow_commercial.subscription_webhook_requeue_audit (
  id bigint generated always as identity primary key,
  gateway_mode text not null check(gateway_mode in ('live','test')),
  event_row_id uuid not null,
  provider_event_id text not null,
  requested_by uuid not null,
  reason_code text not null check(reason_code in ('operator_review','provider_recovered','data_reconciled','other')),
  requeued_at timestamptz not null default clock_timestamp()
);
revoke all on studioflow_commercial.subscription_webhook_requeue_audit from public,anon,authenticated,service_role;

create or replace function public.requeue_subscription_webhook(
  p_mode text,p_event_id text,p_actor uuid,p_reason_code text
) returns boolean language plpgsql security definer set search_path = ''
as $function$
declare v_table regclass; v_affected integer; v_event_id uuid;
begin
  if p_mode='live' then
    v_table:='studioflow_commercial.subscription_webhook_events'::regclass;
  elsif p_mode='test' then
    v_table:='studioflow_commercial.subscription_test_webhook_events'::regclass;
  else raise exception 'INVALID_GATEWAY_MODE'; end if;
  if p_actor is null or p_event_id is null or length(p_event_id) not between 4 and 255
     or p_reason_code not in ('operator_review','provider_recovered','data_reconciled','other') then
    raise exception 'INVALID_WEBHOOK_REQUEUE_REQUEST';
  end if;
  execute format(
    'update %s set dispatch_status=''queued'',retry_count=0,next_retry_at=clock_timestamp(),dispatch_error=null,dispatch_token=null,dispatch_expires_at=null,status=''received'',last_error=null,processed_at=null,processing_result=null where provider=''razorpay'' and provider_event_id=$1 and raw_payload is not null and dispatch_status in (''retry'',''dead_letter'',''review'') returning id',
    v_table
  ) into v_event_id using p_event_id;
  get diagnostics v_affected=row_count;
  if v_affected=1 then
    insert into studioflow_commercial.subscription_webhook_requeue_audit(
      gateway_mode,event_row_id,provider_event_id,requested_by,reason_code
    ) values(p_mode,v_event_id,p_event_id,p_actor,p_reason_code);
  end if;
  return v_affected=1;
end;
$function$;

-- The tokenized dispatcher is the sole worker claim/finalization path. Keep the
-- durable receipt RPCs, but disable the older tokenless claim/finalize grants.
revoke all on function public.claim_subscription_webhook_events(integer) from public,anon,authenticated,service_role;
revoke all on function public.claim_subscription_test_webhook_events(integer) from public,anon,authenticated,service_role;
DO $revoke_legacy_webhook_paths$ declare v_signature text;
begin
  foreach v_signature in array array[
    'public.claim_subscription_webhook_event(text,text,text)',
    'public.claim_subscription_test_webhook_event(text,text,text)',
    'public.finish_subscription_webhook_event(text,boolean,text)',
    'public.finish_subscription_test_webhook_event(text,boolean,text)',
    'studioflow_commercial.claim_subscription_webhook_event(text,text,text)',
    'studioflow_commercial.claim_subscription_test_webhook_event(text,text,text)',
    'studioflow_commercial.finish_subscription_webhook_event(text,boolean,text)',
    'studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text)',
    'public.requeue_subscription_webhook(text,text)'
  ] loop
    if to_regprocedure(v_signature) is not null then
      execute format('revoke all on function %s from public,anon,authenticated,service_role',v_signature);
    end if;
  end loop;
end $revoke_legacy_webhook_paths$;
revoke all on function studioflow_commercial.claim_subscription_webhook_events(integer) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.claim_subscription_test_webhook_events(integer) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.finish_subscription_webhook_event(text,boolean,text) from public,anon,authenticated,service_role;
revoke all on function studioflow_commercial.finish_subscription_test_webhook_event(text,boolean,text) from public,anon,authenticated,service_role;
revoke all on function public.claim_subscription_webhook_dispatch(text) from public,anon,authenticated,service_role;
-- Preserve the existing token-bound five-argument dispatcher API for deployed
-- callers; it delegates to the same atomic finalizer and records only a safe
-- completion summary. The new worker uses the six-argument result-aware form.
create or replace function public.finish_subscription_webhook_dispatch(
  p_mode text,p_id uuid,p_dispatch_token uuid,p_result text,p_error text default null
) returns boolean language sql security definer set search_path = ''
as $function$
  select public.finish_subscription_webhook_dispatch(
    p_mode,p_id,p_dispatch_token,p_result,p_error,
    case when p_result='completed' then jsonb_build_object('outcome','completed') else null end
  )
$function$;
revoke all on function public.finish_subscription_webhook_dispatch(text,uuid,uuid,text,text) from public,anon,authenticated,service_role;
revoke all on function public.finish_subscription_webhook_dispatch(text,uuid,uuid,text,text,jsonb) from public,anon,authenticated,service_role;
revoke all on function public.requeue_subscription_webhook(text,text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.claim_subscription_webhook_dispatch(text) to service_role;
grant execute on function public.finish_subscription_webhook_dispatch(text,uuid,uuid,text,text) to service_role;
grant execute on function public.finish_subscription_webhook_dispatch(text,uuid,uuid,text,text,jsonb) to service_role;
grant execute on function public.requeue_subscription_webhook(text,text,uuid,text) to service_role;

commit;
