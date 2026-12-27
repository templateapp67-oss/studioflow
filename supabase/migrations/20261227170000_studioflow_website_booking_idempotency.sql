-- Website booking idempotency for the canonical StudioFlow booking writer.
-- Reuse the existing customer/request ledger; do not introduce a second booking system.
begin;

create or replace function studioflow_private.book(p_slug text,p_request jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor uuid := auth.uid();
  w public.studioflow_websites;
  svc jsonb;
  staff jsonb;
  candidate jsonb;
  start_time timestamptz;
  end_time timestamptz;
  payload jsonb;
  bid uuid := gen_random_uuid();
  v_request_id uuid;
  fingerprint text;
  existing public.studioflow_android_requests;
  existing_payload jsonb;
  selected_branch uuid := nullif(current_setting('studioflow.branch_id', true), '')::uuid;
  branch_count integer;
begin
  if actor is null then
    raise exception 'Please sign in to book an appointment' using errcode = '42501';
  end if;
  if jsonb_typeof(p_request) is distinct from 'object' then
    raise exception 'Booking details are invalid' using errcode = '22023';
  end if;
  if coalesce(p_request->>'requestId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    raise exception 'A valid booking request ID is required' using errcode = '22023';
  end if;
  v_request_id := (p_request->>'requestId')::uuid;

  select * into w
  from public.studioflow_websites
  where slug = p_slug;
  if w.owner_id is null then
    raise exception 'Website is not published';
  end if;

  if nullif(btrim(p_request->>'branchId'), '') is not null then
    begin
      selected_branch := (p_request->>'branchId')::uuid;
    exception when invalid_text_representation then
      raise exception 'Selected location is invalid' using errcode = '22023';
    end;
  end if;

  -- Resolve the implicit single active location before fingerprinting. A
  -- multiple-location site must carry the explicit location selected by UI.
  if selected_branch is null then
    select count(*) into branch_count
    from public.branches b
    where b.site_id = w.owner_id and b.is_active;
    if branch_count > 1 then
      raise exception 'Choose a location before booking' using errcode = '22023';
    elsif branch_count = 1 then
      select b.id into selected_branch
      from public.branches b
      where b.site_id = w.owner_id and b.is_active
      order by b.created_at, b.id
      limit 1;
    elsif exists (select 1 from public.branches b where b.site_id = w.owner_id) then
      raise exception 'Selected location is unavailable' using errcode = '22023';
    end if;
  end if;
  if selected_branch is not null then
    if not exists (
      select 1 from public.branches b
      where b.site_id = w.owner_id and b.id = selected_branch and b.is_active
    ) then
      raise exception 'Selected location is unavailable' using errcode = '22023';
    end if;
    perform set_config('studioflow.branch_id', selected_branch::text, true);
  end if;

  -- The client-generated display id and timestamp change on a network retry;
  -- all booking inputs remain fingerprinted. jsonb text is key-order stable.
  fingerprint := md5(jsonb_build_array(
    p_slug,
    actor,
    selected_branch,
    p_request - 'id' - 'requestId' - 'createdAt'
  )::text);

  -- Serialize the same customer's retries before reading the shared ledger.
  -- The lookup deliberately precedes availability checks: the first request
  -- has already occupied the slot, but its identical retry must still replay.
  perform pg_advisory_xact_lock(hashtextextended(actor::text || v_request_id::text, 8));
  select * into existing
  from public.studioflow_android_requests
  where customer_id = actor and request_id = v_request_id;

  if existing.booking_id is not null then
    if existing.fingerprint is distinct from fingerprint then
      raise exception 'Request ID has already been used with a different booking payload'
        using errcode = '22023';
    end if;
    select b.payload into existing_payload
    from public.studioflow_bookings b
    where b.id = existing.booking_id
      and b.owner_id = w.owner_id
      and b.customer_id = actor
      and (selected_branch is null or b.branch_id is not distinct from selected_branch);
    if existing_payload is null then
      raise exception 'Booking request ledger does not match its original booking'
        using errcode = '22023';
    end if;
    return existing_payload;
  end if;

  if w.published_at is null or w.published_at > now() then
    raise exception 'Website is not published';
  end if;
  if coalesce(p_request->>'date', '') = ''
     or coalesce(p_request->>'time', '') = ''
     or coalesce(p_request->>'stylistId', '') = ''
     or coalesce(p_request->>'serviceId', '') = '' then
    raise exception 'Choose a service, specialist, date and time' using errcode = '22023';
  end if;

  select s into svc
  from jsonb_array_elements(w.content->'services') s
  where s->>'id' = p_request->>'serviceId';

  select slot into candidate
  from jsonb_array_elements(studioflow_private.availability(
    p_slug,
    p_request->>'serviceId',
    (p_request->>'date')::date,
    p_request->>'stylistId'
  )) slot
  where slot->>'time' = p_request->>'time'
    and coalesce((slot->>'available')::boolean, false);

  if candidate is null then
    raise exception 'This slot has just been booked or is unavailable. Choose another time.';
  end if;

  select s into staff
  from jsonb_array_elements(w.content->'stylists') s
  where s->>'id' = candidate->>'stylistId';

  if svc is null or staff is null then
    raise exception 'Choose an available service and specialist';
  end if;
  if coalesce(btrim(p_request->>'clientName'), '') = ''
     or length(regexp_replace(coalesce(p_request->>'clientPhone', ''), '[^0-9]', '', 'g')) < 10 then
    raise exception 'Enter your name and a valid phone number';
  end if;

  start_time := ((p_request->>'date')::date + (p_request->>'time')::time) at time zone 'Asia/Kolkata';
  end_time := start_time + greatest(1, (svc->>'durationMinutes')::int) * interval '1 minute';
  if start_time is null or start_time < now() or start_time > now() + interval '90 days' then
    raise exception 'Choose a future appointment within 90 days';
  end if;
  if (select count(*) from public.studioflow_bookings
      where customer_id = actor and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many booking requests. Please try later.';
  end if;

  -- Preserve the existing per-owner/specialist lock and revalidate the live
  -- published slot after the lock, not just the earlier display result.
  perform pg_advisory_xact_lock(hashtextextended(w.owner_id::text || (staff->>'id'), 0));
  if not exists (
    select 1
    from jsonb_array_elements(studioflow_private.availability(
      p_slug,
      p_request->>'serviceId',
      (p_request->>'date')::date,
      staff->>'id'
    )) slot
    where slot->>'time' = p_request->>'time'
      and coalesce((slot->>'available')::boolean, false)
  ) then
    raise exception 'This slot has just been booked or is unavailable. Choose another time.';
  end if;
  if exists (
    select 1
    from public.studioflow_bookings
    where owner_id = w.owner_id
      and stylist_id = staff->>'id'
      and status in ('pending', 'confirmed')
      and (status = 'confirmed' or hold_expires_at is null or hold_expires_at > now())
      and starts_at < end_time and ends_at > start_time
  ) then
    raise exception 'This slot has just been booked. Choose another time.';
  end if;

  payload := jsonb_build_object(
    'id', bid,
    'clientName', left(btrim(p_request->>'clientName'), 150),
    'clientPhone', left(p_request->>'clientPhone', 30),
    'clientEmail', (select email from auth.users where id = actor),
    'serviceId', svc->>'id',
    'serviceName', svc->>'name',
    'servicePrice', (svc->>'price')::numeric,
    'stylistId', staff->>'id',
    'stylistName', staff->>'name',
    'date', p_request->>'date',
    'time', p_request->>'time',
    'status', 'pending',
    'paymentStatus', 'pay_at_salon',
    'amountPaid', 0,
    'createdAt', now()
  );

  insert into public.studioflow_bookings as sb(
    id, owner_id, customer_id, stylist_id, starts_at, ends_at,
    status, payload, hold_expires_at, branch_id
  )
  values (
    bid, w.owner_id, actor, staff->>'id', start_time, end_time,
    'pending', payload, now() + interval '15 minutes',
    coalesce(selected_branch, nullif(candidate->>'branchId', '')::uuid)
  )
  returning sb.payload into payload;

  insert into public.studioflow_android_requests(customer_id, request_id, fingerprint, booking_id)
  values (actor, v_request_id, fingerprint, bid);

  return payload;
end
$function$;

-- The public wrapper keeps its existing signature and authentication model.
create or replace function public.studioflow_book(p_slug text, p_request jsonb)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select studioflow_private.book(p_slug, p_request)
$function$;

revoke all on function studioflow_private.book(text, jsonb) from public, anon;
grant execute on function studioflow_private.book(text, jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
