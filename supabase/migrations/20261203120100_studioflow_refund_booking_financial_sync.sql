-- Refund & cancellation audit (Category 2): keep the booking financial record
-- strictly consistent with the refund ledger.
--
-- studioflow_record_refund_event (20261128195000) synced paymentStatus /
-- refundStatus / refundedAmountPaise into studioflow_bookings.payload but never
-- reduced payload.amountPaid. The production trigger
-- studioflow_private.sync_booking_payment_columns derives paid_amount,
-- paidAmount, remaining_amount, remainingAmount and paymentRecordStatus from
-- payload.amountPaid, so after a partial or full refund every financial
-- projection (owner revenue, POS paid column, customer "paid" line, receipts)
-- still counted the refunded advance as collected money.
--
-- This forward-only replacement keeps every existing guard (service-role gate,
-- captured-payment match, per-refund and cumulative amount caps, sticky
-- processed events, idempotent upsert) and adds:
--   * amountPaid/paidAmount are reduced by exactly the newly processed refund
--     delta (processed_total - previous refunded_amount_paise), floored at 0
--     and rounded to paise precision. Replayed/out-of-order deliveries have a
--     zero delta and never double-subtract; legacy backfilled refunds without
--     event rows have a negative delta and never re-inflate the paid amount.
--   * refundError is written on failure and cleared on any later success so a
--     stale failure reason cannot survive a completed retry.
--   * a failed refund with nothing processed/pending surfaces paymentStatus
--     'refund_failed' instead of leaving a stale 'refund_pending' behind.
-- The existing booking trigger propagates the net amountPaid into the
-- normalized paid_amount/remaining_amount columns automatically.

begin;

