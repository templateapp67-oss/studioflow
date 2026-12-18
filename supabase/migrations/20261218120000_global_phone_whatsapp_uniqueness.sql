begin;

-- Enforce one owner per canonical phone/WhatsApp contact across every
-- account entry point. Existing legacy collisions remain readable; only
-- newly inserted or changed Auth metadata contacts are rejected.
create or replace function studioflow_android_private.guard_auth_metadata_contact_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_contacts text[] := array[]::text[];
  v_contact text;
  v_key text;
  v_raw text;
  v_keys text[] := array['phone', 'phone_number', 'whatsapp_number'];
begin
  foreach v_key in array v_keys loop
    if tg_op = 'INSERT' then
      v_raw := nullif(btrim(new.raw_user_meta_data ->> v_key), '');
    elsif (new.raw_user_meta_data ->> v_key)
          is distinct from (old.raw_user_meta_data ->> v_key) then
      v_raw := nullif(btrim(new.raw_user_meta_data ->> v_key), '');
    else
      v_raw := null;
    end if;

    if v_raw is not null then
      v_contact := studioflow_android_private.normalize_phone_e164(v_raw);
      if v_contact is null then
        raise exception 'Enter a valid phone or WhatsApp number'
          using errcode = '22023';
      end if;
      v_contacts := array_append(v_contacts, v_contact);
    end if;
  end loop;

  for v_contact in
    select distinct value
    from unnest(v_contacts) as contacts(value)
    order by value
  loop
    -- Same lock namespace used by the Auth phone and profile contact guards.
    perform pg_advisory_xact_lock(hashtextextended(v_contact, 20261214));

    if exists (
      select 1
      from auth.users u
      where u.id <> new.id
        and (
          studioflow_android_private.normalize_phone_e164(u.phone) = v_contact
          or studioflow_android_private.normalize_phone_e164(u.raw_user_meta_data ->> 'phone') = v_contact
          or studioflow_android_private.normalize_phone_e164(u.raw_user_meta_data ->> 'phone_number') = v_contact
          or studioflow_android_private.normalize_phone_e164(u.raw_user_meta_data ->> 'whatsapp_number') = v_contact
        )
    ) or exists (
      select 1
      from public.profiles p
      where p.id <> new.id
        and (
          studioflow_android_private.normalize_phone_e164(p.phone) = v_contact
          or studioflow_android_private.normalize_phone_e164(p.phone_number) = v_contact
          or studioflow_android_private.normalize_phone_e164(p.whatsapp) = v_contact
          or studioflow_android_private.normalize_phone_e164(p.whatsapp_number) = v_contact
        )
    ) or exists (
      select 1
      from public.studioflow_android_profiles ap
      where ap.customer_id <> new.id
        and (
          studioflow_android_private.normalize_phone_e164(ap.phone) = v_contact
          or studioflow_android_private.normalize_phone_e164(ap.whatsapp_number) = v_contact
        )
    ) then
      raise exception 'This phone or WhatsApp number is already registered to another Nexora account. Use a different number or recover the original account.'
        using errcode = '23505';
    end if;
  end loop;

  return new;
end;
$function$;

revoke all on function studioflow_android_private.guard_auth_metadata_contact_identity()
  from public, anon, authenticated;

drop trigger if exists studioflow_guard_auth_metadata_contact_identity on auth.users;
create trigger studioflow_guard_auth_metadata_contact_identity
before insert or update of raw_user_meta_data on auth.users
for each row
execute function studioflow_android_private.guard_auth_metadata_contact_identity();

commit;
