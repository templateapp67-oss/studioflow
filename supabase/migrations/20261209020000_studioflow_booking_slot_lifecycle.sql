-- Phase 08: revisioned slot passes, cancellation/reschedule history and
-- lifecycle receipts. Additive: the (booking_id, channel) receipt key and all
-- existing receipt rows remain intact. No payment/refund logic is changed here.
begin;

alter table public.studioflow_bookings
  add column if not exists slot_revision integer not null default 1;
do $$ begin
  alter table public.studioflow_bookings
    add constraint studioflow_bookings_slot_revision_positive check (slot_revision > 0);
exception when duplicate_object then null;
end $$;

create table if not exists public.studioflow_booking_slot_passes (
  booking_id uuid not null references public.studioflow_bookings(id) on delete cascade deferrable initially deferred,
  code text not null,
  revision integer not null check (revision > 0),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  issued_at timestamptz not null default now(),
  invalidated_at timestamptz,
  invalidated_reason text,
  primary key (booking_id, revision),
  unique (code)
);
alter table public.studioflow_booking_slot_passes enable row level security;
revoke all on public.studioflow_booking_slot_passes from public, anon, authenticated;

create table if not exists public.studioflow_booking_lifecycle_events (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.studioflow_bookings(id) on delete cascade deferrable initially deferred,
  event_key text not null unique,
  kind text not null check (kind in ('confirmed','rescheduled','cancelled','completed')),
  revision integer not null,
  actor_id uuid,
  previous jsonb,
  current jsonb,
  created_at timestamptz not null default now()
);
alter table public.studioflow_booking_lifecycle_events enable row level security;
revoke all on public.studioflow_booking_lifecycle_events from public, anon, authenticated;
create index if not exists studioflow_booking_lifecycle_events_booking_idx
  on public.studioflow_booking_lifecycle_events(booking_id, created_at desc);

-- Verification is a read of the booking, not a check-in. Only the rate-limit
-- counter is mutable. Failed/unknown codes are deliberately indistinguishable.
create table if not exists public.studioflow_slot_pass_verification_limits (
  actor_id uuid primary key references auth.users(id) on delete cascade,
  window_started_at timestamptz not null default now(),
  attempts integer not null default 0
);
alter table public.studioflow_slot_pass_verification_limits enable row level security;
revoke all on public.studioflow_slot_pass_verification_limits from public, anon, authenticated;

-- Retain old codes for audit, but never treat them as current authorization.
insert into public.studioflow_booking_slot_passes(booking_id, code, revision, starts_at, ends_at)
select id, slot_pass_code, 1, starts_at, ends_at
  from public.studioflow_bookings
 where slot_pass_code is not null
on conflict do nothing;

-- Supersede the assignment-only trigger with one lifecycle owner. Alphabetical
-- trigger ordering is irrelevant because the old trigger is removed.
drop trigger if exists studioflow_assign_customer_booking_pass on public.studioflow_bookings;

create or replace function studioflow_private.apply_booking_slot_lifecycle()
returns trigger language plpgsql security definer set search_path='' as $function$
declare
  v_moved boolean;
  v_closed boolean;
  v_reopened boolean;
  v_code text;
  v_key text;
  v_previous jsonb;
  v_current jsonb;
  v_email text;
  v_details jsonb;