create or replace function public.studioflow_record_refund_event(
  p_order text,
  p_payment text,
  p_refund text,
  p_amount bigint,
  p_status text,
  p_error text default null
) returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  o public.studioflow_payment_orders;
  processed_total bigint;
  pending_total bigint;
  required_refund boolean;
  event_status text;
  next_order_status text;
  next_refund_status text;
  refund_delta bigint;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trusted payment service role required' using errcode='42501';
  end if;
  if coalesce(p_order,'')='' or coalesce(p_payment,'')='' or coalesce(p_refund,'')=''
     or p_amount<1 or p_status not in ('pending','processed','failed') then
    raise exception 'Invalid provider refund event' using errcode='22023';
  end if;

  select * into o from public.studioflow_payment_orders
   where order_id=p_order for update;
  if o.booking_id is null or o.payment_id is distinct from p_payment then
    raise exception 'Refund event does not match the captured payment' using errcode='22023';
  end if;
  if p_amount>o.amount_paise then
    raise exception 'Provider refund exceeds the captured order amount' using errcode='22023';
  end if;
  required_refund:=o.status in ('refund_required','refunding','refund_failed');

  insert into public.studioflow_refund_events(
    provider_refund_id,order_id,payment_id,amount_paise,status,error_description
  ) values (
    p_refund,p_order,p_payment,p_amount,p_status,left(nullif(p_error,''),300)
  )
  on conflict(provider_refund_id) do update set
    status=case
      when public.studioflow_refund_events.status='processed' then 'processed'
      else excluded.status
    end,
    error_description=case when excluded.status='failed' then excluded.error_description else null end,
    updated_at=clock_timestamp()
  where public.studioflow_refund_events.order_id=excluded.order_id
    and public.studioflow_refund_events.payment_id=excluded.payment_id
    and public.studioflow_refund_events.amount_paise=excluded.amount_paise;

  if not exists (
    select 1 from public.studioflow_refund_events
     where provider_refund_id=p_refund and order_id=p_order
       and payment_id=p_payment and amount_paise=p_amount
  ) then
    raise exception 'Provider refund ID conflicts with a different refund' using errcode='23505';
  end if;

  select status into event_status
    from public.studioflow_refund_events
   where provider_refund_id=p_refund;

  select
    coalesce(sum(amount_paise) filter (where status='processed'),0),
    coalesce(sum(amount_paise) filter (where status='pending'),0)
  into processed_total,pending_total
  from public.studioflow_refund_events
  where order_id=p_order;

  if processed_total+pending_total>o.amount_paise then
    raise exception 'Cumulative provider refunds exceed the captured order amount' using errcode='22003';
  end if;

  next_refund_status:=case
    when processed_total>=o.amount_paise then 'processed'
    when pending_total>0 then 'pending'
    when processed_total>0 then 'partial'
    when event_status='failed' then 'failed'
    else 'required'
  end;
  next_order_status:=case
    when processed_total>=o.amount_paise then 'refunded'
    when event_status='failed' and required_refund and pending_total=0 then 'refund_failed'
    when required_refund and pending_total>0 then 'refunding'
    when required_refund then 'refund_required'
    else o.status
  end;

  -- Only newly processed refund money reduces the booking's paid amount.
  -- Sticky processed events make this delta 0 on redelivery, so repeated or
  -- out-of-order webhook/worker recordings can never double-subtract.
  refund_delta:=processed_total-o.refunded_amount_paise;

  update public.studioflow_payment_orders
     set refunded_amount_paise=processed_total,
         status=next_order_status,
         refund_status=next_refund_status,
         refund_id=p_refund,
         refund_error=case when event_status='failed' then left(coalesce(p_error,'Refund failed'),300) else null end,
         refunded_at=case when processed_total>=o.amount_paise then coalesce(refunded_at,clock_timestamp()) else null end,
         refund_claimed_at=case when pending_total>0 then clock_timestamp() else null end,
         refund_amount_paise=case when pending_total>0 then refund_amount_paise else null end,
         refund_idempotency_key=case when pending_total>0 then refund_idempotency_key else null end
   where order_id=p_order;

  update public.studioflow_bookings
     set payload=coalesce(payload,'{}'::jsonb)||jsonb_build_object(
       'paymentStatus',case when processed_total>=o.amount_paise then 'refunded'
                            when processed_total>0 then 'partially_refunded'
                            when pending_total>0 then 'refund_pending'
                            when event_status='failed' then 'refund_failed'
                            else coalesce(payload->>'paymentStatus','paid') end,
       'refundStatus',next_refund_status,
       'refundId',p_refund,
       'refundedAmountPaise',processed_total,
       'refundBalancePaise',greatest(0,o.amount_paise-processed_total),
       'refundError',case when event_status='failed' then left(coalesce(p_error,'Refund failed'),200) else null end
     )||case when refund_delta>0 then jsonb_build_object(
       'amountPaid',greatest(0::numeric,round(
         case when coalesce(payload->>'amountPaid','') ~ '^[0-9]+(\.[0-9]+)?$'
              then (payload->>'amountPaid')::numeric
              else o.amount_paise/100.0 end
         - refund_delta/100.0,2)),
       'paidAmount',greatest(0::numeric,round(
         case when coalesce(payload->>'amountPaid','') ~ '^[0-9]+(\.[0-9]+)?$'
              then (payload->>'amountPaid')::numeric
              else o.amount_paise/100.0 end
         - refund_delta/100.0,2))
     ) else '{}'::jsonb end
   where id=o.booking_id;

  return jsonb_build_object(
    'ok',true,
    'status',next_order_status,
    'refundStatus',next_refund_status,
    'refundedAmountPaise',processed_total,
    'remainingAmountPaise',greatest(0,o.amount_paise-processed_total)
  );
end;
$function$;

revoke all on function public.studioflow_record_refund_event(text,text,text,bigint,text,text)
  from public,anon,authenticated;
grant execute on function public.studioflow_record_refund_event(text,text,text,bigint,text,text)
  to service_role;

comment on function public.studioflow_record_refund_event(text,text,text,bigint,text,text) is
  'Amount-aware refund ledger sync: caps cumulative refunds, keeps processed events sticky, and nets the booking paid amount by the processed refund delta.';

do $assert$
begin
  if to_regclass('public.studioflow_payment_orders') is null
     or to_regclass('public.studioflow_bookings') is null
     or to_regclass('public.studioflow_refund_events') is null then
    raise exception 'Refund financial sync migration prerequisites are missing';
  end if;
end;
$assert$;

commit;
