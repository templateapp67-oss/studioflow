-- Automatic customer notification outbox for confirmation, cancellation,
-- reschedule and 24-hour reminders. Reuses the existing receipt outbox/worker.

alter table public.studioflow_booking_receipts
  add column if not exists event_kind text not null default 'booking_confirmation',
  add column if not exists slot_revision integer not null default 1;

alter table public.studioflow_booking_receipts
  drop constraint if exists studioflow_booking_receipts_event_kind_check;
alter table public.studioflow_booking_receipts
  add constraint studioflow_booking_receipts_event_kind_check
  check (event_kind in ('booking_confirmation','booking_cancellation','booking_reschedule','booking_reminder'));

-- Include event and revision in idempotency identity. Preserve existing rows as
-- confirmation revision 1 when the original key was (booking_id, channel).
do $$
declare pk_name text;
begin
  select conname into pk_name from pg_constraint
  where conrelid='public.studioflow_booking_receipts'::regclass and contype='p';
  if pk_name is not null then
    execute format('alter table public.studioflow_booking_receipts drop constraint %I', pk_name);
  end if;
end $$;
alter table public.studioflow_booking_receipts
  add constraint studioflow_booking_receipts_pkey
  primary key (booking_id,event_kind,slot_revision,channel);
create index if not exists studioflow_booking_receipts_claim_idx
  on public.studioflow_booking_receipts(status,next_attempt_at,created_at);

alter table public.studioflow_booking_receipts
  drop constraint if exists studioflow_booking_receipts_status_check;
alter table public.studioflow_booking_receipts
  add constraint studioflow_booking_receipts_status_check
  check (status in ('pending','sending','accepted','review','skipped'));

create or replace function studioflow_private.enqueue_booking_lifecycle_notifications()
returns trigger language plpgsql security definer set search_path = '' as $$
declare current_booking public.studioflow_bookings%rowtype;
        kind text; channels text[] := array[]::text[]; detail jsonb;
        phone text; email text;
begin
  if current_setting('studioflow.android_temporary_move',true) = 'yes' then return new; end if;
  if tg_op='INSERT' then
    if new.status <> 'confirmed' then return new; end if;
    kind := 'booking_confirmation';
  elsif new.status='cancelled' and old.status is distinct from 'cancelled' then
    kind := 'booking_cancellation';
  elsif new.status='confirmed' and old.status is distinct from 'confirmed' then
    if old.status='cancelled' and new.slot_revision > old.slot_revision then
      kind := 'booking_reschedule';
    else
      kind := 'booking_confirmation';
    end if;
  elsif new.status='confirmed' and old.status='confirmed' and (
    new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at
    or new.stylist_id is distinct from old.stylist_id or new.branch_id is distinct from old.branch_id
  ) then
    kind := 'booking_reschedule';
  else
    return new;
  end if;

  -- Slot-pass issuance trigger name is ordered before this trigger so reschedule
  -- notifications contain the newly issued active pass, never the expired code.
  select * into current_booking from public.studioflow_bookings where id=new.id;
  if not found then current_booking := new; end if;
  email := lower(btrim(coalesce(current_booking.payload->>'clientEmail','')));
  phone := regexp_replace(coalesce(current_booking.payload->>'clientPhone',''),'[^0-9]','','g');
  if email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' and not email like '%@guest.in' then
    channels := array_append(channels,'customer_email');
  end if;
  if not exists (
    select 1 from public.studioflow_owner_contact_notes n
    where n.customer_id=current_booking.customer_id and n.owner_id=current_booking.owner_id
      and n.do_not_contact
  ) and (
    (kind='booking_confirmation' and coalesce(current_booking.payload->>'webReceiptWhatsapp','')='true')
    or exists (
      select 1 from public.studioflow_customer_marketing_preferences p
      where p.customer_id=current_booking.customer_id and p.owner_id=current_booking.owner_id
        and p.whatsapp_opt_in
    )
  ) then
    channels := array_append(channels,'whatsapp');
  end if;
  if cardinality(channels)=0 then return new; end if;

  detail := jsonb_build_object(
    'eventKind',kind,
    'bookingId',current_booking.id,
    'bookingReference',current_booking.booking_reference,
    'slotPassCode',case when current_booking.status='confirmed' then current_booking.slot_pass_code else null end,
    'slotRevision',greatest(current_booking.slot_revision,1),
    'status',current_booking.status,
    'email',email,'phone',current_booking.payload->>'clientPhone',
    'customerName',current_booking.payload->>'clientName',
    'service',current_booking.payload->>'serviceName',
    'services',current_booking.payload->'serviceItems',
    'date',current_booking.payload->>'date',
    'time',current_booking.payload->>'time',
    'stylist',current_booking.payload->>'stylistName',
    'salonName',current_booking.payload->>'salonName',
    'salonAddress',current_booking.payload->>'salonAddress',
    'method',current_booking.web_checkout_method,
    'paymentStatus',current_booking.payment_status,
    'total',current_booking.total_amount,
    'paid',current_booking.paid_amount,
    'remainingBalance',current_booking.remaining_amount,
    'transaction',current_booking.payload->>'paymentId'
  );

  insert into public.studioflow_booking_receipts(booking_id,channel,details,event_kind,slot_revision)
  select current_booking.id,ch,detail,kind,greatest(current_booking.slot_revision,1)
  from unnest(channels) as selected(ch)
  on conflict (booking_id,event_kind,slot_revision,channel) do update
    set details=excluded.details
    where public.studioflow_booking_receipts.status='pending'
      and public.studioflow_booking_receipts.attempts=0;
  return new;
