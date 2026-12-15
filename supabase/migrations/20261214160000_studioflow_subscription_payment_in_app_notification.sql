-- Add an owner-only inbox event for each verified subscription payment capture.
-- This is separate from optional lifecycle/renewal notices and is transactional.
begin;

alter table public.in_app_notifications
  drop constraint if exists in_app_notifications_booking_type_check;

alter table public.in_app_notifications
  add constraint in_app_notifications_booking_type_check check (
    (type is null and booking_id is null and link is null and dedupe_key is null)
    or (
      type in (
        'salon_booking_confirmed',
        'customer_booking_confirmed',
        'customer_booking_rescheduled',
        'customer_booking_cancelled',
        'salon_booking_cancelled'
      ) and booking_id is not null
    )
    or (
      type = 'subscription_payment_confirmed'
      and booking_id is null
      and link = '/?module=20'
      and dedupe_key is not null
    )
  );

create or replace function studioflow_private.notify_subscription_payment_capture()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.provider = 'razorpay' and new.entry_kind = 'capture' then
    insert into public.in_app_notifications(
      owner_id, type, title, message, link, dedupe_key, created_at
    ) values (
      new.owner_id,
      'subscription_payment_confirmed',
      'Subscription payment confirmed',
      'Your verified subscription payment has been recorded and your plan status is available in billing.',
      '/?module=20',
      'subscription-payment:' || new.provider || ':' || new.provider_reference,
      coalesce(new.recorded_at, now())
    )
    on conflict (owner_id, dedupe_key) where dedupe_key is not null do nothing;
  end if;
  return new;
end;
$function$;

revoke all on function studioflow_private.notify_subscription_payment_capture()
  from public, anon, authenticated;

drop trigger if exists studioflow_subscription_payment_in_app_notification
  on studioflow_commercial.subscription_payment_events;
create trigger studioflow_subscription_payment_in_app_notification
after insert on studioflow_commercial.subscription_payment_events
for each row execute function studioflow_private.notify_subscription_payment_capture();

commit;
