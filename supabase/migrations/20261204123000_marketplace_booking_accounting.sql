begin;

alter table studioflow_commercial.booking_snapshots
  add column marketplace_reference text unique,
  add column eligible_service_paise bigint,
  add constraint booking_marketplace_amounts check (
    (marketplace_reference is null and eligible_service_paise is null)
    or (marketplace_reference is not null and eligible_service_paise is not null
      and eligible_service_paise between 1 and total_paise
      and collection_method = 'provider' and workspace_term_id is not null)
  );

create table studioflow_commercial.marketplace_service_refunds (
  provider_refund_id text primary key references public.studioflow_refund_events(provider_refund_id),
  booking_id uuid not null references studioflow_commercial.booking_snapshots(booking_id),
  service_paise bigint not null check (service_paise >= 0),
  commission_reversal_paise bigint not null check (commission_reversal_paise >= 0)
);
create index marketplace_service_refunds_booking_idx on studioflow_commercial.marketplace_service_refunds(booking_id);
alter table studioflow_commercial.marketplace_service_refunds enable row level security;
revoke all on studioflow_commercial.marketplace_service_refunds from public, anon, authenticated, service_role;
create trigger marketplace_service_refunds_immutable before update or delete
on studioflow_commercial.marketplace_service_refunds
for each row execute function studioflow_commercial.reject_history_changes();

-- Only the marketplace backend may supply its booking reference and the
-- authoritative service subtotal. Never use a URL parameter or buyer metadata.
create function public.studioflow_attribute_marketplace_booking(
  p_booking uuid, p_reference text, p_service_paise bigint, p_total_paise bigint
)
returns uuid language plpgsql security definer set search_path to '' as $$
declare
  booking public.studioflow_bookings;
  payment public.studioflow_payment_orders;
  term studioflow_commercial.workspace_terms;
  snapshot studioflow_commercial.booking_snapshots;
  fee bigint;
begin
  if p_reference is null or p_reference !~ '^[a-zA-Z0-9_-]{1,128}$'
     or p_service_paise is null or p_total_paise is null
     or p_service_paise < 1 or p_service_paise > p_total_paise then
    raise exception 'INVALID_MARKETPLACE_ATTRIBUTION';
  end if;

  select * into strict booking from public.studioflow_bookings where id = p_booking for update;
  select * into snapshot from studioflow_commercial.booking_snapshots where booking_id = p_booking;
  if found then
    if snapshot.marketplace_reference is distinct from p_reference
       or snapshot.eligible_service_paise is distinct from p_service_paise
       or snapshot.total_paise is distinct from p_total_paise then
      raise exception 'MARKETPLACE_ATTRIBUTION_CONFLICT';
    end if;
    return p_booking;
  end if;

  if booking.status not in ('pending','confirmed') then
    raise exception 'MARKETPLACE_ATTRIBUTION_REQUIRES_OPEN_BOOKING';
  end if;
  select * into strict term from studioflow_commercial.active_workspace_term(booking.owner_id, booking.created_at);
  perform 1 from studioflow_commercial.plan_versions
  where id = term.plan_version_id and plan_key = 'marketplace_partner'
    and billing_period = 'partner' and entitlements->>'commission_bps' = '1000';
  if not found then
    raise exception 'MARKETPLACE_PARTNER_TERM_REQUIRED';
  end if;

  select * into strict payment from public.studioflow_payment_orders where booking_id = p_booking;
  fee := round(p_service_paise::numeric / 10)::bigint;
  if payment.currency <> 'INR' or payment.amount_paise > p_total_paise or payment.amount_paise < fee then
    raise exception 'INVALID_MARKETPLACE_BOOKING_ADVANCE';
  end if;

  insert into studioflow_commercial.booking_snapshots
    (booking_id, owner_id, workspace_term_id, policy_version_id, collection_method,
     total_paise, advance_paise, owner_advance_paise, platform_advance_paise,
     marketplace_reference, eligible_service_paise)
  values (p_booking, booking.owner_id, term.id, term.policy_version_id, 'provider',
    p_total_paise, payment.amount_paise, payment.amount_paise - fee, fee, p_reference, p_service_paise);
  return p_booking;
end;
$$;

-- Ledger allocation only. A verified capture plus service completion is required.
create function public.studioflow_post_marketplace_commission(p_booking uuid)
returns bigint language plpgsql security definer set search_path to '' as $$
declare
  fee bigint;
begin
  perform 1 from public.studioflow_bookings where id = p_booking and status = 'completed' for update;
  if not found then
    raise exception 'MARKETPLACE_BOOKING_NOT_COMPLETED';
  end if;

  select s.platform_advance_paise into strict fee
  from studioflow_commercial.booking_snapshots s
  join public.studioflow_payment_orders p on p.booking_id = s.booking_id
  where s.booking_id = p_booking and s.marketplace_reference is not null
    and p.status = 'captured' and p.verified_at is not null
    and p.payment_id is not null and p.amount_paise = s.advance_paise;

  if fee > 0 then
    insert into studioflow_commercial.earnings_entries(booking_id, beneficiary, entry_kind, amount_paise)
    select p_booking, 'platform', 'allocation', fee
    where not exists (
      select 1 from studioflow_commercial.earnings_entries
      where booking_id = p_booking and beneficiary = 'platform' and entry_kind = 'allocation'
    );
  end if;
  return fee;
end;
$$;

create function public.studioflow_reverse_marketplace_commission(p_refund text, p_service_paise bigint)
returns bigint language plpgsql security definer set search_path to '' as $$
declare
  refund public.studioflow_refund_events;
  payment public.studioflow_payment_orders;
  snapshot studioflow_commercial.booking_snapshots;
  original studioflow_commercial.earnings_entries;
  existing studioflow_commercial.marketplace_service_refunds;
  previous_service bigint;
  delta bigint;
