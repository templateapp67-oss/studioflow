begin;

-- Persist a customer's optional consultation/session note on the already
-- reserved booking before checkout. This function changes only the JSON note
-- field; it cannot alter ownership, pricing, slot, payment, or booking state.
-- The user identity comes exclusively from auth.uid(); contact-phone matches
-- are never consulted for access or account recovery.
create or replace function public.studioflow_save_booking_message(
  p_booking uuid,
  p_message text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  cleaned_message text := btrim(coalesce(p_message, ''));
begin
  if auth.uid() is null then
    raise exception 'Sign in to save consultation details' using errcode = '42501';
  end if;

  if p_booking is null
     or cleaned_message = ''
     or char_length(cleaned_message) > 1000 then
    raise exception 'Message must contain 1 to 1000 characters and a booking reference is required'
      using errcode = '22023';
  end if;

  update public.studioflow_bookings as booking
     set payload = jsonb_set(
       case when jsonb_typeof(booking.payload) = 'object'
         then booking.payload
         else '{}'::jsonb
       end,
       '{consultationMessage}',
       to_jsonb(cleaned_message),
       true
     )
   where booking.id = p_booking
     and booking.customer_id = auth.uid()
     and booking.status = 'pending';

  if not found then
    raise exception 'Pending booking not found or access denied' using errcode = '42501';
  end if;
end;
$function$;

revoke all privileges on function public.studioflow_save_booking_message(uuid, text)
  from public, anon, authenticated;
grant execute on function public.studioflow_save_booking_message(uuid, text)
  to authenticated;

notify pgrst, 'reload schema';
commit;