end;
$$;

drop trigger if exists studioflow_booking_lifecycle_notifications on public.studioflow_bookings;
create trigger studioflow_booking_lifecycle_notifications
after insert or update on public.studioflow_bookings
for each row execute function studioflow_private.enqueue_booking_lifecycle_notifications();

create or replace function public.studioflow_claim_booking_receipts(p_booking uuid default null)
returns setof public.studioflow_booking_receipts
language plpgsql security definer set search_path = '' as $$
declare b public.studioflow_bookings%rowtype; event_detail jsonb; channels text[];
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'Trusted worker role required' using errcode='42501';
  end if;

  -- Resend's idempotency window is 24 hours. Never automatically replay a
  -- stale unresolved event after that provider guarantee expires.
  update public.studioflow_booking_receipts set status='review'
  where status='pending' and created_at<=now()-interval '23 hours';

  -- Enqueue a 24-hour reminder exactly once per confirmed slot revision. The
  -- 23–24 hour catch-up band avoids dropping reminders after a short worker outage.
  for b in select * from public.studioflow_bookings
    where status='confirmed' and starts_at>now()+interval '23 hours'
      and starts_at<=now()+interval '24 hours'
    order by starts_at limit 300
  loop
    channels := array[]::text[];
    if lower(coalesce(b.payload->>'clientEmail','')) ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
       and lower(b.payload->>'clientEmail') not like '%@guest.in' then
      channels := array_append(channels,'customer_email');
    end if;
    if exists(select 1 from public.studioflow_customer_marketing_preferences p
      where p.customer_id=b.customer_id and p.owner_id=b.owner_id and p.whatsapp_opt_in)
      and not exists(select 1 from public.studioflow_owner_contact_notes n
      where n.customer_id=b.customer_id and n.owner_id=b.owner_id and n.do_not_contact) then
      channels := array_append(channels,'whatsapp');
    end if;
    if cardinality(channels)=0 then continue; end if;
    event_detail := jsonb_build_object(
      'eventKind','booking_reminder','bookingId',b.id,'bookingReference',b.booking_reference,
      'slotPassCode',b.slot_pass_code,'slotRevision',greatest(b.slot_revision,1),'status',b.status,
      'email',lower(b.payload->>'clientEmail'),'phone',b.payload->>'clientPhone',
      'customerName',b.payload->>'clientName','service',b.payload->>'serviceName',
      'services',b.payload->'serviceItems','date',b.payload->>'date','time',b.payload->>'time',
      'stylist',b.payload->>'stylistName','salonName',b.payload->>'salonName',
      'salonAddress',b.payload->>'salonAddress','method',b.web_checkout_method,
      'paymentStatus',b.payment_status,'total',b.total_amount,'paid',b.paid_amount,
      'remainingBalance',b.remaining_amount,'transaction',b.payload->>'paymentId'
    );
    insert into public.studioflow_booking_receipts(booking_id,channel,details,event_kind,slot_revision)
    select b.id,ch,event_detail,'booking_reminder',greatest(b.slot_revision,1)
    from unnest(channels) as selected(ch)
    on conflict (booking_id,event_kind,slot_revision,channel) do nothing;
  end loop;

  return query
  with candidates as (
    select booking_id,event_kind,slot_revision,channel from public.studioflow_booking_receipts
    where next_attempt_at<=now() and attempts<8 and created_at>now()-interval '7 days'
      and (p_booking is null or booking_id=p_booking)
      and (status='pending' or (status='sending' and channel<>'whatsapp'))
    order by next_attempt_at limit 30 for update skip locked
  )
  update public.studioflow_booking_receipts r set status='sending',attempts=r.attempts+1,
    next_attempt_at=now()+interval '5 minutes'
  from candidates c where r.booking_id=c.booking_id and r.event_kind=c.event_kind
    and r.slot_revision=c.slot_revision and r.channel=c.channel
  returning r.*;
end;
$$;

revoke all on function studioflow_private.enqueue_booking_lifecycle_notifications() from public,anon,authenticated;
revoke all on function public.studioflow_claim_booking_receipts(uuid) from public,anon,authenticated;
grant execute on function public.studioflow_claim_booking_receipts(uuid) to service_role;