begin
  if new.booking_reference is null then
    new.booking_reference := upper(replace(new.id::text, '-', ''));
  elsif tg_op = 'UPDATE' and old.booking_reference is distinct from new.booking_reference then
    new.booking_reference := old.booking_reference;
  end if;

  v_moved := tg_op = 'UPDATE' and old.status = 'confirmed' and new.status = 'confirmed'
    and (old.starts_at, old.ends_at, old.stylist_id, old.branch_id)
        is distinct from (new.starts_at, new.ends_at, new.stylist_id, new.branch_id);
  v_closed := tg_op = 'UPDATE' and new.status in ('cancelled','completed')
    and old.status is distinct from new.status;
  v_reopened := tg_op = 'UPDATE' and old.status in ('cancelled','completed') and new.status = 'confirmed';
  if v_reopened then new.slot_revision := old.slot_revision + 1; end if;

  if tg_op = 'INSERT' then
    v_previous := null;
  else
    v_previous := jsonb_build_object(
      'status',old.status,'startsAt',old.starts_at,'endsAt',old.ends_at,
      'stylistId',old.stylist_id,'branchId',old.branch_id,'revision',old.slot_revision,
      'slotPass',old.slot_pass_code);
  end if;

  if v_moved then
    new.slot_revision := old.slot_revision + 1;
    -- Direct database slot edits get the same payload truth as the reschedule RPC.
    new.payload := coalesce(new.payload,'{}'::jsonb) || jsonb_build_object(
      'date',to_char(new.starts_at at time zone 'Asia/Kolkata','YYYY-MM-DD'),
      'time',to_char(new.starts_at at time zone 'Asia/Kolkata','HH24:MI'),
      'status',new.status,'bookingReference',new.booking_reference,
      'slotRevision',new.slot_revision,'rescheduledAt',now());
  end if;
  new.payload := coalesce(new.payload,'{}'::jsonb) || jsonb_build_object(
    'status',new.status,'bookingReference',new.booking_reference,
    'slotRevision',new.slot_revision);

  if new.status = 'confirmed' and coalesce(new.payload->>'demo','false') <> 'true' then
    if tg_op = 'INSERT' or old.slot_pass_code is null or v_moved or v_reopened then
      v_code := 'NX-' || upper(replace(new.id::text,'-','')) || '-R' || new.slot_revision::text;
      new.slot_pass_code := v_code;
      insert into public.studioflow_booking_slot_passes(booking_id,code,revision,starts_at,ends_at)
      values(new.id,v_code,new.slot_revision,new.starts_at,new.ends_at)
      on conflict(booking_id,revision) do nothing;
    end if;
  elsif new.status in ('cancelled','completed') then
    -- History retains the code and the appointment snapshot; only the live
    -- column is cleared so it cannot be reused by a later re-confirmation.
    new.slot_pass_code := null;
  else
    new.slot_pass_code := null;
  end if;

  if tg_op = 'UPDATE' and (old.slot_pass_code is not null and old.slot_pass_code is distinct from new.slot_pass_code) then
    update public.studioflow_booking_slot_passes
       set invalidated_at=coalesce(invalidated_at,now()),
           invalidated_reason=coalesce(invalidated_reason,
             case when v_moved then 'rescheduled' else new.status end)
     where booking_id=old.id and code=old.slot_pass_code;
  end if;

  v_current := jsonb_build_object(
    'status',new.status,'startsAt',new.starts_at,'endsAt',new.ends_at,
    'stylistId',new.stylist_id,'branchId',new.branch_id,'revision',new.slot_revision,
    'slotPass',new.slot_pass_code);

  if v_closed or v_moved or v_reopened then
    v_key := coalesce(nullif(new.payload->>'lifecycleEventKey',''), new.id::text||':'||
      case when v_closed then new.status when v_moved then 'rescheduled' else 'confirmed' end||':'||new.slot_revision::text);
    insert into public.studioflow_booking_lifecycle_events
      (booking_id,event_key,kind,revision,actor_id,previous,current)
    values(new.id,v_key,case when v_closed then new.status when v_moved then 'rescheduled' else 'confirmed' end,
      new.slot_revision,(select auth.uid()),v_previous,v_current)
    on conflict(event_key) do nothing;

    -- Stop unsent revision-bound outbox work immediately; sent/accepted
    -- history is immutable and no already-accepted provider message is recalled.
    update public.studioflow_transactional_email_outbox
       set status='suppressed',last_error_code='superseded_booking_revision',
           retryable=false,updated_at=now()
     where booking_id=new.id and status in ('pending','sending')
       and kind like 'booking_%'
       and (
         v_closed
         or (
           event_key<>new.id::text||':'||new.slot_revision::text
           and event_key not like new.id::text||':%:'||new.slot_revision::text
           and event_key not like '%:r'||new.slot_revision::text
         )
       );
  end if;

  if v_closed or v_moved then
    -- Only queued work can be stopped. Accepted/provider-in-flight messages
    -- cannot be recalled and keep their original audit state.
    update public.studioflow_booking_receipts
       set status='skipped',skip_reason=case when v_closed then 'booking_cancelled' else 'booking_rescheduled' end,
           last_attempt_at=now()
     where booking_id=new.id and status='pending'
       and channel in ('customer_email','admin_email','whatsapp');
    update public.studioflow_booking_lifecycle_deliveries
       set status='skipped',skip_reason=case when v_closed then 'booking_cancelled' else 'booking_rescheduled' end,
           last_attempt_at=now()
     where booking_id=new.id and revision<new.slot_revision and status='pending';

    v_details := jsonb_build_object(
      'method',case when coalesce(new.payment_status,new.payload->>'paymentStatus')='pay_at_salon'
                     or coalesce(new.paid_amount,0)=0 then 'venue' else 'online' end,
      'email',new.payload->>'clientEmail','phone',new.payload->>'clientPhone',
      'service',coalesce(new.payload->>'serviceName','Salon service'),
      'date',to_char(new.starts_at at time zone 'Asia/Kolkata','YYYY-MM-DD'),
      'time',to_char(new.starts_at at time zone 'Asia/Kolkata','HH24:MI'),
      'paid',coalesce(new.paid_amount,0),'total',coalesce(new.total_amount,0),
      'remainingBalance',coalesce(new.remaining_amount,0),
      'paymentStatus',coalesce(new.payment_status,new.payload->>'paymentStatus'),
      'emailEventKey',new.id::text||':'||(case when v_closed then new.status when v_moved then 'rescheduled' else 'confirmed' end)||':'||new.slot_revision::text,
      'lifecycleKind',case when v_closed then new.status else 'rescheduled' end,
      'revision',new.slot_revision,'eventKey',v_key,'previous',v_previous,
      'bookingReference',new.booking_reference,'slotPass',new.slot_pass_code,
      'customerName',new.payload->>'clientName','staff',new.payload->>'stylistName',
      'branch',coalesce(new.payload->>'branchName',new.payload->>'branchId',''));

    -- The existing owner/admin alert channel now carries cancellation and
    -- reschedule alerts too, without adding a new push kind/channel.
    insert into public.studioflow_booking_lifecycle_deliveries(booking_id,channel,revision,details)
    values(new.id,'admin_lifecycle',new.slot_revision,v_details)
    on conflict(booking_id,channel,revision) do update set details=excluded.details,
      status='pending',skip_reason=null,last_error_code=null,next_attempt_at=now();

    v_email := nullif(lower(btrim(coalesce(new.payload->>'clientEmail',''))),'');
    if v_email is null and new.customer_id is not null then
      select nullif(lower(btrim(u.email)),'') into v_email from auth.users u where u.id=new.customer_id;
    end if;
    if v_email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
      insert into public.studioflow_booking_lifecycle_deliveries(booking_id,channel,revision,details)
      values(new.id,case when v_closed then 'customer_cancellation' else 'customer_reschedule' end,
        new.slot_revision,v_details)
      on conflict(booking_id,channel,revision) do update set details=excluded.details,
        status=case when public.studioflow_booking_lifecycle_deliveries.status in ('accepted','skipped')
                    then public.studioflow_booking_lifecycle_deliveries.status else 'pending' end,
        last_error_code=case when public.studioflow_booking_lifecycle_deliveries.status in ('accepted','skipped')
                             then public.studioflow_booking_lifecycle_deliveries.last_error_code else null end,
        skip_reason=case when public.studioflow_booking_lifecycle_deliveries.status in ('accepted','skipped')
                         then public.studioflow_booking_lifecycle_deliveries.skip_reason else null end,
        next_attempt_at=case when public.studioflow_booking_lifecycle_deliveries.status in ('pending','sending','review')
                             then now() else public.studioflow_booking_lifecycle_deliveries.next_attempt_at end;
    end if;
  end if;
  return new;
