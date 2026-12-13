begin;

-- The existing dispatch queue is the only processing path. A verified
-- redelivery can make a historical row without a retained body claimable.
create or replace function studioflow_commercial.validate_subscription_webhook_receipt()
returns trigger language plpgsql set search_path = '' as $function$
begin
  if new.raw_payload is not null then
    if new.payload_sha256 is distinct from encode(sha256(convert_to(new.raw_payload, 'UTF8')), 'hex') then
      raise exception 'INVALID_WEBHOOK_PAYLOAD_HASH';
    end if;
    if tg_op = 'UPDATE' and old.raw_payload is null and new.dispatch_status = 'legacy'
       and new.status <> 'processed' then
      new.dispatch_status := 'queued';
      new.next_retry_at := clock_timestamp();
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists validate_subscription_webhook_receipt on studioflow_commercial.subscription_webhook_events;
create trigger validate_subscription_webhook_receipt
  before insert or update of raw_payload, payload_sha256 on studioflow_commercial.subscription_webhook_events
  for each row execute function studioflow_commercial.validate_subscription_webhook_receipt();

drop trigger if exists validate_subscription_webhook_receipt on studioflow_commercial.subscription_test_webhook_events;
create trigger validate_subscription_webhook_receipt
  before insert or update of raw_payload, payload_sha256 on studioflow_commercial.subscription_test_webhook_events
  for each row execute function studioflow_commercial.validate_subscription_webhook_receipt();

create or replace function studioflow_commercial.subscription_webhook_table(p_test boolean)
returns regclass language sql immutable strict set search_path = '' as $$
  select case when p_test then 'studioflow_commercial.subscription_test_webhook_events'::regclass
              else 'studioflow_commercial.subscription_webhook_events'::regclass end
$$;

-- One body is queued only once per gateway, even if redelivery has a new
-- event header. Serialize this lookup with the existing durable write.
create index if not exists subscription_webhook_body_hash_idx
  on studioflow_commercial.subscription_webhook_events (payload_sha256);
create index if not exists subscription_test_webhook_body_hash_idx
  on studioflow_commercial.subscription_test_webhook_events (payload_sha256);

create or replace function studioflow_commercial.enqueue_distinct_subscription_webhook(
  p_test boolean, p_id text, p_type text, p_hash text, p_payload text
) returns jsonb language plpgsql security definer set search_path = '' as $function$
declare
  ledger regclass := studioflow_commercial.subscription_webhook_table(p_test);
  existing_status text;
begin
  if ledger is null or p_id is null or length(p_id) not between 4 and 255
     or p_type is null or p_payload is null or p_hash is null
     or p_hash <> encode(sha256(convert_to(p_payload, 'UTF8')), 'hex') then
    raise exception 'INVALID_WEBHOOK_RECEIPT';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(ledger::text || ':' || p_hash, 0));
  -- The canonical enqueue still validates a known event ID against its exact
  -- stored body and fills a missing raw body on historical redelivery.
  execute format('select status from %1$s
    where payload_sha256=$1 and event_type=$2
      and (raw_payload=$3 or (raw_payload is null and dispatch_status=''completed''))
      and not exists (select 1 from %1$s where provider=''razorpay'' and provider_event_id=$4)
    limit 1', ledger)
    into existing_status using p_hash, p_type, p_payload, p_id;
  if existing_status is not null then
    return jsonb_build_object('accepted',true,'duplicate',true,'status',existing_status);
  end if;
  if p_test then
    return studioflow_commercial.enqueue_subscription_test_webhook(p_id,p_type,p_hash,p_payload);
  end if;
  return studioflow_commercial.enqueue_subscription_webhook(p_id,p_type,p_hash,p_payload);
end;
$function$;

create or replace function public.enqueue_subscription_webhook(
  p_provider_event_id text,p_event_type text,p_payload_sha256 text,p_raw_payload text
) returns jsonb language sql security invoker set search_path = ''
as $function$ select studioflow_commercial.enqueue_distinct_subscription_webhook(false,$1,$2,$3,$4); $function$;

create or replace function public.enqueue_subscription_test_webhook(
  p_provider_event_id text,p_event_type text,p_payload_sha256 text,p_raw_payload text
) returns jsonb language sql security invoker set search_path = ''
as $function$ select studioflow_commercial.enqueue_distinct_subscription_webhook(true,$1,$2,$3,$4); $function$;

create or replace function public.subscription_webhook_queue_health(p_test boolean)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  event_table regclass := studioflow_commercial.subscription_webhook_table(p_test);
  health jsonb;
begin
  if event_table is null then raise exception 'MODE_REQUIRED'; end if;
  execute format('select jsonb_build_object(
    ''backlog'', count(*) filter (where dispatch_status in (''queued'', ''retry'', ''processing'') and raw_payload is not null),
    ''oldest_pending_seconds'', extract(epoch from now() - min(received_at)
      filter (where dispatch_status in (''queued'', ''retry'', ''processing'') and raw_payload is not null))::bigint,
    ''expired_leases'', count(*) filter (where dispatch_status = ''processing'' and dispatch_expires_at <= now()),
    ''dead_letter'', count(*) filter (where dispatch_status in (''dead_letter'', ''review'')),
    ''last_completion'', max(dispatch_completed_at)
  ) from %s', event_table) into health;
  return health;
end
$$;

-- Only successful payloads can be purged, by the database operator using an
-- approved cutoff. Hashes, IDs and timestamps remain for replay protection.
-- No automatic data deletion is scheduled by this migration.
create or replace function studioflow_commercial.purge_processed_subscription_webhook_payloads(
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
    and dispatch_status = ''completed'' and dispatch_completed_at < $1 order by dispatch_completed_at, id limit 1000 for update skip locked)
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

create or replace function public.has_subscription_test_refund_capture(
  p_order_id uuid, p_provider_order_id text, p_provider_payment_id text,
  p_owner_id uuid, p_captured_amount bigint
) returns boolean language plpgsql stable security definer set search_path = '' as $$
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
  drop constraint if exists studioflow_transactional_email_outbox_kind_check,
  add constraint studioflow_transactional_email_outbox_kind_check check (kind in (
    'booking_confirmation', 'booking_reminder', 'payment_receipt',
    'subscription_payment_success', 'subscription_webhook_alert'
  ));

create or replace function public.queue_subscription_webhook_alert(p_test boolean, p_recipient text)
returns boolean language plpgsql security definer set search_path = '' as $$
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

revoke all on function studioflow_commercial.validate_subscription_webhook_receipt(),
  studioflow_commercial.purge_processed_subscription_webhook_payloads(boolean,timestamptz)
  from public, anon, authenticated, service_role;
revoke all on function studioflow_commercial.enqueue_distinct_subscription_webhook(boolean,text,text,text,text),
  studioflow_commercial.subscription_webhook_table(boolean),
  public.subscription_webhook_queue_health(boolean),
  public.has_subscription_test_refund_capture(uuid,text,text,uuid,bigint),
  public.queue_subscription_webhook_alert(boolean,text)
  from public, anon, authenticated, service_role;
grant execute on function studioflow_commercial.enqueue_distinct_subscription_webhook(boolean,text,text,text,text),
  studioflow_commercial.subscription_webhook_table(boolean),
  public.subscription_webhook_queue_health(boolean),
  public.has_subscription_test_refund_capture(uuid,text,text,uuid,bigint),
  public.queue_subscription_webhook_alert(boolean,text) to service_role;

commit;
