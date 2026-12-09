-- Refund & cancellation audit (Category 2, pass 4): reverse consumed reward
-- vouchers and earned referral bonuses when a booking is cancelled or refunded.
--
-- Live gap (never implemented by any applied migration): the generic booking
-- coupon trigger studioflow_private.consume_booking_coupon (20261018052343)
-- marks studioflow_customer_reward_claims.status='used' when a booking is
-- confirmed/completed, but nothing ever restored it. A customer who cancelled or
-- was refunded permanently lost the voucher they had redeemed with loyalty
-- points. Likewise studioflow_android_private.award_customer_ref
-- (20261017034620) awards a 200-point referral bonus on the invitee's first
-- completed visit, and a later cancellation/refund of that visit kept the bonus
-- awarded. The deferred Ziya feature (pending-features/202611020001) reverses its
-- own loyalty_points_ledger / promotion_redemptions, but it does NOT touch the
-- generic studioflow_customer_reward_claims / studioflow_customer_referrals
-- tables, so this gap exists in production and even after that feature ships.
--
-- This forward-only migration adds the missing reversal, mirroring the deferred
-- feature's stated rule ("Cancelled or refunded bookings reverse earned points
-- safely"):
--   * a consumed voucher held by the booking is restored to 'active' (used_at
--     cleared) and its coupon_holds reservation is released, so it can be used
--     again. Points already spent to redeem the voucher stay spent — the
--     customer keeps the voucher they bought, they do not get points back too.
--   * an awarded referral bonus attributed to the booking is un-awarded
--     (points=0, awarded_at/booking_id/owner_id null) so a cancelled/refunded
--     visit stops awarding the inviter; a later genuine completed visit can
--     re-award through the existing award trigger.
--
-- Safety:
--   * reversal is scoped to the cancelled/refunded booking via coupon_holds and
--     referrals.booking_id, idempotent (only 'used' claims / awarded referrals),
--     and never touches a voucher already moved to another booking.
--   * the Android reschedule RPC's guarded transient cancel (its
--     studioflow.android_temporary_move setting) is honored, so moving a
--     confirmed booking to a new slot never frees its voucher or bonus.
--   * the refund trigger only reverses when the booking is cancelled or
--     completed, never a still-live confirmed/pending booking, so a provider
--     refund of a live advance cannot free a voucher for double use while the
--     original booking still holds its discount.
--   * table-existence guards keep the migration safe on projects without the
--     rewards/referral tables; trigger functions are SECURITY DEFINER and
--     revoked from browser roles, exactly like consume_booking_coupon.

begin;

create or replace function studioflow_private.release_booking_rewards(p_booking uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_booking is null then
    return;
  end if;

  -- Restore a consumed reward voucher reserved on this booking and release the
  -- reservation. Only a 'used' claim is restored; an already-active claim or a
  -- claim moved to another booking is untouched.
  if to_regclass('public.studioflow_customer_reward_claims') is not null
     and to_regclass('studioflow_private.coupon_holds') is not null then
    update public.studioflow_customer_reward_claims c
       set status = 'active', used_at = null
      from studioflow_private.coupon_holds h
     where h.claim_id = c.id
       and h.booking_id = p_booking
       and c.status = 'used';
    delete from studioflow_private.coupon_holds where booking_id = p_booking;
  end if;

  -- Reverse a referral bonus earned by this booking. Un-awarding satisfies the
  -- referrals award constraint (awarded_at null => points 0, booking/owner null)
  -- and lets a later genuine completed visit re-award via award_customer_ref.
  if to_regclass('public.studioflow_customer_referrals') is not null then
    update public.studioflow_customer_referrals r
       set awarded_at = null, points = 0, booking_id = null, owner_id = null
     where r.booking_id = p_booking
       and r.awarded_at is not null;
  end if;
end;
$$;
revoke all on function studioflow_private.release_booking_rewards(uuid) from public, anon, authenticated;

create or replace function studioflow_private.release_rewards_on_cancel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- The Android reschedule RPC (20261015151721) transiently flips a confirmed
  -- booking to 'cancelled' and back to 'confirmed' within one transaction so the
  -- old slot leaves the conflict check. It guards side-effect triggers with
  -- studioflow.android_temporary_move='yes' (the same guard the push-queue
  -- trigger honors). Respect it here too: a reschedule must never free the
  -- booking's consumed voucher or reverse its earned bonus. The later
  -- 'confirmed' write cannot re-consume a voucher whose coupon_holds row was
  -- deleted, so releasing on the transient cancel would let the customer reuse
  -- the voucher on another booking while keeping this booking's discount.
  if coalesce(current_setting('studioflow.android_temporary_move', true), '') = 'yes' then
    return new;
  end if;
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    perform studioflow_private.release_booking_rewards(new.id);
  end if;
  return new;
end;
$$;
revoke all on function studioflow_private.release_rewards_on_cancel() from public, anon, authenticated;

drop trigger if exists studioflow_release_rewards_on_cancel on public.studioflow_bookings;
create trigger studioflow_release_rewards_on_cancel
  after update of status on public.studioflow_bookings
  for each row when (old.status is distinct from new.status)
  execute function studioflow_private.release_rewards_on_cancel();

create or replace function studioflow_private.release_rewards_on_refund()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking_status text;
begin
  if new.status = 'refunded' and old.status is distinct from 'refunded' then
    select status into v_booking_status from public.studioflow_bookings where id = new.booking_id;
    -- Never free a voucher for a still-live booking; a cancelled or completed
    -- booking is dead, so reversing its consumed voucher / earned bonus is safe.
    if v_booking_status in ('cancelled', 'completed') then
      perform studioflow_private.release_booking_rewards(new.booking_id);
    end if;
  end if;
  return new;
end;
$$;
revoke all on function studioflow_private.release_rewards_on_refund() from public, anon, authenticated;

drop trigger if exists studioflow_release_rewards_on_refund on public.studioflow_payment_orders;
create trigger studioflow_release_rewards_on_refund
  after update of status on public.studioflow_payment_orders
  for each row when (old.status is distinct from new.status)
  execute function studioflow_private.release_rewards_on_refund();

comment on function studioflow_private.release_booking_rewards(uuid) is
  'Restores a consumed reward voucher and reverses an earned referral bonus when a booking is cancelled or refunded.';

do $assert$
begin
  if to_regclass('public.studioflow_bookings') is null
     or to_regclass('public.studioflow_payment_orders') is null then
    raise exception 'Reward reversal migration prerequisites are missing';
  end if;
end;
$assert$;

commit;