end;
$function$;
revoke all on function studioflow_private.apply_booking_slot_lifecycle() from public,anon,authenticated;
drop trigger if exists studioflow_booking_slot_lifecycle on public.studioflow_bookings;
create trigger studioflow_booking_slot_lifecycle
  before insert or update on public.studioflow_bookings
  for each row execute function studioflow_private.apply_booking_slot_lifecycle();

-- Enrich the existing confirmation/admin receipts without replacing either
-- enqueue implementation. Lifecycle receipts already carry these fields.
create or replace function studioflow_private.enrich_booking_receipt_details()
returns trigger language plpgsql security definer set search_path='' as $function$
declare b public.studioflow_bookings;
begin
  if new.channel not in ('customer_email','admin_email','whatsapp') then return new; end if;
  select * into b from public.studioflow_bookings where id=new.booking_id;
  update public.studioflow_booking_receipts set details=details||jsonb_build_object(
    'customerName',b.payload->>'clientName','staff',b.payload->>'stylistName',
    'branch',coalesce(b.payload->>'branchName',b.payload->>'branchId',''),
    'bookingReference',coalesce(b.booking_reference,b.id::text),'slotPass',b.slot_pass_code,
    'revision',b.slot_revision)
  where booking_id=new.booking_id and channel=new.channel;
  return new;
