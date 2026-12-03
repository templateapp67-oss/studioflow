-- Restore the mandatory 25% advance deposit checkout contract for web bookings,
-- persist structured payment breakdown columns on public.studioflow_bookings,
-- support 100%-coupon zero-amount confirmation without Razorpay, and expose
-- owner/staff in-salon remaining-balance settlement RPCs.

alter table public.studioflow_bookings
  add column if not exists total_amount numeric(10, 2) not null default 0 check (total_amount >= 0),
  add column if not exists advance_paid numeric(10, 2) not null default 0 check (advance_paid >= 0),
  add column if not exists paid_amount numeric(10, 2) not null default 0 check (paid_amount >= 0),
  add column if not exists remaining_amount numeric(10, 2) not null default 0 check (remaining_amount >= 0),
  add column if not exists payment_status text not null default 'pending'
    check (payment_status in ('pending', 'partial_paid', 'paid_full', 'pay_at_salon', 'cancelled'));

create or replace function studioflow_private.booking_advance_paise(p_total numeric)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select case
    when p_total is null or p_total <= 0 then 0::bigint
    else ceil(round(p_total * 100) / 4.0)::bigint
  end;
$$;

create or replace function studioflow_private.sync_booking_payment_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total numeric(10, 2);
  v_paid numeric(10, 2);
  v_advance numeric(10, 2);
  v_remaining numeric(10, 2);
  v_payment_status text;
  v_payload_payment_status text;
begin
  v_total := case
    when coalesce(new.payload->>'servicePrice', '') ~ '^[0-9]+(\.[0-9]+)?$'
      then greatest(0::numeric, round((new.payload->>'servicePrice')::numeric, 2))
    else greatest(0::numeric, coalesce(new.total_amount, 0))
  end;

  v_paid := case
    when coalesce(new.payload->>'amountPaid', '') ~ '^[0-9]+(\.[0-9]+)?$'
      then greatest(0::numeric, round((new.payload->>'amountPaid')::numeric, 2))
    when coalesce(new.payload->>'paidAmount', '') ~ '^[0-9]+(\.[0-9]+)?$'
      then greatest(0::numeric, round((new.payload->>'paidAmount')::numeric, 2))
    else greatest(0::numeric, coalesce(new.paid_amount, 0))
  end;

  v_payload_payment_status := coalesce(new.payload->>'paymentStatus', '');

  if v_payload_payment_status = 'paid_full' and v_paid = 0 and v_total > 0 then
    v_paid := v_total;
  end if;

  if coalesce(new.payload->>'advancePaid', '') ~ '^[0-9]+(\.[0-9]+)?$'
     and (new.payload->>'advancePaid')::numeric > 0 then
    v_advance := greatest(0::numeric, round((new.payload->>'advancePaid')::numeric, 2));
  elsif tg_op = 'UPDATE' and coalesce(old.advance_paid, 0) > 0 then
    v_advance := old.advance_paid;
  elsif v_payload_payment_status = 'paid_deposit' or (v_paid > 0 and v_paid < v_total) then
    v_advance := v_paid;
  else
    v_advance := 0;
  end if;

  v_remaining := greatest(0::numeric, round(v_total - v_paid, 2));

  if new.status = 'cancelled' then
    v_payment_status := 'cancelled';
  elsif coalesce(new.payload->>'demo', 'false') = 'true'
        or (v_total = 0 and new.status in ('confirmed', 'completed')) then
    v_payment_status := 'paid_full';
  elsif v_total > 0 and v_paid >= v_total then
    v_payment_status := 'paid_full';
  elsif v_paid > 0 and v_paid < v_total then
    v_payment_status := 'partial_paid';
  elsif new.web_checkout_method = 'venue' or v_payload_payment_status = 'pay_at_salon' then
    v_payment_status := 'pay_at_salon';
  else
    v_payment_status := 'pending';
  end if;

  new.total_amount := v_total;
  new.advance_paid := v_advance;
  new.paid_amount := v_paid;
  new.remaining_amount := v_remaining;
  new.payment_status := v_payment_status;

  if pg_catalog.jsonb_typeof(new.payload) = 'object' then
    new.payload := new.payload || pg_catalog.jsonb_build_object(
      'totalAmount', v_total,
      'advancePaid', v_advance,
      'paidAmount', v_paid,
      'remainingAmount', v_remaining,
      'paymentRecordStatus', v_payment_status
    );
  end if;

  return new;
