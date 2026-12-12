begin;

create table public.studioflow_salon_products (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.studioflow_accounts(user_id),
  kind text not null check (kind in ('package', 'membership')),
  name text not null check (char_length(btrim(name)) between 2 and 100),
  price_paise integer not null check (price_paise between 100 and 2500000),
  visits integer not null check (visits between 1 and 100),
  validity_days integer not null check (validity_days between 1 and 730),
  service_id text not null check (char_length(service_id) between 1 and 120),
  active boolean not null default true
);
create index studioflow_salon_products_owner_idx on public.studioflow_salon_products(owner_id, active);
alter table public.studioflow_salon_products enable row level security;
revoke all on public.studioflow_salon_products from public, anon, authenticated;
grant select on public.studioflow_salon_products to authenticated;

create function studioflow_commercial.salon_commerce_enabled(p_owner uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from studioflow_commercial.active_workspace_term(p_owner, now()) term
    join studioflow_commercial.plan_versions plan on plan.id = term.plan_version_id
    where plan.plan_key in ('grow', 'standard', 'premium')
  );
$$;
revoke all on function studioflow_commercial.salon_commerce_enabled(uuid) from public, anon, authenticated;
create policy studioflow_salon_products_owner on public.studioflow_salon_products for select to authenticated
  using (owner_id = (select auth.uid()));

create table public.studioflow_salon_purchases (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users(id),
  owner_id uuid not null references public.studioflow_accounts(user_id),
  product_id uuid references public.studioflow_salon_products(id),
  kind text not null check (kind in ('credit', 'package', 'membership')),
  name text not null,
  amount_paise integer not null check (amount_paise between 100 and 2500000),
  service_id text,
  purchased_visits integer,
  validity_days integer,
  remaining_paise integer not null default 0 check (remaining_paise between 0 and amount_paise),
  remaining_visits integer not null default 0 check (remaining_visits between 0 and coalesce(purchased_visits, 0)),
  channel text not null check (channel in ('venue', 'online')),
  environment text check (environment in ('test', 'live')),
  status text not null default 'pending' check (status in ('pending', 'paid', 'cancelled', 'refund_review')),
  payment_method text check (payment_method in ('cash', 'upi', 'card', 'razorpay')),
  paid_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  check ((kind = 'credit') = (product_id is null)),
  check (channel = 'online' or environment is null)
);
create index studioflow_salon_purchases_owner_idx on public.studioflow_salon_purchases(owner_id, created_at desc);
create index studioflow_salon_purchases_wallet_idx on public.studioflow_salon_purchases(customer_id, owner_id, status, created_at);
alter table public.studioflow_salon_purchases enable row level security;
revoke all on public.studioflow_salon_purchases from public, anon, authenticated;
grant select on public.studioflow_salon_purchases to authenticated;
create policy studioflow_salon_purchases_parties on public.studioflow_salon_purchases for select to authenticated
  using ((select auth.uid()) in (owner_id, customer_id));

create table studioflow_commercial.salon_purchase_orders (
  purchase_id uuid primary key references public.studioflow_salon_purchases(id),
  environment text not null check (environment in ('test', 'live')),
  linked_account text not null check (linked_account ~ '^acc_[A-Za-z0-9]+$'),
  receipt text not null unique,
  order_id text unique check (order_id ~ '^order_[A-Za-z0-9]+$'),
  payment_id text unique check (payment_id ~ '^pay_[A-Za-z0-9]+$'),
  requested_at timestamptz not null default now()
);
alter table studioflow_commercial.salon_purchase_orders enable row level security;
revoke all on studioflow_commercial.salon_purchase_orders from public, anon, authenticated, service_role;

