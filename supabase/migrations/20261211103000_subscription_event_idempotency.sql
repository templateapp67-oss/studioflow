-- Phase 04: make payment/refund state monotonic across duplicated and
-- out-of-order webhook events, and provide a private credit-note dedupe lookup.

create or replace function studioflow_commercial.record_subscription_payment_attempt(
  p_order_id uuid,
  p_provider_payment_id text,
  p_status text,
  p_amount_paise bigint,
  p_currency text default 'INR',
  p_error_code text default null,
  p_error_description text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_order studioflow_commercial.subscription_orders%rowtype;
  v_result studioflow_commercial.subscription_payment_attempts%rowtype;
begin
  if p_provider_payment_id is null
     or p_provider_payment_id !~ '^pay_[A-Za-z0-9]+$'
     or p_status not in ('authorized','failed','captured')
     or p_amount_paise is null or p_amount_paise<=0 or p_currency<>'INR' then
    raise exception 'INVALID_PAYMENT_ATTEMPT';
  end if;

  select * into v_order
    from studioflow_commercial.subscription_orders
   where id=p_order_id for update;
  if not found or v_order.provider<>'razorpay'
     or v_order.amount_paise<>p_amount_paise then
    raise exception 'SUBSCRIPTION_ORDER_MISMATCH';
  end if;

  insert into studioflow_commercial.subscription_payment_attempts(
    owner_id,order_id,provider_payment_id,status,amount_paise,currency,
    error_code,error_description
  ) values (
    v_order.owner_id,p_order_id,p_provider_payment_id,p_status,p_amount_paise,
    p_currency,nullif(left(coalesce(p_error_code,''),100),''),
    nullif(left(coalesce(p_error_description,''),300),'')
  )
  on conflict(provider_payment_id) do update set
    status=case
      when studioflow_commercial.subscription_payment_attempts.status='captured'
        or excluded.status='captured' then 'captured'
      when studioflow_commercial.subscription_payment_attempts.status='failed'
        or excluded.status='failed' then 'failed'
      else 'authorized'
    end,
    error_code=case when excluded.status='captured' then null
      else coalesce(excluded.error_code,studioflow_commercial.subscription_payment_attempts.error_code) end,
    error_description=case when excluded.status='captured' then null
      else coalesce(excluded.error_description,studioflow_commercial.subscription_payment_attempts.error_description) end
  returning * into v_result;

  if v_result.order_id is distinct from p_order_id
     or v_result.owner_id is distinct from v_order.owner_id
     or v_result.amount_paise is distinct from p_amount_paise
     or v_result.currency is distinct from p_currency then
    raise exception 'PAYMENT_REFERENCE_CONFLICT';
  end if;
  return to_jsonb(v_result);
end;
$function$;

create or replace function studioflow_commercial.record_subscription_refund(
  p_provider_refund_id text,
  p_provider_payment_id text,
  p_amount_paise bigint,
  p_status text,
  p_reason text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_capture studioflow_commercial.subscription_payment_events%rowtype;
  v_existing studioflow_commercial.subscription_refunds%rowtype;
  v_total bigint;
  v_result studioflow_commercial.subscription_refunds%rowtype;
begin
  if p_provider_refund_id is null or p_provider_refund_id !~ '^rfnd_[A-Za-z0-9]+$'
     or p_provider_payment_id is null or p_provider_payment_id !~ '^pay_[A-Za-z0-9]+$'
     or p_amount_paise is null or p_amount_paise<=0
     or p_status not in ('created','processed','failed') then
    raise exception 'INVALID_SUBSCRIPTION_REFUND';
  end if;

  select * into v_capture
    from studioflow_commercial.subscription_payment_events
   where provider='razorpay' and provider_reference=p_provider_payment_id
     and entry_kind='capture' for update;
  if not found then raise exception 'CAPTURE_EVENT_NOT_FOUND'; end if;

  select * into v_existing
    from studioflow_commercial.subscription_refunds
   where provider_refund_id=p_provider_refund_id for update;
  if found then
    if v_existing.capture_event_id<>v_capture.id
       or v_existing.amount_paise<>p_amount_paise then
      raise exception 'REFUND_REFERENCE_CONFLICT';
    end if;
    -- Terminal provider states never regress, including processed -> created
    -- and failed -> created/processed deliveries arriving out of order.
    if v_existing.status in ('processed','failed') then
      return to_jsonb(v_existing);
    end if;
    if p_status='processed' then
      select coalesce(sum(amount_paise),0) into v_total
        from studioflow_commercial.subscription_refunds
       where capture_event_id=v_capture.id and status='processed';
      if v_total+p_amount_paise>v_capture.amount_paise then
        raise exception 'REFUND_EXCEEDS_CAPTURE';
      end if;
    end if;
    update studioflow_commercial.subscription_refunds
       set status=p_status,
           reason=coalesce(nullif(left(p_reason,250),''),reason),
           updated_at=now()
     where id=v_existing.id returning * into v_result;
    return to_jsonb(v_result);
  end if;

  select coalesce(sum(amount_paise),0) into v_total
    from studioflow_commercial.subscription_refunds
   where capture_event_id=v_capture.id and status='processed';
  if p_status='processed' and v_total+p_amount_paise>v_capture.amount_paise then
    raise exception 'REFUND_EXCEEDS_CAPTURE';
  end if;

  insert into studioflow_commercial.subscription_refunds(
    owner_id,workspace_term_id,capture_event_id,provider_refund_id,
    amount_paise,currency,status,reason
  ) values (
    v_capture.owner_id,v_capture.workspace_term_id,v_capture.id,
    p_provider_refund_id,p_amount_paise,v_capture.currency,p_status,
    nullif(left(p_reason,250),'')
  ) returning * into v_result;
  return to_jsonb(v_result);
end;
$function$;

create or replace function public.get_subscription_credit_note_for_refund(
  p_refund_id uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare v_note jsonb;
begin
  if p_refund_id is null then raise exception 'INVALID_REFUND_REFERENCE'; end if;
  select jsonb_build_object('id',id,'credit_note_number',credit_note_number,
      'pdf_storage_path',pdf_storage_path,'pdf_sha256',pdf_sha256)
    into v_note
    from studioflow_commercial.subscription_credit_notes
   where refund_id=p_refund_id;
  return v_note;
end;
$function$;

revoke all on function public.get_subscription_credit_note_for_refund(uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.get_subscription_credit_note_for_refund(uuid)
  to service_role;
