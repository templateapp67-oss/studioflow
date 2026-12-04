begin;

create table studioflow_commercial.marketplace_reservations (
  booking_id uuid primary key references public.studioflow_bookings(id) on delete cascade,
  workspace_term_id uuid not null references studioflow_commercial.workspace_terms(id),
  service_paise bigint not null check (service_paise > 0)
);
alter table studioflow_commercial.marketplace_reservations enable row level security;
revoke all on studioflow_commercial.marketplace_reservations from public, anon, authenticated, service_role;

-- A distinct directory reservation action reuses the standard booking engine.
-- Attribution is written only for a new booking, under the same request lock
-- as the booking engine, and all eligible amounts come from the saved quote.
create function public.studioflow_marketplace_book(
  p_slug text, p_services jsonb, p_date date, p_time text, p_stylist text,
  p_name text, p_phone text, p_instructions text, p_request uuid, p_branch uuid default null
)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  customer uuid := auth.uid();
  replay boolean;
  result jsonb;
  booking public.studioflow_bookings;
  term_id uuid;
  service_amount bigint;
begin
  if customer is null or p_request is null then
    raise exception 'Marketplace booking requires an authenticated customer and request ID' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(customer::text||p_request::text,8));
  select exists (
    select 1 from public.studioflow_android_requests where customer_id = customer and request_id = p_request
  ) into replay;
  if p_branch is null then
    result := public.studioflow_android_book(p_slug,p_services,p_date,p_time,p_stylist,p_name,p_phone,p_instructions,p_request);
  else
    result := public.studioflow_branch_android_book(p_slug,p_services,p_date,p_time,p_stylist,p_name,p_phone,p_instructions,p_request,p_branch);
  end if;
  if replay then
    return result;
  end if;

  select * into strict booking from public.studioflow_bookings
  where id = (result->>'id')::uuid and customer_id = customer;
  select t.id into term_id
  from studioflow_commercial.active_workspace_term(booking.owner_id, booking.created_at) t
  join studioflow_commercial.plan_versions p on p.id = t.plan_version_id
  where p.plan_key = 'marketplace_partner' and p.billing_period = 'partner'
    and p.entitlements->>'commission_bps' = '1000';
  service_amount := round((booking.payload->>'servicePrice')::numeric * 100);
  if term_id is not null and service_amount > 0 then
    insert into studioflow_commercial.marketplace_reservations(booking_id,workspace_term_id,service_paise)
    values (booking.id,term_id,service_amount);
  end if;
  return result;
end;
$$;

create function public.studioflow_attribute_marketplace_checkout(p_booking uuid)
returns boolean language plpgsql security definer set search_path to '' as $$
declare
  reservation studioflow_commercial.marketplace_reservations;
  booking public.studioflow_bookings;
begin
  select * into reservation from studioflow_commercial.marketplace_reservations where booking_id = p_booking;
  if not found then return false; end if;
  select * into strict booking from public.studioflow_bookings where id = p_booking for update;
  if booking.web_checkout_method is distinct from 'online'
     or round((booking.payload->>'servicePrice')::numeric * 100) is distinct from reservation.service_paise::numeric
     or not exists (
       select 1 from studioflow_commercial.active_workspace_term(booking.owner_id, booking.created_at)
       where id = reservation.workspace_term_id
     ) then
    raise exception 'Marketplace checkout does not match the reservation';
  end if;
  perform public.studioflow_attribute_marketplace_booking(
    p_booking, p_booking::text, reservation.service_paise, reservation.service_paise
  );
  return true;
end;
$$;

revoke all on function public.studioflow_marketplace_book(text,jsonb,date,text,text,text,text,text,uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.studioflow_marketplace_book(text,jsonb,date,text,text,text,text,text,uuid,uuid)
  to authenticated;
revoke all on function public.studioflow_attribute_marketplace_checkout(uuid) from public, anon, authenticated;
grant execute on function public.studioflow_attribute_marketplace_checkout(uuid) to service_role;

commit;
