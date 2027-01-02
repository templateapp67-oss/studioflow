-- Reject a repeat of the same enquiry (site, phone digits, message) for five minutes.
-- The advisory lock makes concurrent replays wait, so only one can insert.
create or replace function public.submit_ink_enquiry(p_site_id uuid, p_name text, p_phone text, p_email text, p_message text)
 returns uuid language plpgsql security definer set search_path to '' as $function$
declare new_id uuid; v_digits text := regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
begin
 perform pg_advisory_xact_lock(hashtextextended(coalesce(p_site_id::text,'')||v_digits||btrim(coalesce(p_message,'')),13));
 if exists(select 1 from public.ink_enquiries e where e.site_id=p_site_id
   and regexp_replace(coalesce(e.phone,''),'[^0-9]','','g')=v_digits and btrim(e.message)=btrim(p_message)
   and e.created_at>now()-interval '5 minutes') then
  raise exception 'Enquiry already received';
 end if;
 insert into public.ink_enquiries(site_id,name,phone,email,message)
 values(p_site_id,btrim(p_name),btrim(coalesce(p_phone,'')),lower(btrim(coalesce(p_email,''))),btrim(p_message))
 returning id into new_id;
 return new_id;
end $function$;
