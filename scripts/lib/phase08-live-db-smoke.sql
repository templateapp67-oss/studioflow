-- Controlled synthetic production smoke test. Every fixture and queued job is
-- created in this transaction and removed by the intentional terminal error.
-- No worker can observe uncommitted rows, so no email, push, refund or other
-- provider request is dispatched. The runner parses PHASE08_SMOKE_RESULT and
-- then verifies that the synthetic Auth rows are absent.
begin;

do $smoke$
declare
  v_owner uuid := gen_random_uuid();
  v_customer uuid := gen_random_uuid();
  v_branch uuid;
  v_booking uuid := gen_random_uuid();
  v_slug text;
  v_start timestamptz;
  v_end timestamptz;
  v_booking_row public.studioflow_bookings%rowtype;
  v_pass text;
  v_reference text;
  v_check jsonb;
  v_result jsonb;
  v_old_reminder text;
  v_new_reminder text;
  v_days text[] := array['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  v_day text;
  v_order text := 'order_phase08_smoke_' || replace(gen_random_uuid()::text,'-','');
  v_payment text := 'pay_phase08_smoke_' || replace(gen_random_uuid()::text,'-','');
begin
  v_slug := 'phase08-smoke-' || substr(replace(v_owner::text,'-',''),1,12);
  v_start := (((now() at time zone 'Asia/Kolkata')::date + 7) + time '10:00') at time zone 'Asia/Kolkata';
  v_end := v_start + interval '30 minutes';

  insert into auth.users(id,email,aud,role,is_sso_user,is_anonymous)
  values
    (v_owner,'phase08-smoke-owner-' || v_owner || '@example.invalid','authenticated','authenticated',false,false),
    (v_customer,'phase08-smoke-customer-' || v_customer || '@example.invalid','authenticated','authenticated',false,false);

  insert into public.studioflow_accounts(user_id,draft)
  values(v_owner,jsonb_build_object(
    'profile',jsonb_build_object('businessName','Phase 08 Smoke','businessType','barber','subdomain',v_slug),
    'services',jsonb_build_array(jsonb_build_object('id','cut','name','Haircut','category','Hair','description','Synthetic smoke only','price',800,'durationMinutes',30)),
    'stylists',jsonb_build_array(jsonb_build_object('id','one','name','Smoke Stylist','role','Stylist','status','Available','assignedServices',jsonb_build_array('cut'),'experienceYears',1,'isTemplateSeed',false,'isActive',true,
      'schedule',(select jsonb_agg(jsonb_build_object('day',day,'enabled',true,'fromTime','09:00','toTime','20:00')) from unnest(v_days) day))),
    'extras',jsonb_build_object('cancellationWindow',0)));

  insert into public.studioflow_websites(owner_id,slug,content)
  values(v_owner,v_slug,jsonb_build_object(
    'profile',jsonb_build_object('businessName','Phase 08 Smoke','businessType','barber','subdomain',v_slug),
    'services',jsonb_build_array(jsonb_build_object('id','cut','name','Haircut','category','Hair','description','Synthetic smoke only','price',800,'durationMinutes',30)),
    'stylists',jsonb_build_array(jsonb_build_object('id','one','name','Smoke Stylist','role','Stylist','status','Available','assignedServices',jsonb_build_array('cut'),'experienceYears',1,'isTemplateSeed',false,'isActive',true,
      'schedule',(select jsonb_agg(jsonb_build_object('day',day,'enabled',true,'fromTime','09:00','toTime','20:00')) from unnest(v_days) day)))));

  select id into v_branch from public.branches where site_id=v_owner and is_active order by id limit 1;
  if v_branch is null then
    raise exception 'PHASE08_SMOKE_FAILURE: expected the synthetic owner account to provision one active branch';
  end if;
  update public.branches set operating_hours=(
    select jsonb_agg(jsonb_build_object('day',day,'enabled',true,'fromTime','09:00','toTime','20:00')) from unnest(v_days) day
  ) where id=v_branch and site_id=v_owner;
  foreach v_day in array v_days loop
    insert into public.studioflow_staff_branch_schedules(site_id,branch_id,staff_id,day_of_week,starts_at,ends_at,is_active)
    values(v_owner,v_branch,'one',v_day,'09:00','20:00',true);
  end loop;

  insert into public.studioflow_bookings
    (id,owner_id,customer_id,branch_id,stylist_id,status,starts_at,ends_at,total_amount,paid_amount,remaining_amount,payload)
  values
    (v_booking,v_owner,v_customer,v_branch,'one','confirmed',v_start,v_end,800,200,600,jsonb_build_object(
      'branchId',v_branch,'branchName','Smoke Branch','clientName','Synthetic Customer',
      'clientPhone','9876543210','clientEmail','phase08-smoke-customer-' || v_customer || '@example.invalid',
      'serviceId','cut','serviceName','Haircut','servicePrice',800,
      'serviceItems',jsonb_build_array(jsonb_build_object('id','cut','name','Haircut','price',800,'durationMinutes',30)),
      'durationMinutes',30,'stylistId','one','stylistName','Smoke Stylist',
      'date',to_char(v_start at time zone 'Asia/Kolkata','YYYY-MM-DD'),
      'time',to_char(v_start at time zone 'Asia/Kolkata','HH24:MI'),
      'amountPaid',200,'paymentStatus','paid_deposit'));

  select * into v_booking_row from public.studioflow_bookings where id=v_booking;
  if v_booking_row.slot_revision<>1 or v_booking_row.slot_pass_code is null
     or v_booking_row.slot_pass_code !~ '^NX-.+-R1$' or v_booking_row.booking_reference is null then
    raise exception 'PHASE08_SMOKE_FAILURE: initial revision/reference/pass contract';
  end if;
  v_pass := v_booking_row.slot_pass_code;
  v_reference := v_booking_row.booking_reference;
  v_old_reminder := 'booking-reminder:' || v_booking;
  v_new_reminder := v_old_reminder || ':r2';
  if not exists(select 1 from public.studioflow_transactional_email_outbox
     where event_key=v_old_reminder and kind='booking_reminder' and status='pending') then
    raise exception 'PHASE08_SMOKE_FAILURE: initial revision-bound reminder was not queued';
  end if;

  perform set_config('request.jwt.claim.sub',v_customer::text,false);
  set local role authenticated;
  select public.studioflow_customer_booking_pass(v_booking) into v_check;
  reset role;
  perform set_config('request.jwt.claim.sub','',false);
  if coalesce((v_check->>'slotPass')::text,'')<>v_pass or (v_check->>'revision')::int<>1 then
    raise exception 'PHASE08_SMOKE_FAILURE: customer current-pass read model';
  end if;

  perform set_config('request.jwt.claim.sub',v_owner::text,false);
  set local role authenticated;
  select public.studioflow_owner_verify_slot_pass(v_owner,v_pass,v_booking,1) into v_check;
  reset role;
  perform set_config('request.jwt.claim.sub','',false);
  if coalesce((v_check->>'verified')::boolean,false) is not true then
    raise exception 'PHASE08_SMOKE_FAILURE: owner current-pass verification';
  end if;

  update public.studioflow_bookings
     set starts_at=starts_at+interval '1 day',ends_at=ends_at+interval '1 day'
   where id=v_booking;
  select * into v_booking_row from public.studioflow_bookings where id=v_booking;
  if v_booking_row.slot_revision<>2 or v_booking_row.slot_pass_code=v_pass
     or v_booking_row.slot_pass_code !~ '^NX-.+-R2$' or v_booking_row.booking_reference<>v_reference then
    raise exception 'PHASE08_SMOKE_FAILURE: atomic revision/pass replacement';
  end if;
  if not exists(select 1 from public.studioflow_booking_slot_passes
     where booking_id=v_booking and revision=1 and invalidated_reason='rescheduled') then
    raise exception 'PHASE08_SMOKE_FAILURE: old pass audit invalidation';
  end if;
  if not exists(select 1 from public.studioflow_booking_lifecycle_events
     where booking_id=v_booking and kind='rescheduled' and revision=2) then
    raise exception 'PHASE08_SMOKE_FAILURE: reschedule lifecycle history';
  end if;
  if not exists(select 1 from public.studioflow_booking_lifecycle_deliveries
     where booking_id=v_booking and channel='customer_reschedule' and revision=2 and status='pending') then
    raise exception 'PHASE08_SMOKE_FAILURE: revisioned reschedule delivery';
  end if;
  if (select status from public.studioflow_transactional_email_outbox where event_key=v_old_reminder)<>'suppressed'
     or not exists(select 1 from public.studioflow_transactional_email_outbox
        where event_key=v_new_reminder and kind='booking_reminder' and status='pending') then
    raise exception 'PHASE08_SMOKE_FAILURE: reminder supersession/replacement';
  end if;
  if not exists(select 1 from nexora_push_private.outbox
     where event_key='booking_confirmed:' || v_booking || ':r2' and kind='booking_confirmed') then
    raise exception 'PHASE08_SMOKE_FAILURE: revision-bound push event';
  end if;

  perform set_config('request.jwt.claim.sub',v_owner::text,false);
  set local role authenticated;
  select public.studioflow_owner_verify_slot_pass(v_owner,v_pass,v_booking,1) into v_check;
  reset role;
  perform set_config('request.jwt.claim.sub','',false);
  if coalesce((v_check->>'verified')::boolean,true) is not false then
    raise exception 'PHASE08_SMOKE_FAILURE: stale pass rejection';
  end if;

  insert into public.studioflow_payment_orders(booking_id,order_id,amount_paise,status,payment_id)
  values(v_booking,v_order,20000,'captured',v_payment);
  perform set_config('request.jwt.claim.sub',v_owner::text,false);
  set local role authenticated;
  perform public.studioflow_update_booking(v_booking,'cancelled');
  reset role;
  perform set_config('request.jwt.claim.sub','',false);

  select * into v_booking_row from public.studioflow_bookings where id=v_booking;
  if v_booking_row.status<>'cancelled' or v_booking_row.slot_pass_code is not null
     or v_booking_row.booking_reference<>v_reference then
    raise exception 'PHASE08_SMOKE_FAILURE: cancellation/reference/pass contract';
  end if;
  if (select status from public.studioflow_payment_orders where booking_id=v_booking)<>'refund_required' then
    raise exception 'PHASE08_SMOKE_FAILURE: captured payment was not retained for refund';
  end if;
  if not exists(select 1 from public.studioflow_booking_lifecycle_events
     where booking_id=v_booking and kind='cancelled' and revision=2) then
    raise exception 'PHASE08_SMOKE_FAILURE: cancellation lifecycle history';
  end if;
  if not exists(select 1 from public.studioflow_booking_lifecycle_deliveries
     where booking_id=v_booking and channel='customer_cancellation' and revision=2 and status='pending') then
    raise exception 'PHASE08_SMOKE_FAILURE: cancellation delivery';
  end if;
  if (select status from public.studioflow_transactional_email_outbox where event_key=v_new_reminder)<>'suppressed' then
    raise exception 'PHASE08_SMOKE_FAILURE: cancelled reminder suppression';
  end if;

  v_result := jsonb_build_object(
    'bookingId',v_booking,'revision progression',jsonb_build_array(1,2),
    'referencePreserved',true,'oldPassRejected',true,'newPassIssued',true,
    'rescheduleHistory',true,'cancellationHistory',true,'refundRetained',true,
    'reminderSuperseded',true,'replacementReminderQueued',true,
    'pushRevisionBound',true,'providerRequests',0,'transactionRolledBack',true);
  raise exception 'PHASE08_SMOKE_RESULT=%',v_result::text;
end;
$smoke$;

rollback;