begin
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'MARKETPLACE_REFUND_REQUIRES_READ_COMMITTED';
  end if;
  select * into strict refund from public.studioflow_refund_events
  where provider_refund_id = p_refund and status = 'processed' for no key update;
  if p_service_paise is null or p_service_paise < 0 or p_service_paise > refund.amount_paise then
    raise exception 'INVALID_MARKETPLACE_SERVICE_REFUND';
  end if;

  select * into strict payment from public.studioflow_payment_orders
  where order_id = refund.order_id and payment_id = refund.payment_id and verified_at is not null;
  select * into strict snapshot from studioflow_commercial.booking_snapshots
  where booking_id = payment.booking_id and marketplace_reference is not null for no key update;

  select * into existing from studioflow_commercial.marketplace_service_refunds where provider_refund_id = p_refund;
  if found then
    if existing.service_paise <> p_service_paise then
      raise exception 'MARKETPLACE_REFUND_ATTRIBUTION_CONFLICT';
    end if;
    return existing.commission_reversal_paise;
  end if;

  if snapshot.platform_advance_paise > 0 then
    select * into strict original from studioflow_commercial.earnings_entries
    where booking_id = snapshot.booking_id and beneficiary = 'platform' and entry_kind = 'allocation';
  end if;

  select coalesce(sum(service_paise), 0) into previous_service
  from studioflow_commercial.marketplace_service_refunds where booking_id = snapshot.booking_id;
  if p_service_paise > snapshot.eligible_service_paise - previous_service then
    raise exception 'MARKETPLACE_REFUND_EXCEEDS_SERVICE_VALUE';
  end if;
  delta := round((snapshot.eligible_service_paise - previous_service)::numeric / 10)::bigint
    - round((snapshot.eligible_service_paise - previous_service - p_service_paise)::numeric / 10)::bigint;

  insert into studioflow_commercial.marketplace_service_refunds
  values (p_refund, snapshot.booking_id, p_service_paise, delta);
  if delta > 0 then
    insert into studioflow_commercial.earnings_entries
      (booking_id, beneficiary, entry_kind, amount_paise, allocation_id, provider_refund_id)
    values (snapshot.booking_id, 'platform', 'reversal', delta, original.id, p_refund);
  end if;
  return delta;
end;
$$;

-- The existing payment worker accrues only verified, completed snapshots.
-- Refund classifications stay explicit because a provider amount alone cannot
-- identify which line items, tax or tips were refunded.
create function public.studioflow_accrue_marketplace_commissions(p_limit integer default 10)
returns integer language plpgsql security definer set search_path to '' as $$
declare
  booking_id uuid;
  processed integer := 0;
begin
  for booking_id in
    select b.id from studioflow_commercial.booking_snapshots s
    join public.studioflow_bookings b on b.id = s.booking_id
    join public.studioflow_payment_orders p on p.booking_id = s.booking_id
    where s.marketplace_reference is not null and s.platform_advance_paise > 0
      and b.status = 'completed' and p.status = 'captured' and p.verified_at is not null
      and p.payment_id is not null and p.amount_paise = s.advance_paise
      and not exists (
        select 1 from studioflow_commercial.earnings_entries e
        where e.booking_id = s.booking_id and e.beneficiary = 'platform' and e.entry_kind = 'allocation'
      )
    order by s.created_at, b.id
    limit least(greatest(coalesce(p_limit, 10), 1), 25)
    for update of b skip locked
  loop
    perform public.studioflow_post_marketplace_commission(booking_id);
    processed := processed + 1;
  end loop;
  return processed;
end;
$$;

create function public.studioflow_reconcile_marketplace_service_refunds(p_limit integer default 10)
returns integer language plpgsql security definer set search_path to '' as $$
declare
  refund record;
  processed integer := 0;
begin
  for refund in
    select r.provider_refund_id, r.amount_paise
    from public.studioflow_refund_events r
    join public.studioflow_payment_orders p on p.order_id = r.order_id and p.payment_id = r.payment_id
    join studioflow_commercial.booking_snapshots s on s.booking_id = p.booking_id
    where r.status = 'processed' and p.verified_at is not null
      and s.marketplace_reference is not null and s.eligible_service_paise = s.total_paise
      and (s.platform_advance_paise = 0 or exists (
        select 1 from studioflow_commercial.earnings_entries e
        where e.booking_id = s.booking_id and e.beneficiary = 'platform' and e.entry_kind = 'allocation'
      ))
      and not exists (
        select 1 from studioflow_commercial.marketplace_service_refunds classified
        where classified.provider_refund_id = r.provider_refund_id
      )
    order by r.created_at, r.provider_refund_id
    limit least(greatest(coalesce(p_limit, 10), 1), 25)
    for no key update of r skip locked
  loop
    perform public.studioflow_reverse_marketplace_commission(refund.provider_refund_id, refund.amount_paise);
    processed := processed + 1;
  end loop;
  return processed;
end;
$$;

revoke all on function public.studioflow_attribute_marketplace_booking(uuid,text,bigint,bigint),
  public.studioflow_post_marketplace_commission(uuid),
  public.studioflow_accrue_marketplace_commissions(integer),
  public.studioflow_reconcile_marketplace_service_refunds(integer),
  public.studioflow_reverse_marketplace_commission(text,bigint) from public, anon, authenticated;
grant execute on function public.studioflow_attribute_marketplace_booking(uuid,text,bigint,bigint),
  public.studioflow_post_marketplace_commission(uuid),
  public.studioflow_accrue_marketplace_commissions(integer),
  public.studioflow_reconcile_marketplace_service_refunds(integer),
  public.studioflow_reverse_marketplace_commission(text,bigint) to service_role;

commit;