end;
$function$;
revoke all on function studioflow_private.enrich_booking_receipt_details() from public,anon,authenticated;
drop trigger if exists studioflow_enrich_booking_receipt_details on public.studioflow_booking_receipts;
create trigger studioflow_enrich_booking_receipt_details
  after insert on public.studioflow_booking_receipts
  for each row execute function studioflow_private.enrich_booking_receipt_details();

-- Revision-specific lifecycle deliveries live beside, not inside, the legacy
-- receipt table. Its (booking_id, channel) key remains unchanged for Phase 05
-- and PR #298 compatibility; every reschedule revision gets its own delivery.
create table if not exists public.studioflow_booking_lifecycle_deliveries (
  booking_id uuid not null references public.studioflow_bookings(id) on delete cascade,
  channel text not null check (channel in ('admin_lifecycle','customer_reschedule','customer_cancellation')),
  revision integer not null check (revision > 0),
  details jsonb not null,
  status text not null default 'pending' check (status in ('pending','sending','accepted','review','skipped')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  provider_message_id text,
  last_attempt_at timestamptz,
  accepted_at timestamptz,
  last_error_code text,
  skip_reason text,
  primary key (booking_id, channel, revision)
);
alter table public.studioflow_booking_lifecycle_deliveries enable row level security;
revoke all on public.studioflow_booking_lifecycle_deliveries from public,anon,authenticated;
grant select,update on public.studioflow_booking_lifecycle_deliveries to service_role;
create index if not exists studioflow_booking_lifecycle_deliveries_due_idx
  on public.studioflow_booking_lifecycle_deliveries(next_attempt_at,created_at)
  where status in ('pending','sending');

create or replace function public.studioflow_claim_booking_lifecycle_deliveries(p_booking uuid default null)
returns setof public.studioflow_booking_lifecycle_deliveries
language plpgsql security definer set search_path='' as $function$
begin
  return query
  with candidates as (
    select booking_id,channel,revision from public.studioflow_booking_lifecycle_deliveries
     where next_attempt_at<=now() and attempts<8 and created_at>now()-interval '23 hours'
       and (p_booking is null or booking_id=p_booking)
       and status in ('pending','sending')
     order by next_attempt_at,created_at limit 15
     for update skip locked
  ) update public.studioflow_booking_lifecycle_deliveries r
      set status='sending',attempts=r.attempts+1,next_attempt_at=now()+interval '5 minutes',
          last_attempt_at=now(),last_error_code=null
    from candidates c where r.booking_id=c.booking_id and r.channel=c.channel and r.revision=c.revision
    returning r.*;
end;
$function$;
revoke all on function public.studioflow_claim_booking_lifecycle_deliveries(uuid) from public,anon,authenticated;
grant execute on function public.studioflow_claim_booking_lifecycle_deliveries(uuid) to service_role;

-- Customer/owner read models only expose a current, unexpired pass.
create or replace function public.studioflow_customer_booking_pass(p_booking uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'reference',coalesce(b.booking_reference,b.id::text),
    'revision',b.slot_revision,
    'slotPass',case when b.status='confirmed' and b.ends_at>now()
      and exists(select 1 from public.studioflow_booking_slot_passes p
                 where p.booking_id=b.id and p.code=b.slot_pass_code
                   and p.revision=b.slot_revision and p.invalidated_at is null)
      then b.slot_pass_code else null end,
    'status',b.status,'startsAt',b.starts_at,'endsAt',b.ends_at,
    'emailStatus',coalesce((select r.status from public.studioflow_booking_receipts r
      where r.booking_id=b.id and r.channel='customer_email'),'not_queued'),
    'whatsappStatus',coalesce((select r.status from public.studioflow_booking_receipts r
      where r.booking_id=b.id and r.channel='whatsapp'),'not_queued')
  ) from public.studioflow_bookings b
  where b.id=p_booking and b.customer_id=(select auth.uid())
    and coalesce(b.payload->>'demo','false')<>'true';
$$;
revoke all on function public.studioflow_customer_booking_pass(uuid) from public,anon,authenticated;
grant execute on function public.studioflow_customer_booking_pass(uuid) to authenticated;

create or replace function public.studioflow_owner_verify_slot_pass(
  p_owner uuid,p_pass text,p_booking uuid default null,p_revision integer default null
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare
  v_actor uuid:=(select auth.uid());
  v_limit public.studioflow_slot_pass_verification_limits;
  v_b public.studioflow_bookings;
  v_result jsonb;
begin
  if v_actor is null or p_owner is null or v_actor<>p_owner
     or not (exists(select 1 from public.studioflow_accounts a where a.user_id=p_owner)
             or coalesce(public.studioflow_active_staff_owner()=p_owner,false)) then
    -- Do not reveal whether a code belongs to another workspace.
    return jsonb_build_object('verified',false,'reason','not_authorized');
  end if;
  if p_pass is null or length(btrim(p_pass)) not between 4 and 80 then
    return jsonb_build_object('verified',false,'reason','invalid_pass');
  end if;

  insert into public.studioflow_slot_pass_verification_limits(actor_id,window_started_at,attempts)
  values(v_actor,now(),1)
  on conflict(actor_id) do update set
    window_started_at=case when studioflow_slot_pass_verification_limits.window_started_at<now()-interval '1 minute' then now() else studioflow_slot_pass_verification_limits.window_started_at end,
    attempts=case when studioflow_slot_pass_verification_limits.window_started_at<now()-interval '1 minute' then 1 else studioflow_slot_pass_verification_limits.attempts+1 end
  returning * into v_limit;
  if v_limit.attempts>10 then
    return jsonb_build_object('verified',false,'reason','rate_limited','retryAfterSeconds',
      greatest(1,ceil(extract(epoch from(v_limit.window_started_at+interval '1 minute'-now())))::integer));
  end if;

  select b.* into v_b from public.studioflow_bookings b
  where b.owner_id=p_owner and b.slot_pass_code=upper(btrim(p_pass))
    and b.status='confirmed' and b.ends_at>now()
    and coalesce(b.payload->>'demo','false')<>'true'
    and (p_booking is null or b.id=p_booking)
    and (p_revision is null or b.slot_revision=p_revision)
    and exists(select 1 from public.studioflow_booking_slot_passes p
               where p.booking_id=b.id and p.code=b.slot_pass_code
                 and p.revision=b.slot_revision and p.invalidated_at is null)
    and (v_actor=b.owner_id or public.studioflow_is_assigned_branch(
      b.owner_id,coalesce(b.branch_id::text,nullif(b.payload->>'branchId',''))));
  if v_b.id is null then return jsonb_build_object('verified',false,'reason','invalid_or_inactive_pass');end if;

  v_result:=jsonb_build_object(
    'verified',true,'reason','active','bookingId',v_b.id,
    'reference',v_b.booking_reference,'revision',v_b.slot_revision,'slotPass',v_b.slot_pass_code,
    'customerName',v_b.payload->>'clientName','services',v_b.payload->>'serviceName',
    'staff',v_b.payload->>'stylistName','branch',coalesce(v_b.payload->>'branchName',v_b.payload->>'branchId',''),
    'startsAt',v_b.starts_at,'endsAt',v_b.ends_at,
    'paid',coalesce(v_b.paid_amount,0),'due',coalesce(v_b.remaining_amount,0),
    'message','Appointment verified. Continue in the existing owner workflow; no status or payment was changed.');
  return v_result;
end;
$function$;
revoke all on function public.studioflow_owner_verify_slot_pass(uuid,text,uuid,integer) from public,anon,authenticated;
grant execute on function public.studioflow_owner_verify_slot_pass(uuid,text,uuid,integer) to authenticated;

-- Replace the temporary cancel/reconfirm reschedule with a single validated
-- slot move. The booking row lock serializes concurrent reschedules; staff
-- advisory locks use the same canonical order as booking/payment settlement.
create or replace function studioflow_android_private.reschedule(p_booking uuid,p_date date,p_time text,p_stylist text,p_expected_revision integer default null)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare
  b public.studioflow_bookings;
  w public.studioflow_websites;
  v_services jsonb;
  v_chosen jsonb;
  v_start timestamptz;
  v_staff text;
  v_cancel_hours numeric;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode='42501';end if;
  select * into b from public.studioflow_bookings where id=p_booking and customer_id=auth.uid() for update;
  if b.id is null or b.status<>'confirmed' then raise exception 'Choose a confirmed appointment to reschedule';end if;
  if p_expected_revision is not null and b.slot_revision<>p_expected_revision then
    raise exception 'Appointment changed. Refresh and choose the slot again.' using errcode='42501';
  end if;
  select * into w from public.studioflow_websites where owner_id=b.owner_id;
  if w.owner_id is null then raise exception 'Salon is unavailable';end if;
  if b.branch_id is not null then perform set_config('studioflow.branch_id',b.branch_id::text,true);end if;
  select coalesce((draft->'extras'->>'cancellationWindow')::numeric,24) into v_cancel_hours
    from public.studioflow_accounts where user_id=b.owner_id;
  if b.starts_at<=now()+greatest(0,v_cancel_hours)*interval '1 hour' then
    raise exception 'Contact the salon to reschedule inside its cancellation window';
  end if;
  v_services:=coalesce((select jsonb_agg(s->>'id') from jsonb_array_elements(b.payload->'serviceItems') s),
    jsonb_build_array(b.payload->>'serviceId'));
  perform pg_advisory_xact_lock(hashtextextended(b.owner_id::text||least(b.stylist_id,p_stylist),0));
  perform pg_advisory_xact_lock(hashtextextended(b.owner_id::text||greatest(b.stylist_id,p_stylist),0));
  -- Validate against the real conflict checks. Never disable the conflict or
  -- notification guards with the legacy temporary-move setting.
  select s into v_chosen from jsonb_array_elements(studioflow_android_private.slots(w.slug,v_services,p_date,p_stylist)) s
   where s->>'time'=p_time and s->>'stylistId'=p_stylist;
  if v_chosen is null then raise exception 'New slot unavailable. Your original booking has been retained.';end if;
  if coalesce((select sum((s->>'durationMinutes')::int) from jsonb_array_elements(w.content->'services') s
      where v_services ? (s->>'id')),0)*interval '1 minute'<>b.ends_at-b.starts_at then
    raise exception 'Service duration changed. Contact the salon to move this booking.';
  end if;
  v_start:=(p_date+p_time::time) at time zone 'Asia/Kolkata';
  select s->>'name' into v_staff from jsonb_array_elements(w.content->'stylists') s where s->>'id'=p_stylist;
  update public.studioflow_bookings set stylist_id=p_stylist,starts_at=v_start,
    ends_at=v_start+(b.ends_at-b.starts_at),
    payload=coalesce(payload,'{}'::jsonb)||jsonb_build_object(
      'date',p_date,'time',p_time,'stylistId',p_stylist,'stylistName',v_staff,
      'rescheduledAt',now(),'lifecycleEventKey',p_booking::text||':rescheduled:'||(b.slot_revision+1)::text)
  where id=b.id and status='confirmed' and slot_revision=b.slot_revision;
  if not found then raise exception 'Appointment changed. Refresh and choose the slot again.' using errcode='42501';end if;
  return(select to_jsonb(row) from public.studioflow_bookings row where id=b.id);
end;
$function$;

-- Keep queued reminder jobs current: remove only obsolete revision-bound work.
-- Sent/failed/suppressed history remains untouched and provider acceptance is
-- never described as recall. The worker also checks live booking state.
create or replace function public.studioflow_email_cancel_booking_queue(p_booking uuid)
returns integer language sql security definer set search_path='' as $function$
  with obsolete as (
    select event_key, kind from public.studioflow_transactional_email_outbox
    where booking_id=p_booking and status in ('pending','sending')
      and kind like 'booking_%' and event_key not like '%:r'||(
        select slot_revision::text from public.studioflow_bookings where id=p_booking
      )
      for update skip locked
  ), updated as (
    update public.studioflow_transactional_email_outbox o set status='suppressed',
      last_error_code='superseded_booking_revision', retryable=false, updated_at=now()
    from obsolete where o.event_key=obsolete.event_key returning 1
  ) select count(*)::int from updated;
$function$;
revoke all on function public.studioflow_email_cancel_booking_queue(uuid) from public,anon,authenticated;
grant execute on function public.studioflow_email_cancel_booking_queue(uuid) to service_role;

-- Preserve the released four-argument RPC for existing mobile clients.
create or replace function public.studioflow_android_reschedule(p_booking uuid,p_date date,p_time text,p_stylist text)
returns jsonb language sql security invoker set search_path='' as $function$
  select studioflow_android_private.reschedule(p_booking,p_date,p_time,p_stylist,null);
$function$;
revoke all on function public.studioflow_android_reschedule(uuid,date,text,text) from public,anon,authenticated;
grant execute on function public.studioflow_android_reschedule(uuid,date,text,text) to authenticated;
-- Newer clients can additionally reject a stale screen using the revision they
-- actually displayed; the server still serializes on the booking row lock.
create or replace function public.studioflow_android_reschedule_revisioned(p_booking uuid,p_date date,p_time text,p_stylist text,p_expected_revision integer)
returns jsonb language sql security invoker set search_path='' as $function$
  select studioflow_android_private.reschedule(p_booking,p_date,p_time,p_stylist,p_expected_revision);
$function$;
revoke all on function public.studioflow_android_reschedule_revisioned(uuid,date,text,text,integer) from public,anon,authenticated;
grant execute on function public.studioflow_android_reschedule_revisioned(uuid,date,text,text,integer) to authenticated;

commit;