create table public.studioflow_salon_redemptions (
  booking_id uuid not null references public.studioflow_bookings(id),
  purchase_id uuid not null references public.studioflow_salon_purchases(id),
  amount_paise integer not null check (amount_paise >= 0),
  visits integer not null check (visits in (0, 1)),
  redeemed_at timestamptz not null default now(),
  reversed_at timestamptz,
  primary key (booking_id, purchase_id),
  check (amount_paise > 0 or visits = 1)
);
alter table public.studioflow_salon_redemptions enable row level security;
revoke all on public.studioflow_salon_redemptions from public, anon, authenticated;
grant select on public.studioflow_salon_redemptions to authenticated;
create policy studioflow_salon_redemptions_parties on public.studioflow_salon_redemptions for select to authenticated
  using (exists (select 1 from public.studioflow_salon_purchases s where s.id = purchase_id));

create function public.studioflow_salon_commerce_access()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.studioflow_is_salon_owner((select auth.uid()))
    and studioflow_commercial.salon_commerce_enabled((select auth.uid()));
$$;

create function public.studioflow_save_salon_product(
  p_id uuid, p_kind text, p_name text, p_price integer, p_visits integer,
  p_days integer, p_service text, p_active boolean
)
returns public.studioflow_salon_products language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  item public.studioflow_salon_products;
begin
  if not public.studioflow_is_salon_owner(actor)
     or not studioflow_commercial.salon_commerce_enabled(actor) then
    raise exception 'Your plan cannot sell salon products.' using errcode = '42501';
  end if;
  if p_active and not exists (
    select 1 from public.studioflow_websites w
    cross join lateral jsonb_array_elements(w.content->'services') service
    where w.owner_id = actor and w.published_at <= now() and service->>'id' = p_service
      and lower(coalesce(service->>'status', 'active')) not in ('inactive', 'archived', 'unavailable')
      and coalesce(service->>'isActive', 'true') <> 'false'
  ) then
    raise exception 'Publish the eligible service first.';
  end if;
  if p_id is null then
    insert into public.studioflow_salon_products(owner_id, kind, name, price_paise, visits, validity_days, service_id, active)
      values (actor, p_kind, btrim(p_name), p_price, p_visits, p_days, p_service, p_active)
      returning * into item;
  else
    update public.studioflow_salon_products
    set kind=p_kind, name=btrim(p_name), price_paise=p_price, visits=p_visits, validity_days=p_days,
        service_id=p_service, active=p_active
    where id=p_id and owner_id=actor returning * into item;
    if not found then raise exception 'Product unavailable.' using errcode = '42501'; end if;
  end if;
  return item;
end;
$$;

create function public.studioflow_salon_catalogue(p_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'selling', studioflow_commercial.salon_commerce_enabled(w.owner_id),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'name', p.name, 'price_paise', p.price_paise,
        'visits', p.visits, 'validity_days', p.validity_days, 'service_id', p.service_id) order by p.name, p.id)
      from public.studioflow_salon_products p
      where p.owner_id = w.owner_id and p.active and studioflow_commercial.salon_commerce_enabled(w.owner_id)
        and exists (select 1 from jsonb_array_elements(w.content->'services') service
          where service->>'id' = p.service_id and lower(coalesce(service->>'status', 'active')) not in ('inactive', 'archived', 'unavailable')
            and coalesce(service->>'isActive', 'true') <> 'false')
    ), '[]'::jsonb)
  ) from public.studioflow_websites w where w.slug = p_slug and w.published_at <= now();
$$;

create function public.studioflow_my_salon_purchases(p_slug text)
returns setof public.studioflow_salon_purchases language sql stable security definer set search_path = '' as $$
  select p.* from public.studioflow_salon_purchases p
  join public.studioflow_websites w on w.owner_id=p.owner_id
  where p.customer_id=auth.uid() and w.slug=p_slug
  order by p.created_at desc, p.id desc;
$$;

