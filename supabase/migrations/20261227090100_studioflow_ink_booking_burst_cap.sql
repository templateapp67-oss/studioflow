-- Site-wide cap on bookings not made by the studio owner: 20 per 10 minutes.
-- Patches the live function body so later hardening in it is preserved.
do $migration$
declare
 v_def text := pg_get_functiondef('studioflow_ink_private.validate_booking_write'::regproc);
 v_anchor text := 'raise exception ''Enter a valid phone number''; end if;';
 v_cap text := $cap$
  if auth.uid() is distinct from new.site_id then
   perform pg_advisory_xact_lock(hashtextextended(new.site_id::text,14));
   if (select count(*) from public.ink_bookings b where b.site_id=new.site_id and b.created_at>now()-interval '10 minutes')>=20 then raise exception 'Too many booking attempts. Please try again later.'; end if;
  end if;$cap$;
begin
 if position('hashtextextended(new.site_id::text,14)' in v_def) > 0 then return; end if;
 if position(v_anchor in v_def) = 0 then raise exception 'validate_booking_write changed; review the burst cap patch'; end if;
 execute replace(v_def, v_anchor, v_anchor || v_cap);
end $migration$;