end $$;

drop trigger if exists zz_studioflow_sync_booking_payment_columns on public.studioflow_bookings;
create trigger zz_studioflow_sync_booking_payment_columns
  before insert or update on public.studioflow_bookings
  for each row execute function studioflow_private.sync_booking_payment_columns();

update public.studioflow_bookings
   set total_amount = total_amount;

create or replace function public.studioflow_prepare_web_checkout(
  p_booking uuid,
  p_customer uuid,
  p_email text,
  p_method text,
  p_whatsapp boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.studioflow_bookings;
  phone text;
  v_total numeric(10, 2);
  v_zero_coupon boolean;
  v_confirm_now boolean;
begin
  select * into b from public.studioflow_bookings where id = p_booking and customer_id = p_customer for update;
  if b.id is null then raise exception 'Booking not found'; end if;
  if b.web_checkout_method is not null then
    if b.web_checkout_method is distinct from p_method then raise exception 'Payment method is locked for this booking'; end if;
    if b.payload->>'clientEmail' is distinct from lower(trim(p_email)) then raise exception 'Receipt email is locked for this booking'; end if;
    if b.status = 'confirmed' then return b.payload; end if;
  end if;
  if b.status <> 'pending' or b.hold_expires_at is null or b.hold_expires_at <= now() then
    raise exception 'Slot reservation expired';
  end if;
  if b.web_checkout_method is not null then return b.payload; end if;
  if p_method is null or p_method not in ('online', 'venue') or p_email is null or length(p_email) > 254
     or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Enter a valid receipt email and payment method';
  end if;
  phone := regexp_replace(coalesce(b.payload->>'clientPhone', ''), '[^0-9]', '', 'g');
  if phone !~ '^(91)?[6-9][0-9]{9}$' or length(trim(coalesce(b.payload->>'clientName', ''))) < 2 then
    raise exception 'Enter a valid customer name and Indian WhatsApp number';
  end if;
  if exists (select 1 from public.studioflow_payment_orders where booking_id = b.id) then
    raise exception 'Payment has already started for this booking';
  end if;

  v_total := case
    when coalesce(b.payload->>'servicePrice', '') ~ '^[0-9]+(\.[0-9]+)?$'
      then greatest(0::numeric, round((b.payload->>'servicePrice')::numeric, 2))
    else 0::numeric
  end;
  v_zero_coupon := v_total = 0 and (
    (coalesce(b.payload->>'discountAmount', '') ~ '^[0-9]+(\.[0-9]+)?$' and (b.payload->>'discountAmount')::numeric > 0)
    or (pg_catalog.jsonb_typeof(b.payload) = 'object' and b.payload ? 'coupon')
  );
  v_confirm_now := (p_method = 'venue') or v_zero_coupon;

  if v_confirm_now then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(b.owner_id::text || b.stylist_id, 0));
    if exists (
      select 1 from public.studioflow_bookings o
       where o.id <> b.id and o.owner_id = b.owner_id and o.stylist_id = b.stylist_id
         and o.status in ('pending', 'confirmed')
         and (o.status = 'confirmed' or o.hold_expires_at is null or o.hold_expires_at > now())
         and o.starts_at < b.ends_at and o.ends_at > b.starts_at
    ) then
      raise exception 'The selected slot is no longer available';
    end if;
  end if;

  update public.studioflow_bookings set
    web_checkout_method = p_method,
    web_receipt_whatsapp = coalesce(p_whatsapp, false),
    status = case when v_confirm_now then 'confirmed' else b.status end,
    hold_expires_at = case when v_confirm_now then null else b.hold_expires_at end,
    payload = b.payload || jsonb_build_object(
      'clientEmail', lower(trim(p_email)),
      'clientPhone', '+91' || right(phone, 10),
      'status', case when v_confirm_now then 'confirmed' else b.status end
    )
  where id = b.id returning payload into b.payload;

  return b.payload;