create function public.studioflow_my_salon_usage(p_slug text)
returns table(booking_id uuid, purchase_id uuid, name text, amount_paise integer, visits integer, redeemed_at timestamptz, reversed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.booking_id,r.purchase_id,p.name,r.amount_paise,r.visits,r.redeemed_at,r.reversed_at
  from public.studioflow_salon_redemptions r
  join public.studioflow_salon_purchases p on p.id=r.purchase_id
  join public.studioflow_websites w on w.owner_id=p.owner_id
  where p.customer_id=auth.uid() and w.slug=p_slug
  order by r.redeemed_at desc,r.booking_id,r.purchase_id limit 50;
$$;

create function public.studioflow_can_checkout_salon_online(p_slug text, p_mode text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.studioflow_websites w join studioflow_commercial.route_linked_accounts a on a.owner_id=w.owner_id
    where w.slug=p_slug and w.published_at<=now() and a.environment=p_mode
      and a.verification_status='verified' and a.kyc_verified and studioflow_commercial.salon_commerce_enabled(w.owner_id)
  );
$$;

create function public.studioflow_request_salon_purchase(
  p_id uuid, p_slug text, p_product uuid, p_amount integer, p_channel text
)
returns public.studioflow_salon_purchases language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  catalogue jsonb := public.studioflow_salon_catalogue(p_slug);
  product jsonb;
  sale public.studioflow_salon_purchases;
  owner uuid;
begin
  select owner_id into owner from public.studioflow_websites where slug=p_slug and published_at<=now();
  if actor is null or actor = owner or owner is null then
    raise exception 'Sign in as a customer of this salon.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('salon-purchase:' || actor::text, 0));
  select * into sale from public.studioflow_salon_purchases where id = p_id and customer_id = actor;
  if found then
    if sale.owner_id <> owner or sale.product_id is distinct from p_product or sale.channel <> p_channel
       or sale.amount_paise is distinct from p_amount then
      raise exception 'This purchase reference already belongs to different terms.';
    end if;
    return sale;
  end if;
  if catalogue->>'selling' <> 'true' then
    raise exception 'This salon is unavailable for new purchases.';
  end if;
  if (select count(*) from public.studioflow_salon_purchases
      where customer_id = actor and created_at >= now() - interval '1 day') >= 20 then
    raise exception 'Too many purchase requests. Retry later.';
  end if;
  if p_product is not null then
    select entry into product from jsonb_array_elements(catalogue->'products') entry where entry->>'id' = p_product::text;
    if product is null or p_amount is distinct from (product->>'price_paise')::integer then
      raise exception 'Product price or availability changed. Refresh the catalogue.';
    end if;
  end if;
  insert into public.studioflow_salon_purchases(id, customer_id, owner_id, product_id, kind, name, amount_paise,
      service_id, purchased_visits, validity_days, channel)
    values (p_id, actor, owner, p_product, coalesce(product->>'kind', 'credit'), coalesce(product->>'name', 'Salon credit'),
      p_amount, product->>'service_id', (product->>'visits')::integer, (product->>'validity_days')::integer, p_channel)
    returning * into sale;
  return sale;
end;
$$;

create function studioflow_commercial.activate_salon_purchase(p_id uuid, p_method text, p_environment text)
returns public.studioflow_salon_purchases language sql set search_path = '' as $$
  update public.studioflow_salon_purchases
    set status='paid', payment_method=p_method, paid_at=now(), environment=p_environment,
        expires_at=case when validity_days is not null then now() + make_interval(days => validity_days) end,
        remaining_paise=case when kind='credit' then amount_paise else 0 end,
        remaining_visits=coalesce(purchased_visits, 0)
  where id = p_id and status='pending' returning *;
$$;
revoke all on function studioflow_commercial.activate_salon_purchase(uuid,text,text) from public, anon, authenticated;

create function public.studioflow_record_salon_venue_payment(p_id uuid, p_method text)
returns public.studioflow_salon_purchases language plpgsql security definer set search_path = '' as $$
declare sale public.studioflow_salon_purchases;
begin
  select * into sale from public.studioflow_salon_purchases where id=p_id and owner_id=auth.uid() and channel='venue' for update;
  if not found then raise exception 'Venue purchase unavailable.' using errcode='42501'; end if;
  if p_method is null or p_method not in ('cash', 'upi', 'card') then raise exception 'Choose cash, UPI or card.'; end if;
  if sale.status='paid' and sale.payment_method=p_method then return sale; end if;
  if sale.status <> 'pending' then raise exception 'This purchase is already closed.'; end if;
  return studioflow_commercial.activate_salon_purchase(sale.id, p_method, null);
end;
$$;

create function public.studioflow_cancel_salon_venue_purchase(p_id uuid)
returns void language sql security definer set search_path = '' as $$
  update public.studioflow_salon_purchases set status='cancelled'
  where id=p_id and auth.uid() in (owner_id, customer_id) and channel='venue' and status='pending';
$$;

create function public.studioflow_salon_online_order(p_id uuid, p_customer uuid, p_mode text, p_create boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  sale public.studioflow_salon_purchases;
  payment studioflow_commercial.salon_purchase_orders;
  recipient text;
  claimed boolean := false;
begin
  select * into sale from public.studioflow_salon_purchases where id=p_id and customer_id=p_customer and channel='online' for update;
  if not found then return null; end if;
  select * into payment from studioflow_commercial.salon_purchase_orders where purchase_id=sale.id;
  if payment.purchase_id is null and p_create and sale.status='pending' then
    select razorpay_linked_account_id into recipient from studioflow_commercial.route_linked_accounts
    where owner_id=sale.owner_id and environment=p_mode and verification_status='verified' and kyc_verified;
    if recipient is null then raise exception 'Online settlement is unavailable for this salon.'; end if;
    insert into studioflow_commercial.salon_purchase_orders(purchase_id, environment, linked_account, receipt)
      values(sale.id, p_mode, recipient, 'sfc_' || replace(sale.id::text, '-', '')) returning * into payment;
    claimed := true;
  end if;
  if payment.environment is distinct from p_mode then return null; end if;
  return jsonb_build_object('id', sale.id, 'status', sale.status, 'amount', sale.amount_paise,
    'name', sale.name, 'receipt', payment.receipt, 'recipient', payment.linked_account, 'orderId', payment.order_id,
    'claimed', claimed);
end;
$$;

create function public.studioflow_bind_salon_online_order(p_id uuid, p_order text, p_receipt text, p_amount integer, p_mode text)
returns text language plpgsql security definer set search_path = '' as $$
declare bound text;
begin
  update studioflow_commercial.salon_purchase_orders o set order_id=coalesce(o.order_id, p_order)
    from public.studioflow_salon_purchases p
    where o.purchase_id=p_id and o.receipt=p_receipt and o.environment=p_mode
      and p.id=o.purchase_id and p.amount_paise=p_amount and p.status='pending'
      and (o.order_id is null or o.order_id=p_order)
    returning o.order_id into bound;
  if bound is null then raise exception 'Purchase order mismatch.'; end if;
  return bound;
end;
$$;

create function public.studioflow_is_salon_online_order(p_order text, p_mode text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from studioflow_commercial.salon_purchase_orders where order_id=p_order and environment=p_mode);
$$;

create function public.studioflow_capture_salon_online_payment(
  p_order text, p_payment text, p_amount integer, p_currency text, p_mode text
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  sale public.studioflow_salon_purchases;
  payment studioflow_commercial.salon_purchase_orders;
begin
  select p.* into sale from public.studioflow_salon_purchases p
    join studioflow_commercial.salon_purchase_orders o on o.purchase_id=p.id
    where o.order_id=p_order for update of p;
  if not found then return false; end if;
  select * into payment from studioflow_commercial.salon_purchase_orders where purchase_id=sale.id;
  if sale.amount_paise is distinct from p_amount or p_currency is distinct from 'INR'
     or payment.environment is distinct from p_mode or p_payment is null then
    raise exception 'Online payment does not match the purchase.';
  end if;
  if sale.status in ('paid','refund_review') and payment.payment_id=p_payment then return true; end if;
  if sale.status <> 'pending' then raise exception 'Purchase is already closed.'; end if;
  update studioflow_commercial.salon_purchase_orders set payment_id=p_payment where purchase_id=sale.id;
  perform studioflow_commercial.activate_salon_purchase(sale.id, 'razorpay', p_mode);
  return true;
end;
$$;

create function public.studioflow_mark_salon_purchase_refund(p_order text, p_payment text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  select p.id into target from public.studioflow_salon_purchases p
  join studioflow_commercial.salon_purchase_orders o on o.purchase_id=p.id
  where o.order_id=p_order and (o.payment_id=p_payment or o.payment_id is null) for update of p;
  if not found then return false; end if;
  update studioflow_commercial.salon_purchase_orders set payment_id=coalesce(payment_id,p_payment) where purchase_id=target;
  update public.studioflow_salon_purchases set status='refund_review' where id=target;
  return true;
end;
$$;

create function studioflow_commercial.apply_salon_booking_payment(p_booking uuid, p_price numeric, p_kind text)
returns jsonb language sql set search_path = '' as $$
  update public.studioflow_bookings set paid_amount=p_price, remaining_amount=0, payment_status='paid_full',
    payload=coalesce(payload,'{}'::jsonb) || jsonb_build_object('amountPaid',p_price,'paidAmount',p_price,
      'totalAmount',p_price,'remainingAmount',0,'paymentStatus','paid_full','paymentRecordStatus','paid_full',
      'posMethod',p_kind,'balanceMethod',p_kind,'balanceCollectedAt',now())
  where id=p_booking returning payload;
$$;
revoke all on function studioflow_commercial.apply_salon_booking_payment(uuid,numeric,text) from public, anon, authenticated;

-- Customer-initiated prepaid checkout consumes the visit and confirms the
-- slot in the same transaction. The normal booking RPC still validates the
-- hold, contact details, clashes and notification prerequisites.
create function public.studioflow_prepare_salon_prepaid_checkout(p_booking uuid, p_customer uuid, p_email text, p_whatsapp boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  booking public.studioflow_bookings;
  sale public.studioflow_salon_purchases;
  price numeric;
begin
  select * into booking from public.studioflow_bookings where id=p_booking and customer_id=p_customer for update;
  if not found then raise exception 'Booking unavailable.' using errcode='42501'; end if;
  if booking.status='confirmed' and exists (
    select 1 from public.studioflow_salon_redemptions where booking_id=p_booking and visits=1 and reversed_at is null
  ) then
    return public.studioflow_prepare_web_checkout(p_booking,p_customer,p_email,'venue',p_whatsapp);
  end if;
  if booking.status<>'pending' or booking.starts_at<=now()
    or coalesce(booking.paid_amount,0)>0 or booking.payload ? 'coupon'
    or (case when jsonb_typeof(booking.payload->'serviceIds')='array'
      then jsonb_array_length(booking.payload->'serviceIds')<>1 else false end) then
    raise exception 'Choose an unpaid single-service appointment for a prepaid visit.';
  end if;
  price := coalesce(nullif(booking.payload->>'servicePrice','')::numeric,booking.total_amount,0);
  if price<=0 then raise exception 'There is no balance for a prepaid visit.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('salon-wallet:' || booking.owner_id::text || ':' || booking.customer_id::text, 0));
  select * into sale from public.studioflow_salon_purchases
    where owner_id=booking.owner_id and customer_id=p_customer and status='paid' and environment is distinct from 'test'
      and kind in ('package','membership') and remaining_visits>0
      and expires_at>booking.starts_at and service_id=booking.payload->>'serviceId'
    order by expires_at,id limit 1 for update;
  if not found then raise exception 'No prepaid visit covers this appointment.'; end if;
  update public.studioflow_salon_purchases set remaining_visits=remaining_visits-1 where id=sale.id;
  insert into public.studioflow_salon_redemptions(booking_id,purchase_id,amount_paise,visits)
    values(p_booking,sale.id,round(price*100)::integer,1);
  perform studioflow_commercial.apply_salon_booking_payment(p_booking,price,sale.kind);
  return public.studioflow_prepare_web_checkout(p_booking,p_customer,p_email,'venue',p_whatsapp);
end;
$$;

-- Apply prepaid credit to actual bookings only. Purchases, booking balance and
-- redemption allocations commit atomically. A venue sale and a captured live
-- online sale are eligible; test payments stay visible as test activity only.
create function public.studioflow_redeem_salon_purchase(p_booking uuid, p_purchase uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  booking public.studioflow_bookings;
  sale public.studioflow_salon_purchases;
  price numeric;
  paid numeric;
  due integer;
  remaining integer;
  taken integer;
  payment_kind text;
begin
  select * into booking from public.studioflow_bookings where id=p_booking and owner_id=auth.uid() for update;
  if not found or booking.customer_id is null then raise exception 'Booking unavailable.' using errcode='42501'; end if;
  if exists (select 1 from public.studioflow_salon_redemptions where booking_id=p_booking and reversed_at is null) then
    return booking.payload;
  end if;
  if booking.status <> 'confirmed' or booking.starts_at > now()
    or exists (select 1 from public.studioflow_payment_orders where booking_id=p_booking
      and status in ('refund_required','refunding','refund_failed','refunded')) then
    raise exception 'Use prepaid benefits for an active confirmed appointment that has started.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('salon-wallet:' || booking.owner_id::text || ':' || booking.customer_id::text, 0));
  price := coalesce(nullif(booking.payload->>'servicePrice','')::numeric, booking.total_amount, 0);
  paid := coalesce(nullif(booking.payload->>'amountPaid','')::numeric, booking.paid_amount, 0);
  due := round((price-paid)*100);
  if due <= 0 then raise exception 'There is no booking balance to redeem.'; end if;

  if p_purchase is not null then
    select * into sale from public.studioflow_salon_purchases
      where id=p_purchase and owner_id=booking.owner_id and customer_id=booking.customer_id
      and status='paid' and environment is distinct from 'test' and expires_at > now()
      and remaining_visits > 0 and kind in ('package','membership') for update;
    if not found or paid <> 0 or sale.service_id is distinct from booking.payload->>'serviceId'
       or (case when jsonb_typeof(booking.payload->'serviceIds') = 'array'
           then jsonb_array_length(booking.payload->'serviceIds') <> 1 else false end) then
      raise exception 'Use an unexpired visit on a matching, unpaid single-service Pay at Venue booking.';
    end if;
    update public.studioflow_salon_purchases set remaining_visits=remaining_visits-1 where id=sale.id;
    insert into public.studioflow_salon_redemptions(booking_id,purchase_id,amount_paise,visits)
      values(p_booking,sale.id,due,1);
    payment_kind := sale.kind;
  else
    remaining := due;
    for sale in select * from public.studioflow_salon_purchases
      where owner_id=booking.owner_id and customer_id=booking.customer_id and kind='credit'
      and status='paid' and remaining_paise>0 and environment is distinct from 'test'
      order by paid_at, id for update
    loop
      taken := least(remaining, sale.remaining_paise);
      update public.studioflow_salon_purchases set remaining_paise=remaining_paise-taken where id=sale.id;
      insert into public.studioflow_salon_redemptions(booking_id,purchase_id,amount_paise,visits)
        values(p_booking,sale.id,taken,0);
      remaining := remaining-taken;
      exit when remaining=0;
    end loop;
    if remaining<>0 then raise exception 'Salon credit does not cover the remaining balance.'; end if;
    payment_kind := 'salon_credit';
  end if;

  return studioflow_commercial.apply_salon_booking_payment(p_booking,price,payment_kind);
end;
$$;

create function studioflow_commercial.reverse_salon_redemption()
returns trigger language plpgsql security definer set search_path = '' as $$
declare reversed_paise bigint;
begin
  if not exists (select 1 from public.studioflow_salon_redemptions where booking_id=new.id and reversed_at is null) then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('salon-wallet:' || new.owner_id::text || ':' || new.customer_id::text, 0));
  with reversed as (
    update public.studioflow_salon_redemptions set reversed_at=now()
      where booking_id=new.id and reversed_at is null returning *
  ), restored as (
    update public.studioflow_salon_purchases p
      set remaining_paise=p.remaining_paise+case when r.visits=0 then r.amount_paise else 0 end,
          remaining_visits=p.remaining_visits+r.visits
      from reversed r where r.purchase_id=p.id returning r.amount_paise
  )
  select coalesce(sum(amount_paise), 0) into reversed_paise from restored;
  new.paid_amount := greatest(0, coalesce(new.paid_amount, 0) - reversed_paise::numeric / 100);
  new.remaining_amount := 0;
  new.payment_status := 'cancelled';
  new.payload := new.payload || jsonb_build_object('amountPaid',new.paid_amount,'paidAmount',new.paid_amount,
    'remainingAmount',0,'paymentStatus','cancelled','paymentRecordStatus','cancelled','salonBenefitReversed',true);
  return new;
end;
$$;
revoke all on function studioflow_commercial.reverse_salon_redemption() from public, anon, authenticated;
create trigger studioflow_reverse_salon_redemption before update of status on public.studioflow_bookings
  for each row when (new.status='cancelled' and old.status is distinct from new.status)
  execute function studioflow_commercial.reverse_salon_redemption();

revoke all on function public.studioflow_salon_catalogue(text) from public;
grant execute on function public.studioflow_salon_catalogue(text) to anon, authenticated;
revoke all on function public.studioflow_my_salon_usage(text), public.studioflow_my_salon_purchases(text), public.studioflow_salon_commerce_access(),
  public.studioflow_save_salon_product(uuid,text,text,integer,integer,integer,text,boolean),
  public.studioflow_request_salon_purchase(uuid,text,uuid,integer,text),
  public.studioflow_record_salon_venue_payment(uuid,text), public.studioflow_cancel_salon_venue_purchase(uuid),
  public.studioflow_redeem_salon_purchase(uuid,uuid) from public, anon;
grant execute on function public.studioflow_my_salon_usage(text), public.studioflow_my_salon_purchases(text), public.studioflow_salon_commerce_access(),
  public.studioflow_save_salon_product(uuid,text,text,integer,integer,integer,text,boolean),
  public.studioflow_request_salon_purchase(uuid,text,uuid,integer,text),
  public.studioflow_record_salon_venue_payment(uuid,text), public.studioflow_cancel_salon_venue_purchase(uuid),
  public.studioflow_redeem_salon_purchase(uuid,uuid) to authenticated;

revoke all on function public.studioflow_can_checkout_salon_online(text,text), public.studioflow_prepare_salon_prepaid_checkout(uuid,uuid,text,boolean),
  public.studioflow_salon_online_order(uuid,uuid,text,boolean),
  public.studioflow_bind_salon_online_order(uuid,text,text,integer,text), public.studioflow_is_salon_online_order(text,text),
  public.studioflow_capture_salon_online_payment(text,text,integer,text,text),
  public.studioflow_mark_salon_purchase_refund(text,text) from public, anon, authenticated;
grant execute on function public.studioflow_can_checkout_salon_online(text,text), public.studioflow_prepare_salon_prepaid_checkout(uuid,uuid,text,boolean),
  public.studioflow_salon_online_order(uuid,uuid,text,boolean),
  public.studioflow_bind_salon_online_order(uuid,text,text,integer,text), public.studioflow_is_salon_online_order(text,text),
  public.studioflow_capture_salon_online_payment(text,text,integer,text,text),
  public.studioflow_mark_salon_purchase_refund(text,text) to service_role;

commit;
