begin;

-- Historical entries retain their hashes and statuses. A verified redelivery
-- can refill a historical failed entry whose payload was never stored.
do $$
declare
  event_table regclass;
begin
  foreach event_table in array array[
    'studioflow_commercial.subscription_webhook_events'::regclass,
    'studioflow_commercial.subscription_test_webhook_events'::regclass
  ] loop
    execute format('alter table %s
      add column raw_payload text,
      add column payment_reference text,
      add column next_retry_at timestamptz,
      add column claim_token uuid,
      add column lease_expires_at timestamptz,
      add column completed_at timestamptz,
      add constraint webhook_payload_size check (octet_length(raw_payload) <= 65536),
      add constraint webhook_claim_consistency check ((claim_token is null) = (lease_expires_at is null)),
      add constraint webhook_queue_status check (status in (''received'', ''processing'', ''processed'', ''failed'', ''dead_letter''))',
      event_table);
    execute format('alter table %s drop constraint %I', event_table,
      split_part(event_table::text, '.', 2) || '_status_check');
    execute format('alter table %s enable row level security', event_table);
    execute format('revoke all on table %s from public, anon, authenticated', event_table);
    execute format('create index on %s (next_retry_at, received_at)
      where status in (''received'', ''failed'') and raw_payload is not null', event_table);
    execute format('create index on %s (lease_expires_at)
      where status = ''processing'' and claim_token is not null', event_table);
    execute format('create index on %s (payload_sha256)', event_table);
  end loop;
end $$;

create function studioflow_commercial.subscription_webhook_table(p_test boolean)
returns regclass language sql immutable strict set search_path = '' as $$
  select case when p_test then 'studioflow_commercial.subscription_test_webhook_events'::regclass
              else 'studioflow_commercial.subscription_webhook_events'::regclass end
$$;

create function public.enqueue_subscription_webhook(
  p_test boolean, p_event_id text, p_event_type text, p_sha256 text,
  p_raw_payload text, p_payment_reference text
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  event_table regclass := studioflow_commercial.subscription_webhook_table(p_test);
  existing record;
begin
  if event_table is null or p_event_id is null or p_event_id !~ '^[A-Za-z0-9_-]{4,255}$'
     or p_event_type is null or length(p_event_type) not between 3 and 100
     or p_raw_payload is null or octet_length(p_raw_payload) not between 1 and 65536
     or p_raw_payload::jsonb->>'event' is distinct from p_event_type
     or p_sha256 is distinct from encode(sha256(convert_to(p_raw_payload, 'UTF8')), 'hex')
     or (p_payment_reference is not null and p_payment_reference !~ '^pay_[A-Za-z0-9]{1,100}$')
  then
    raise exception 'INVALID_WEBHOOK_EVENT';
  end if;

  -- Razorpay signs the body, not the ID header. Serialize identical bodies
  -- to suppress replays with a missing or changed header.
  perform pg_advisory_xact_lock(hashtextextended(event_table::text || p_sha256, 0));
  execute format('select id, payload_sha256, event_type, status, raw_payload is not null as stored, claimed_at
    from %s where provider = ''razorpay'' and provider_event_id = $1 for update', event_table)
    into existing using p_event_id;
  if existing.id is null then
    execute format('select id, payload_sha256, event_type, status, raw_payload is not null as stored, claimed_at
      from %s where payload_sha256 = $1 and provider = ''razorpay''
      order by (status = ''processed'') desc, (raw_payload is not null) desc, received_at limit 1 for update',
      event_table) into existing using p_sha256;
  end if;
  if existing.id is not null then
    if existing.payload_sha256 <> p_sha256 or existing.event_type <> p_event_type then
      return 'conflict';
    end if;
    if existing.stored or existing.status = 'processed' then return 'duplicate'; end if;
    if existing.status = 'processing' and existing.claimed_at > now() - interval '5 minutes' then
      return 'legacy_in_progress';
    end if;
    execute format('update %s set raw_payload = $2, payment_reference = $3,
      status = ''received'', next_retry_at = now(), last_error = null where id = $1', event_table)
      using existing.id, p_raw_payload, p_payment_reference;
    return 'accepted';
  end if;

  -- Different bodies with the same ID can race. Resolve the unique-key
  -- conflict in the same transaction without overwriting accepted data.
  execute format('insert into %s
    (provider, provider_event_id, event_type, payload_sha256, raw_payload, payment_reference, next_retry_at)
    values (''razorpay'', $1, $2, $3, $4, $5, now())
    on conflict (provider, provider_event_id) do nothing returning id', event_table)
    into existing using p_event_id, p_event_type, p_sha256, p_raw_payload, p_payment_reference;
  if existing.id is not null then return 'accepted'; end if;
  return 'conflict';
end
$$;

create function public.claim_subscription_webhook_queue(p_test boolean)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  event_table regclass := studioflow_commercial.subscription_webhook_table(p_test);
  event jsonb;
  active_lease boolean;
begin
  if event_table is null then raise exception 'MODE_REQUIRED'; end if;
  -- Limit concurrent provider work per mode. Only one event may hold a
  -- current lease in each ledger; expired leases can be recovered.
  if not pg_try_advisory_xact_lock(hashtextextended(event_table::text, 0)) then return null; end if;
  execute format('select exists (select 1 from %s where status = ''processing''
    and lease_expires_at > now())', event_table) into active_lease;
  if active_lease then return null; end if;
  execute format('update %s set status = ''dead_letter'', completed_at = now(),
    last_error = ''LEASE_OR_RETRY_LIMIT'', next_retry_at = null,
    claim_token = null, lease_expires_at = null
    where attempts >= 10 and raw_payload is not null
    and ((status = ''processing'' and lease_expires_at <= now())
         or (status in (''received'', ''failed'') and next_retry_at <= now()))', event_table);
  execute format('with candidate as (
    select id from %1$s where raw_payload is not null and attempts < 10
    and ((status in (''received'', ''failed'') and next_retry_at <= now())
         or (status = ''processing'' and lease_expires_at <= now()))
    order by coalesce(next_retry_at, lease_expires_at), received_at, id
    limit 1 for update skip locked
  ) update %1$s as e set status = ''processing'', attempts = attempts + 1,
    claim_token = gen_random_uuid(), claimed_at = now(),
    lease_expires_at = now() + interval ''3 minutes'', next_retry_at = null
    from candidate where e.id = candidate.id
    returning jsonb_build_object(''id'', e.id, ''token'', e.claim_token,
      ''raw_payload'', e.raw_payload, ''attempts'', e.attempts)', event_table) into event;
  return event;
end
$$;

create function public.finish_subscription_webhook_queue(
  p_test boolean, p_id uuid, p_token uuid, p_outcome text, p_error text
) returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  event_table regclass := studioflow_commercial.subscription_webhook_table(p_test);
  affected integer;
begin
  if event_table is null or p_outcome is null or p_outcome not in ('processed', 'retry', 'dead_letter')
  then raise exception 'INVALID_WEBHOOK_OUTCOME'; end if;

  execute format('update %s
    set status = case when $3 = ''retry'' then
      case when attempts < 10 then ''failed'' else ''dead_letter'' end else $3 end,
    processed_at = case when $3 = ''processed'' then now() end,
    completed_at = case when $3 <> ''retry'' or attempts >= 10 then now() end,
    next_retry_at = case when $3 = ''retry'' and attempts < 10 then
      now() + make_interval(secs => least(21600, 60 * (2 ^ (greatest(attempts - 1, 0))))) end,
    claim_token = null, lease_expires_at = null,
    last_error = case when $3 <> ''processed'' then coalesce(
      substring($4 from ''^[A-Z0-9_]{1,80}$''), ''PROCESSING_FAILED'') end
    where id = $1 and claim_token = $2 and status = ''processing'' and lease_expires_at > now()',
    event_table) using p_id, p_token, p_outcome, p_error;
  get diagnostics affected = row_count;
  return affected = 1;
end
$$;

create function public.requeue_subscription_webhook(p_test boolean, p_id uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  event_table regclass := studioflow_commercial.subscription_webhook_table(p_test);
  affected integer;
begin
  if event_table is null then raise exception 'MODE_REQUIRED'; end if;
  execute format('update %s set status = ''received'', attempts = 0, completed_at = null,
    next_retry_at = now(), last_error = null, claimed_at = null
    where id = $1 and status = ''dead_letter'' and raw_payload is not null',
    event_table) using p_id;
  get diagnostics affected = row_count;
  return affected = 1;
end
$$;

create function public.subscription_webhook_queue_health(p_test boolean)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  event_table regclass := studioflow_commercial.subscription_webhook_table(p_test);
  health jsonb;
begin
  if event_table is null then raise exception 'MODE_REQUIRED'; end if;
  execute format('select jsonb_build_object(
    ''backlog'', count(*) filter (where status in (''received'', ''failed'', ''processing'') and raw_payload is not null),
    ''oldest_pending_seconds'', extract(epoch from now() - min(received_at)
      filter (where status in (''received'', ''failed'', ''processing'') and raw_payload is not null))::bigint,
    ''expired_leases'', count(*) filter (where status = ''processing'' and lease_expires_at <= now()),
    ''dead_letter'', count(*) filter (where status = ''dead_letter''),
    ''last_completion'', max(completed_at)
  ) from %s', event_table) into health;
  return health;
end
$$;

-- Only successful payloads can be purged, by the database operator using an
-- approved cutoff. Hashes, IDs and timestamps remain for replay protection.
-- No automatic data deletion is scheduled by this migration.
create function studioflow_commercial.purge_processed_subscription_webhook_payloads(
  p_test boolean, p_before timestamptz
) returns integer language plpgsql security invoker set search_path = '' as $$
declare
  event_table regclass := studioflow_commercial.subscription_webhook_table(p_test);
  affected integer;
begin
  if event_table is null or p_before is null or p_before >= now() then
    raise exception 'INVALID_WEBHOOK_RETENTION_CUTOFF';
  end if;
  execute format('with candidate as (select id from %1$s where raw_payload is not null
    and status = ''processed'' and processed_at < $1 order by processed_at, id limit 1000 for update skip locked)
    update %1$s as events set raw_payload = null from candidate where events.id = candidate.id',
    event_table) using p_before;
  get diagnostics affected = row_count;
  return affected;
end
$$;

-- The existing credit-note path uses this series. Preserve the invoice
-- counter and its ACLs while permitting the exact credit-note prefix.
create or replace function studioflow_commercial.reserve_subscription_invoice_number(
  p_prefix text,p_financial_year text
) returns text language plpgsql security definer set search_path to ''
as $function$
declare v_number bigint;
begin
  if p_prefix is null or (p_prefix <> 'NEXORA-CN' and p_prefix !~ '^[A-Z0-9]{2,10}$')
     or p_financial_year is null or p_financial_year !~ '^[0-9]{4}-[0-9]{2}$' then
    raise exception 'INVALID_INVOICE_NUMBER_PREFIX';
  end if;
  insert into studioflow_commercial.subscription_invoice_counters(invoice_prefix,financial_year,last_number)
  values(p_prefix,p_financial_year,1)
  on conflict(invoice_prefix,financial_year) do update
    set last_number=studioflow_commercial.subscription_invoice_counters.last_number+1,
        updated_at=now()
  returning last_number into v_number;
  return p_prefix||'/'||p_financial_year||'/'||lpad(v_number::text,6,'0');
end;
$function$;

create function public.find_subscription_credit_note(p_refund_id uuid)
returns text language plpgsql stable security invoker set search_path = '' as $$
begin
  return (select credit_note_number from studioflow_commercial.subscription_credit_notes where refund_id = p_refund_id);
end
$$;

create function public.has_subscription_test_refund_capture(
  p_order_id uuid, p_provider_order_id text, p_provider_payment_id text,
  p_owner_id uuid, p_captured_amount bigint
) returns boolean language plpgsql stable security invoker set search_path = '' as $$
begin
  return exists (
    select 1 from studioflow_commercial.subscription_test_orders
    where id = p_order_id and owner_id = p_owner_id and status = 'captured'
      and provider = 'razorpay' and provider_order_id = p_provider_order_id
      and provider_payment_id = p_provider_payment_id and amount_paise = p_captured_amount
      and currency = 'INR'
  );
end
$$;

alter table public.studioflow_transactional_email_outbox
  drop constraint studioflow_transactional_email_outbox_kind_check,
  add constraint studioflow_transactional_email_outbox_kind_check check (kind in (
    'booking_confirmation', 'booking_reminder', 'payment_receipt',
    'subscription_payment_success', 'subscription_webhook_alert'
  ));

create function public.queue_subscription_webhook_alert(p_test boolean, p_recipient text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  health jsonb := public.subscription_webhook_queue_health(p_test);
  environment text := case when p_test then 'test' else 'live' end;
  alert_key text;
  message text;
begin
  if p_recipient is null or length(p_recipient) > 254
    or p_recipient !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  then raise exception 'INVALID_WEBHOOK_ALERT_RECIPIENT'; end if;
  if (health->>'dead_letter')::integer = 0
     and (health->>'expired_leases')::integer = 0
     and coalesce((health->>'oldest_pending_seconds')::bigint, 0) < 900
  then return false; end if;

  -- One alert per mode per UTC day while attention is required. Alert text
  -- contains counts only and uses the existing transactional email retry worker.
  alert_key := 'subscription-webhook-health/' || environment || '/' || (now() at time zone 'UTC')::date;
  message := format('Subscription webhook (%s): queued %s, dead letter %s, expired leases %s. Review Supabase queue health.',
    environment, health->>'backlog', health->>'dead_letter', health->>'expired_leases');
  insert into public.studioflow_transactional_email_outbox
    (event_key, kind, recipient_email, email_payload, status, retryable, next_attempt_at)
    values (alert_key, 'subscription_webhook_alert', lower(p_recipient),
      jsonb_build_object('subject', 'NEXORA subscription webhook needs attention', 'text', message, 'html', '<p>' || message || '</p>'),
      'failed', true, now())
    on conflict (event_key) do nothing;
  return found;
end
$$;

revoke all on function studioflow_commercial.purge_processed_subscription_webhook_payloads(boolean,timestamptz)
  from public, anon, authenticated, service_role;

revoke all on function studioflow_commercial.subscription_webhook_table(boolean),
  public.enqueue_subscription_webhook(boolean,text,text,text,text,text),
  public.claim_subscription_webhook_queue(boolean),
  public.finish_subscription_webhook_queue(boolean,uuid,uuid,text,text),
  public.requeue_subscription_webhook(boolean,uuid),
  public.subscription_webhook_queue_health(boolean),
  public.find_subscription_credit_note(uuid),
  public.has_subscription_test_refund_capture(uuid,text,text,uuid,bigint),
  public.queue_subscription_webhook_alert(boolean,text)
  from public, anon, authenticated;
grant execute on function studioflow_commercial.subscription_webhook_table(boolean),
  public.enqueue_subscription_webhook(boolean,text,text,text,text,text),
  public.claim_subscription_webhook_queue(boolean),
  public.finish_subscription_webhook_queue(boolean,uuid,uuid,text,text),
  public.requeue_subscription_webhook(boolean,uuid),
  public.subscription_webhook_queue_health(boolean),
  public.find_subscription_credit_note(uuid),
  public.has_subscription_test_refund_capture(uuid,text,text,uuid,bigint),
  public.queue_subscription_webhook_alert(boolean,text)
  to service_role;

create function studioflow_commercial.dispatch_subscription_webhook_worker()
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  token text;
begin
  -- Scheduled immediately but inactive until the operator provisions both secrets.
  select decrypted_secret into strict token from vault.decrypted_secrets
    where name = 'studioflow_subscription_webhook_worker';
  if length(token) < 32 then raise exception 'INVALID_SUBSCRIPTION_WORKER_CONFIGURATION'; end if;
  return net.http_post(
    url := 'https://zilwgiuiygqqardzutxi.supabase.co/functions/v1/studioflow-subscriptions/webhook-worker',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-subscription-worker-token', token),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
exception when no_data_found then
  return null;
end
$$;

revoke all on function studioflow_commercial.dispatch_subscription_webhook_worker()
  from public, anon, authenticated, service_role;

select cron.schedule('studioflow-subscription-webhooks', '* * * * *',
  'select studioflow_commercial.dispatch_subscription_webhook_worker()');

commit;