end $$;

create or replace function public.studioflow_register_web_advance_payment(
  p_booking uuid,
  p_order text,
  p_amount bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.studioflow_bookings;
  o public.studioflow_payment_orders;
  v_expected_paise bigint;
begin
  select * into b from public.studioflow_bookings where id = p_booking for update;
  if b.id is null or b.web_checkout_method is distinct from 'online' or b.status <> 'pending'
     or b.hold_expires_at is null or b.hold_expires_at <= now() then
    raise exception 'Slot reservation expired or checkout is unavailable';
  end if;

  v_expected_paise := studioflow_private.booking_advance_paise(
    case
      when coalesce(b.payload->>'servicePrice', '') ~ '^[0-9]+(\.[0-9]+)?$'
        then (b.payload->>'servicePrice')::numeric
      else 0::numeric
    end
  );

  if p_order is null or p_order !~ '^order_[a-zA-Z0-9]+$'
     or v_expected_paise < 100 or p_amount <> v_expected_paise then
    raise exception 'Invalid order or 25%% advance deposit amount';
  end if;

  insert into public.studioflow_payment_orders (booking_id, order_id, amount_paise)
    values (b.id, p_order, p_amount)
    on conflict (booking_id) do nothing;

  select * into o from public.studioflow_payment_orders where booking_id = b.id;
  if o.amount_paise <> v_expected_paise then
    raise exception 'Existing payment order does not match the 25%% advance deposit amount';
  end if;

  return to_jsonb(o);
end $$;

create or replace function public.studioflow_register_full_web_payment(
  p_booking uuid,
  p_order text,
  p_amount bigint
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public.studioflow_register_web_advance_payment(p_booking, p_order, p_amount);
$$;

create or replace function studioflow_private.guard_web_checkout_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.studioflow_bookings;
  v_expected_paise bigint;
begin
  select * into b from public.studioflow_bookings where id = new.booking_id for update;
  v_expected_paise := studioflow_private.booking_advance_paise(
    case
      when coalesce(b.payload->>'servicePrice', '') ~ '^[0-9]+(\.[0-9]+)?$'
        then (b.payload->>'servicePrice')::numeric
      else 0::numeric
    end
  );
  if b.web_checkout_method = 'venue' or (
    b.web_checkout_method = 'online' and (
      new.order_id !~ '^order_[a-zA-Z0-9]+$'
      or v_expected_paise < 100
      or new.amount_paise <> v_expected_paise
    )
  ) then
    raise exception 'Order does not match the 25%% booking advance checkout';
  end if;
  return new;
end $$;

create or replace function studioflow_private.complete_web_checkout()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.studioflow_payment_orders;
  v_total numeric(10, 2);
  v_expected_paise bigint;
  v_paid numeric(10, 2);
  v_remaining numeric(10, 2);
  v_zero_coupon boolean;
begin
  v_total := case
    when coalesce(new.payload->>'servicePrice', '') ~ '^[0-9]+(\.[0-9]+)?$'
      then greatest(0::numeric, round((new.payload->>'servicePrice')::numeric, 2))
    else 0::numeric
  end;
  v_expected_paise := studioflow_private.booking_advance_paise(v_total);
  v_zero_coupon := v_total = 0 and (
    (coalesce(new.payload->>'discountAmount', '') ~ '^[0-9]+(\.[0-9]+)?$' and (new.payload->>'discountAmount')::numeric > 0)
    or (pg_catalog.jsonb_typeof(new.payload) = 'object' and new.payload ? 'coupon')
  );

  if v_zero_coupon then
    new.payload := new.payload || jsonb_build_object(
      'paymentStatus', 'paid_full',
      'amountPaid', 0,
      'advancePaid', 0,
      'paidAmount', 0,
      'totalAmount', 0,
      'remainingAmount', 0
    );
  elsif new.web_checkout_method = 'online' then
    select * into o from public.studioflow_payment_orders where booking_id = new.id and status = 'captured';
    if o.payment_id is null or v_expected_paise < 100 or o.amount_paise <> v_expected_paise then
      raise exception 'A verified 25%% advance payment is required';
    end if;
    v_paid := round(o.amount_paise / 100.0, 2);
    v_remaining := greatest(0::numeric, round(v_total - v_paid, 2));
    new.payload := new.payload || jsonb_build_object(
      'paymentStatus', 'paid_deposit',
      'amountPaid', v_paid,
      'advancePaid', v_paid,
      'paidAmount', v_paid,
      'totalAmount', v_total,
      'remainingAmount', v_remaining,
      'paymentId', o.payment_id,
      'orderId', o.order_id,
      'razorpay_payment_id', o.payment_id,
      'razorpay_order_id', o.order_id
    );
  else
    v_paid := 0;
    v_remaining := v_total;
    new.payload := new.payload || jsonb_build_object(
      'paymentStatus', 'pay_at_salon',
      'amountPaid', 0,
      'advancePaid', 0,
      'paidAmount', 0,
      'totalAmount', v_total,
      'remainingAmount', v_remaining
    );
  end if;

  insert into public.studioflow_booking_receipts (booking_id, channel, details)
    select new.id, channel, jsonb_build_object(
      'method', new.web_checkout_method,
      'email', new.payload->>'clientEmail',
      'phone', new.payload->>'clientPhone',
      'service', new.payload->>'serviceName',
      'date', new.payload->>'date',
      'time', new.payload->>'time',
      'paid', new.payload->'amountPaid',
      'advancePaid', new.payload->'advancePaid',
      'total', new.payload->'servicePrice',
      'remainingBalance', new.payload->'remainingAmount',
      'paymentStatus', new.payload->>'paymentStatus',
      'transaction', new.payload->>'paymentId'
    )
    from unnest(array['customer_email', 'admin_email', 'whatsapp']) as channels(channel)
    where channel <> 'whatsapp' or new.web_receipt_whatsapp
    on conflict do nothing;

  return new;
end $$;

create or replace function studioflow_private.can_settle_salon_balance(
  p_owner uuid,
  p_stylist_id text,
  p_branch text
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_allowed boolean := false;
begin
  if v_actor is null or p_owner is null then return false; end if;
  if v_actor = p_owner then return true; end if;
  if pg_catalog.to_regprocedure('public.studioflow_active_staff_owner()') is null
     or pg_catalog.to_regclass('public.studioflow_staff_members') is null then
    return false;
  end if;
  execute $sql$
    select coalesce(public.studioflow_active_staff_owner() = $1 and exists (
      select 1
      from public.studioflow_staff_members m
      where m.user_id = $2
        and m.owner_id = $1
        and m.is_active is true
        and public.studioflow_is_assigned_branch($1, nullif($4, ''))
        and (
          public.studioflow_current_staff_can($1, 'process_pos_payments')
          or (
            public.studioflow_current_staff_can($1, 'complete_own_bookings')
            and $3 = public.studioflow_current_staff_id($1)
          )
        )
    ), false)
  $sql$ into v_allowed using p_owner, v_actor, coalesce(p_stylist_id, ''), coalesce(p_branch, '');
  return coalesce(v_allowed, false);
end $$;

create or replace function studioflow_private.collect_balance(
  p_id uuid,
  p_method text default 'cash',
  p_amount numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  b public.studioflow_bookings;
  v_price numeric(10, 2);
  v_paid numeric(10, 2);
  v_due numeric(10, 2);
  v_collected numeric(10, 2);
  v_method text;
  v_branch text;
begin
  if v_actor is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  v_method := lower(btrim(coalesce(nullif(p_method, ''), 'cash')));
  if v_method not in ('cash', 'upi', 'card') then
    raise exception 'Choose cash, UPI or card';
  end if;

  select * into b from public.studioflow_bookings where id = p_id for update;
  if b.id is null then
    raise exception 'Booking unavailable' using errcode = '42501';
  end if;

  v_branch := coalesce(b.branch_id::text, nullif(b.payload->>'branchId', ''));
  if not studioflow_private.can_settle_salon_balance(b.owner_id, b.stylist_id, v_branch) then
    raise exception 'Booking unavailable' using errcode = '42501';
  end if;

  if b.status = 'cancelled' then
    raise exception 'This booking is cancelled';
  end if;
  if b.status = 'pending' then
    raise exception 'Confirm the online advance before collecting the salon balance';
  end if;

  v_price := case
    when coalesce(b.payload->>'servicePrice', '') ~ '^[0-9]+(\.[0-9]+)?$'
      then greatest(0::numeric, round((b.payload->>'servicePrice')::numeric, 2))
    else greatest(0::numeric, coalesce(b.total_amount, 0))
  end;
  v_paid := case
    when coalesce(b.payload->>'amountPaid', '') ~ '^[0-9]+(\.[0-9]+)?$'
      then greatest(0::numeric, round((b.payload->>'amountPaid')::numeric, 2))
    else greatest(0::numeric, coalesce(b.paid_amount, 0))
  end;
  v_due := greatest(0::numeric, round(v_price - v_paid, 2));

  if v_due <= 0 then
    update public.studioflow_bookings
       set paid_amount = v_price,
           remaining_amount = 0,
           payment_status = 'paid_full',
           payload = coalesce(b.payload, '{}'::jsonb) || jsonb_build_object(
             'amountPaid', v_price,
             'paidAmount', v_price,
             'totalAmount', v_price,
             'remainingAmount', 0,
             'paymentStatus', 'paid_full',
             'paymentRecordStatus', 'paid_full'
           )
     where id = b.id
     returning payload into b.payload;
    return b.payload;
  end if;

  v_collected := round(coalesce(p_amount, v_due), 2);
  if v_collected <> v_due then
    raise exception 'Collect the remaining salon balance';
  end if;

  update public.studioflow_bookings
     set paid_amount = v_price,
         remaining_amount = 0,
         payment_status = 'paid_full',
         payload = coalesce(b.payload, '{}'::jsonb) || jsonb_build_object(
           'amountPaid', v_price,
           'paidAmount', v_price,
           'totalAmount', v_price,
           'remainingAmount', 0,
           'paymentStatus', 'paid_full',
           'paymentRecordStatus', 'paid_full',
           'posMethod', v_method,
           'balanceMethod', v_method,
           'balanceCollectedAt', now()
         )
   where id = b.id
   returning payload into b.payload;
  return b.payload;
end $$;

create or replace function studioflow_private.complete_visit(
  p_id uuid,
  p_method text default 'cash',
  p_amount numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  b public.studioflow_bookings;
  v_payload jsonb;
  v_price numeric(10, 2);
  v_paid numeric(10, 2);
  v_due numeric(10, 2);
  v_branch text;
begin
  if v_actor is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  select * into b from public.studioflow_bookings where id = p_id for update;
  if b.id is null then
    raise exception 'Booking unavailable' using errcode = '42501';
  end if;
  v_branch := coalesce(b.branch_id::text, nullif(b.payload->>'branchId', ''));
  if not studioflow_private.can_settle_salon_balance(b.owner_id, b.stylist_id, v_branch) then
    raise exception 'Booking unavailable' using errcode = '42501';
  end if;
  if b.status in ('completed', 'cancelled') then
    raise exception 'This booking is already closed';
  end if;
  if b.status <> 'confirmed' then
    raise exception 'Only confirmed appointments can be completed';
  end if;
  if b.starts_at > now() then
    raise exception 'Visit has not started yet';
  end if;

  v_price := case
    when coalesce(b.payload->>'servicePrice', '') ~ '^[0-9]+(\.[0-9]+)?$'
      then greatest(0::numeric, round((b.payload->>'servicePrice')::numeric, 2))
    else greatest(0::numeric, coalesce(b.total_amount, 0))
  end;
  v_paid := case
    when coalesce(b.payload->>'amountPaid', '') ~ '^[0-9]+(\.[0-9]+)?$'
      then greatest(0::numeric, round((b.payload->>'amountPaid')::numeric, 2))
    else greatest(0::numeric, coalesce(b.paid_amount, 0))
  end;
  v_due := greatest(0::numeric, round(v_price - v_paid, 2));

  if v_due > 0 then
    v_payload := studioflow_private.collect_balance(p_id, coalesce(nullif(p_method, ''), 'cash'), coalesce(p_amount, v_due));
  else
    v_payload := b.payload;
  end if;

  v_payload := coalesce(v_payload, b.payload, '{}'::jsonb) || jsonb_build_object('status', 'completed');
  update public.studioflow_bookings
     set status = 'completed',
         payload = v_payload
   where id = p_id
   returning payload into v_payload;
  return v_payload;
end $$;

create or replace function public.studioflow_collect_balance(
  p_id uuid,
  p_method text default 'cash',
  p_amount numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return studioflow_private.collect_balance(p_id, p_method, p_amount);
end $$;

create or replace function public.studioflow_complete_visit(
  p_id uuid,
  p_method text default 'cash',
  p_amount numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return studioflow_private.complete_visit(p_id, p_method, p_amount);
end $$;

do $coupon_zero$
begin
  if pg_catalog.to_regprocedure('studioflow_private.coupon_quote(text,jsonb,text,uuid)') is not null
     and pg_catalog.to_regclass('public.studioflow_customer_reward_claims') is not null then
    execute $fn$
      create or replace function studioflow_private.coupon_quote(
        p_slug text,
        p_services jsonb,
        p_code text,
        p_booking uuid default null
      )
      returns jsonb
      language plpgsql
      security definer
      set search_path = ''
      as $body$
      declare
        w public.studioflow_websites;
        c public.studioflow_customer_reward_claims;
        subtotal numeric;
        eligible numeric;
        discount numeric;
        amount numeric;
        count_services int;
        category text;
        reward_type text;
        held public.studioflow_bookings;
        terms jsonb;
        final_total numeric;
      begin
        if auth.uid() is null then raise exception 'Sign in to apply your reward coupon' using errcode = '42501'; end if;
        if p_code is null or length(btrim(p_code)) not between 4 and 100 or upper(p_code) like '%-XXXX' then
          raise exception 'Enter your actual issued reward code. XXXX is an example only.';
        end if;
        if jsonb_typeof(p_services) is distinct from 'array'
           or jsonb_array_length(p_services) not between 1 and 10
           or (select count(distinct value) from jsonb_array_elements_text(p_services)) <> jsonb_array_length(p_services) then
          raise exception 'Choose valid, distinct services';
        end if;
        select * into w from public.studioflow_websites where slug = p_slug;
        select * into c from public.studioflow_customer_reward_claims
         where customer_id = auth.uid() and owner_id = w.owner_id and upper(coupon_code) = upper(btrim(p_code));
        if c.id is null then raise exception 'Coupon not found for your account at this salon'; end if;
        if c.status <> 'active' then raise exception 'Coupon has already been used'; end if;
        select b.* into held from studioflow_private.coupon_holds h
          join public.studioflow_bookings b on b.id = h.booking_id
         where h.claim_id = c.id;
        if held.id is not null and held.id is distinct from p_booking
           and (held.status in ('confirmed', 'completed') or (held.status = 'pending' and held.hold_expires_at > now())) then
          raise exception 'Coupon is reserved on another booking. Finish or cancel that reservation first.';
        end if;
        terms := c.reward_terms;
        category := lower(coalesce(nullif(terms->>'applicableCategory', ''), 'all services'));
        reward_type := terms->>'rewardType';
        if terms ? 'expiresAt' and nullif(terms->>'expiresAt', '') is not null and (terms->>'expiresAt')::timestamptz <= now() then
          raise exception 'Coupon has expired';
        end if;
        select count(*),
               sum((s->>'price')::numeric),
               coalesce(sum((s->>'price')::numeric) filter (where category in ('all', 'all services') or lower(s->>'category') = category), 0)
          into count_services, subtotal, eligible
          from jsonb_array_elements(w.content->'services') s
         where p_services ? (s->>'id');
        if count_services <> jsonb_array_length(p_services) then raise exception 'A selected service is unavailable'; end if;
        if subtotal < coalesce((terms->>'minimumSpend')::numeric, 0) then raise exception 'Minimum booking amount for this coupon is not met'; end if;
        if eligible <= 0 then raise exception 'Coupon is not applicable to the selected service category'; end if;
        amount := (terms->>'discountValue')::numeric;
        if amount is null or amount <= 0 then raise exception 'Invalid reward discount'; end if;
        if reward_type = 'percentage_discount' and amount <= 100 then
          discount := round(eligible * amount / 100, 2);
        elsif reward_type = 'flat_discount' then
          discount := least(eligible, round(amount, 2));
        else
          raise exception 'This reward must be redeemed at the salon; it is not an online discount coupon';
        end if;
        final_total := greatest(0::numeric, round(subtotal - discount, 2));
        if discount <= 0 or (final_total > 0 and final_total < 4) then
          raise exception 'Discounted total is too low for online advance payment. Contact the salon.';
        end if;
        return jsonb_build_object(
          'claimId', c.id,
          'code', c.coupon_code,
          'title', c.reward_title,
          'originalPrice', subtotal,
          'discountAmount', discount,
          'finalPrice', final_total,
          'advanceAmount', case when final_total <= 0 then 0 else ceil(round(final_total * 100) / 4.0) / 100.0 end
        );
      end
      $body$;
    $fn$;
  end if;

  if pg_catalog.to_regprocedure('public.studioflow_mens_coupon_quote(text,jsonb,text)') is not null then
    execute $fn$
      create or replace function public.studioflow_mens_coupon_quote(
        p_slug text,
        p_services jsonb,
        p_code text
      )
      returns jsonb
      language plpgsql
      security definer
      set search_path = ''
      as $body$
      declare
        w public.studioflow_websites;
        o jsonb;
        total numeric;
        eligible numeric;
        discount numeric;
        final_total numeric;
        day text := to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD');
      begin
        if auth.uid() is null then raise exception 'Sign in to apply a coupon' using errcode = '42501'; end if;
        select * into w from public.studioflow_websites where slug = p_slug;
        if w.content->'profile'->>'businessType' is distinct from 'mens_hair_studio' then raise exception 'Men''s studio unavailable'; end if;
        if jsonb_typeof(p_services) is distinct from 'array' or jsonb_array_length(p_services) not between 1 and 10 then
          raise exception 'Choose 1 to 10 men''s services';
        end if;
        if (select count(distinct id) from jsonb_array_elements_text(p_services) id) <> jsonb_array_length(p_services)
           or exists (select 1 from jsonb_array_elements_text(p_services) id where not exists (select 1 from jsonb_array_elements(w.content->'services') s where s->>'id' = id and studioflow_private.mens_service(s))) then
          raise exception 'Service unavailable';
        end if;
        select sum((s->>'price')::numeric) into total from jsonb_array_elements(w.content->'services') s where p_services ? (s->>'id');
        select x into o from jsonb_array_elements(coalesce(w.content->'profile'->'mensStudio'->'offers', '[]')) x
         where upper(btrim(x->>'code')) = upper(btrim(p_code));
        if o is null then return studioflow_private.coupon_quote(p_slug, p_services, p_code); end if;
        if not coalesce((o->>'active')::boolean, false) or not coalesce((o->>'approved')::boolean, false) then
          raise exception 'Offer is inactive or awaiting admin approval';
        end if;
        if (nullif(o->>'from', '') is not null and o->>'from' > day) or (nullif(o->>'to', '') is not null and o->>'to' < day) then
          raise exception 'Offer is outside its validity dates';
        end if;
        select coalesce(sum((s->>'price')::numeric), 0) into eligible
          from jsonb_array_elements(w.content->'services') s
         where p_services ? (s->>'id') and coalesce(o->'serviceIds', '[]') ? (s->>'id');
        if eligible <= 0 then raise exception 'Coupon is not eligible for this service'; end if;
        if exists (
          select 1 from public.studioflow_bookings b
           where b.owner_id = w.owner_id and b.customer_id = auth.uid()
             and upper(b.payload->>'couponCode') = upper(btrim(p_code))
             and (b.status in ('confirmed', 'completed') or (b.status = 'pending' and (b.hold_expires_at is null or b.hold_expires_at > now())))
        ) then
          raise exception 'Coupon already used or reserved on another booking';
        end if;
        if (o->>'discount')::numeric <= 0 then raise exception 'Invalid discount'; end if;
        if o->>'type' = 'percent' and (o->>'discount')::numeric <= 100 then
          discount := round(eligible * (o->>'discount')::numeric / 100, 2);
        elsif o->>'type' = 'flat' then
          discount := least(eligible, (o->>'discount')::numeric);
        else
          raise exception 'Invalid discount';
        end if;
        final_total := greatest(0::numeric, round(total - discount, 2));
        if final_total > 0 and final_total < 4 then raise exception 'Discounted total is too low'; end if;
        return jsonb_build_object(
          'code', upper(btrim(p_code)),
          'title', o->>'title',
          'originalPrice', total,
          'discountAmount', discount,
          'finalPrice', final_total,
          'advanceAmount', case when final_total <= 0 then 0 else ceil(round(final_total * 100) / 4.0) / 100.0 end,
          'mensOfferId', o->>'id'
        );
      end
      $body$;
    $fn$;
  end if;
end
$coupon_zero$;

revoke all on function
  public.studioflow_prepare_web_checkout(uuid, uuid, text, text, boolean),
  public.studioflow_register_web_advance_payment(uuid, text, bigint),
  public.studioflow_register_full_web_payment(uuid, text, bigint),
  public.studioflow_collect_balance(uuid, text, numeric),
  public.studioflow_complete_visit(uuid, text, numeric),
  studioflow_private.booking_advance_paise(numeric),
  studioflow_private.sync_booking_payment_columns(),
  studioflow_private.guard_web_checkout_order(),
  studioflow_private.complete_web_checkout(),
  studioflow_private.can_settle_salon_balance(uuid, text, text),
  studioflow_private.collect_balance(uuid, text, numeric),
  studioflow_private.complete_visit(uuid, text, numeric)
  from public, anon, authenticated;

revoke all on function
  studioflow_private.booking_advance_paise(numeric),
  studioflow_private.sync_booking_payment_columns(),
  studioflow_private.guard_web_checkout_order(),
  studioflow_private.complete_web_checkout(),
  studioflow_private.can_settle_salon_balance(uuid, text, text),
  studioflow_private.collect_balance(uuid, text, numeric),
  studioflow_private.complete_visit(uuid, text, numeric)
  from service_role;

grant execute on function
  public.studioflow_prepare_web_checkout(uuid, uuid, text, text, boolean),
  public.studioflow_register_web_advance_payment(uuid, text, bigint),
  public.studioflow_register_full_web_payment(uuid, text, bigint)
  to service_role;

grant execute on function
  public.studioflow_collect_balance(uuid, text, numeric),
  public.studioflow_complete_visit(uuid, text, numeric),
  studioflow_private.collect_balance(uuid, text, numeric),
  studioflow_private.complete_visit(uuid, text, numeric)
  to authenticated;
