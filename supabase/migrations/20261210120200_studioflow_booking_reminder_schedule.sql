-- Phase 08 — keep the existing 24-hour reminder policy on the current slot.
-- Queue one revision-bound reminder per booking in the existing transactional
-- outbox. No new notification channel/provider is introduced. The shared retry
-- worker renders this data with the same booking email template as manual mail.
begin;

create or replace function studioflow_private.queue_booking_reminder(p_booking uuid)
returns void language plpgsql security definer set search_path='' as $function$
declare
  b public.studioflow_bookings;
  v_email text;
  v_salon text;
  v_key text;
  v_payload jsonb;
  v_paid numeric;
begin
  select * into b from public.studioflow_bookings where id=p_booking;
  if b.id is null or b.status<>'confirmed' or coalesce(b.payload->>'demo','false')='true'
     or b.starts_at is null or b.ends_at<=now() then return; end if;
  v_email:=nullif(lower(btrim(coalesce(b.payload->>'clientEmail',''))),'');
  if v_email is null and b.customer_id is not null then
    select nullif(lower(btrim(u.email)),'') into v_email from auth.users u where u.id=b.customer_id;
  end if;
  if v_email is null or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then return; end if;
  select coalesce(nullif(w.content->'profile'->>'businessName',''),'NEXORA Salon') into v_salon
    from public.studioflow_websites w where w.owner_id=b.owner_id;
  v_key:='booking-reminder:'||b.id::text||case when b.slot_revision=1 then '' else ':r'||b.slot_revision::text end;
  v_paid:=coalesce(b.paid_amount,case when coalesce(b.payload->>'amountPaid','')~'^[0-9]+([.][0-9]+)?$'
    then (b.payload->>'amountPaid')::numeric else 0 end,0);
  v_payload:=jsonb_build_object('bookingData',jsonb_build_object(
    'bookingId',b.id,'bookingReference',coalesce(b.booking_reference,b.id::text),
    'recipientEmail',v_email,'slotRevision',b.slot_revision,
    'payload',coalesce(b.payload,'{}'::jsonb)||jsonb_build_object(
      'date',to_char(b.starts_at at time zone 'Asia/Kolkata','YYYY-MM-DD'),
      'time',to_char(b.starts_at at time zone 'Asia/Kolkata','HH24:MI'),
      'salonName',coalesce(v_salon,'NEXORA Salon'),
      'amountPaid',v_paid)));
  insert into public.studioflow_transactional_email_outbox
    (event_key,kind,recipient_email,email_payload,booking_id,next_attempt_at)
  values(v_key,'booking_reminder',v_email,v_payload,b.id,b.starts_at-interval '24 hours')
  on conflict(event_key) do nothing;
end;
$function$;
revoke all on function studioflow_private.queue_booking_reminder(uuid) from public,anon,authenticated;

create or replace function studioflow_private.schedule_booking_reminder()
returns trigger language plpgsql security definer set search_path='' as $function$
begin
  if tg_op='INSERT' or new.status is distinct from old.status
     or new.starts_at is distinct from old.starts_at or new.slot_revision is distinct from old.slot_revision then
    perform studioflow_private.queue_booking_reminder(new.id);
  end if;
  return new;
end;
$function$;
revoke all on function studioflow_private.schedule_booking_reminder() from public,anon,authenticated;
drop trigger if exists studioflow_schedule_booking_reminder on public.studioflow_bookings;
create trigger studioflow_schedule_booking_reminder
  after insert or update of status,starts_at,slot_revision on public.studioflow_bookings
  for each row execute function studioflow_private.schedule_booking_reminder();

-- The generic outbox drain only reclaimed failed/sending rows. A scheduled
-- reminder is legitimately pending until its due time, so claim that one kind
-- explicitly. Its retry horizon starts at the first send (updated_at), not when
-- the appointment was booked; all other kinds keep the released policy.
create or replace function public.studioflow_email_claim_due(p_limit integer default 20)
returns setof public.studioflow_transactional_email_outbox
language plpgsql security definer set search_path='' as $function$
begin
  return query
  with due as (
    select id from public.studioflow_transactional_email_outbox
     where attempts<5 and (
       (kind='booking_reminder' and (
          (status='pending' and next_attempt_at<=now())
          or (status='failed' and retryable and next_attempt_at<=now() and updated_at>now()-interval '20 hours')
          or (status='sending' and updated_at<now()-interval '2 minutes' and updated_at>now()-interval '20 hours')
       ))
       or (kind<>'booking_reminder' and created_at>now()-interval '20 hours' and (
          (status='failed' and retryable and next_attempt_at<=now())
          or (status='sending' and updated_at<now()-interval '2 minutes')
       ))
     )
     order by coalesce(next_attempt_at,updated_at),created_at
     limit greatest(1,least(coalesce(p_limit,20),100))
     for update skip locked
  ) update public.studioflow_transactional_email_outbox o
      set status='sending',attempts=o.attempts+1,retryable=false,next_attempt_at=null,updated_at=now()
    from due where o.id=due.id returning o.*;
end;
$function$;
revoke all on function public.studioflow_email_claim_due(integer) from public,anon,authenticated;
grant execute on function public.studioflow_email_claim_due(integer) to service_role;

create or replace function public.studioflow_email_mark_failed(
  p_event_key text,p_error_code text,p_retryable boolean
) returns boolean language plpgsql security definer set search_path='' as $function$
begin
  update public.studioflow_transactional_email_outbox set
    status='failed',
    retryable=coalesce(p_retryable,false) and attempts<5 and (
      (kind='booking_reminder' and updated_at>now()-interval '20 hours')
      or (kind='subscription_payment_success' and attempts<12 and created_at>now()-interval '23 hours')
      or (kind not in ('booking_reminder','subscription_payment_success') and created_at>now()-interval '20 hours')
    ),
    next_attempt_at=case
      when coalesce(p_retryable,false) and kind='booking_reminder' and attempts<5
        and updated_at>now()-interval '20 hours'
        then now()+make_interval(secs=>least(3600,(60*power(2,greatest(attempts-1,0)))::integer))
      when coalesce(p_retryable,false) and kind='subscription_payment_success'
        and attempts<12 and created_at>now()-interval '23 hours'
        then now()+make_interval(secs=>least(21600,(60*power(2,greatest(attempts-1,0)))::integer))
      when coalesce(p_retryable,false) and kind not in ('booking_reminder','subscription_payment_success')
        and attempts<5 and created_at>now()-interval '20 hours'
        then now()+make_interval(secs=>least(3600,(60*power(2,greatest(attempts-1,0)))::integer))
      else null end,
    last_error_code=left(coalesce(nullif(p_error_code,''),'send_failed'),80),updated_at=now()
   where event_key=btrim(p_event_key) and status='sending';
  return found;
end;
$function$;
revoke all on function public.studioflow_email_mark_failed(text,text,boolean) from public,anon,authenticated;
grant execute on function public.studioflow_email_mark_failed(text,text,boolean) to service_role;

commit;
