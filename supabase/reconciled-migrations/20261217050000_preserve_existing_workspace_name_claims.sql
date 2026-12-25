begin;

create or replace function studioflow_private.save_workspace(p_draft jsonb,p_revision integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 actor uuid := auth.uid();
 result jsonb;
 item jsonb;
 previous_profile jsonb;
 published_profile jsonb;
 draft_owner_name text := p_draft->'profile'->>'ownerName';
 draft_salon_name text := p_draft->'profile'->>'businessName';
 owner_name_key bytea := studioflow_private.owner_signup_name_key(draft_owner_name);
 salon_name_key bytea := studioflow_private.owner_signup_name_key(draft_salon_name);
begin
 if actor is null then raise exception 'Sign in required' using errcode='42501'; end if;
 if jsonb_typeof(p_draft) is distinct from 'object' or jsonb_typeof(p_draft->'profile') is distinct from 'object' or jsonb_typeof(p_draft->'services') is distinct from 'array' or jsonb_typeof(p_draft->'stylists') is distinct from 'array' then raise exception 'Invalid workspace data'; end if;
 if pg_column_size(p_draft)>15000000 then raise exception 'Workspace is too large. Upload smaller images.'; end if;
 if jsonb_array_length(p_draft->'services')>500 or jsonb_array_length(p_draft->'stylists')>500 then raise exception 'Maximum 500 services or specialists per workspace'; end if;
 for item in select value from jsonb_array_elements(p_draft->'services') loop
  if jsonb_typeof(item) is distinct from 'object' or coalesce(btrim(item->>'id'),'')='' or coalesce(btrim(item->>'name'),'')='' then raise exception 'Each service needs a unique ID and name'; end if;
  if jsonb_typeof(item->'price') is distinct from 'number' or jsonb_typeof(item->'durationMinutes') is distinct from 'number' then raise exception 'Service price and duration must be numbers'; end if;
  if (item->>'price')::numeric<0 or (item->>'price')::numeric>10000000 or (item->>'durationMinutes')::numeric<1 or (item->>'durationMinutes')::numeric>720 or (item->>'durationMinutes')::numeric<>trunc((item->>'durationMinutes')::numeric) then raise exception 'Service price must be nonnegative; duration must be 1–720 whole minutes'; end if;
 end loop;
 if (select count(*)<>count(distinct value->>'id') from jsonb_array_elements(p_draft->'services')) then raise exception 'Service IDs must be unique'; end if;
 for item in select value from jsonb_array_elements(p_draft->'stylists') loop
  if jsonb_typeof(item) is distinct from 'object' or coalesce(btrim(item->>'id'),'')='' or coalesce(btrim(item->>'name'),'')='' then raise exception 'Each specialist needs a unique ID and name'; end if;
  if item ? 'assignedServices' and jsonb_typeof(item->'assignedServices') is distinct from 'array' then raise exception 'Specialist services must be a list'; end if;
  if item ? 'schedule' and jsonb_typeof(item->'schedule') is distinct from 'array' then raise exception 'Specialist schedule must be a list'; end if;
 end loop;
 if (select count(*)<>count(distinct value->>'id') from jsonb_array_elements(p_draft->'stylists')) then raise exception 'Specialist IDs must be unique'; end if;
 if p_draft->'extras' ? 'bookingLeadHours' then
  if jsonb_typeof(p_draft->'extras'->'bookingLeadHours') is distinct from 'number' then raise exception 'Booking lead time must be a number'; end if;
  if (p_draft->'extras'->>'bookingLeadHours')::numeric<0 or (p_draft->'extras'->>'bookingLeadHours')::numeric>2160 then raise exception 'Booking lead time must be 0–2160 hours'; end if;
 end if;
 -- Compare names with the owner's last accepted workspace and storefront under the revision lock.
 select a.draft->'profile', w.content->'profile'
 into previous_profile, published_profile
 from public.studioflow_accounts a
 left join public.studioflow_websites w on w.owner_id = a.user_id
 where a.user_id = actor and a.revision = p_revision
 for update of a;
 if not found then
  raise exception 'Workspace changed in another tab. Reload before saving.' using errcode='P0001';
 end if;

 update public.studioflow_accounts
 set draft = p_draft, template_id = p_draft->'profile'->>'businessType',
     revision = revision + 1, updated_at = now()
 where user_id = actor
 returning to_jsonb(studioflow_accounts.*) into result;

 -- Historical display names can differ from account claims. An unchanged or
 -- empty draft field must not submit a new signup claim or release the old one.
 -- Real name changes still run through the existing uniqueness trigger.
 update public.profiles p
 set full_name = case
       when owner_name_key is null
         or owner_name_key = studioflow_private.owner_signup_name_key(previous_profile->>'ownerName')
         or owner_name_key = studioflow_private.owner_signup_name_key(published_profile->>'ownerName')
       then p.full_name else draft_owner_name end,
     salon_name = case
       when salon_name_key is null
         or salon_name_key = studioflow_private.owner_signup_name_key(previous_profile->>'businessName')
         or salon_name_key = studioflow_private.owner_signup_name_key(published_profile->>'businessName')
       then p.salon_name else draft_salon_name end,
     phone_number = p_draft->'profile'->>'phone',
     phone = p_draft->'profile'->>'phone',
     whatsapp = p_draft->'profile'->>'whatsapp',
     city = p_draft->'profile'->>'city',
     postal_code = p_draft->'profile'->>'postalCode',
     updated_at = now()
 where p.id = actor;
 perform public.update_my_onboarding_progress('start_template');
 -- Keep the existing published URL; renaming requires explicit Publish.
 update public.studioflow_websites w set content=jsonb_set(studioflow_private.website_content(p_draft),'{profile,subdomain}',to_jsonb(w.slug)),published_at=now() where owner_id=actor;
 return result;
end $$;

commit;
