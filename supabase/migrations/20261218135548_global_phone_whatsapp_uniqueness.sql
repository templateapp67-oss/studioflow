begin;

-- Enforce one owner per canonical phone/WhatsApp contact across every
-- account entry point. Existing legacy collisions remain readable; only
-- newly inserted or changed Auth contacts (including confirmation) are rejected.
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
  v_phone text;
  v_keys text[] := array['phone', 'phone_number', 'whatsapp_number'];
begin
  -- Collect the Auth phone and metadata claims BEFORE acquiring any locks.
  -- A confirmation-only update is also a new verified claim. Unchanged legacy
  -- contacts are not revalidated by unrelated metadata edits.
  if tg_op = 'INSERT' or new.phone is distinct from old.phone
     or (new.phone_confirmed_at is not null
         and new.phone_confirmed_at is distinct from old.phone_confirmed_at) then
    if nullif(btrim(coalesce(new.phone, '')), '') is not null then
      v_phone := studioflow_android_private.normalize_phone_e164(new.phone);
      if v_phone is null then
        raise exception 'Enter a valid phone number in E.164 format before using it for sign-in'
          using errcode = '22023';
      end if;
      new.phone := v_phone;
      v_contacts := array_append(v_contacts, v_phone);
    end if;
  end if;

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
          or studioflow_android_private.normalize_phone_e164(p.mobile) = v_contact
          or studioflow_android_private.normalize_phone_e164(p.verified_phone_e164) = v_contact
        )
    ) or exists (
      select 1
      from public.studioflow_android_profiles ap
      where ap.customer_id <> new.id
        and (
          studioflow_android_private.normalize_phone_e164(ap.phone) = v_contact
          or studioflow_android_private.normalize_phone_e164(ap.whatsapp_number) = v_contact
          or studioflow_android_private.normalize_phone_e164(ap.verified_phone_e164) = v_contact
        )
    ) then
      if v_contact = v_phone then
        raise exception 'This phone number is already associated with another account contact. Sign in to the original account and verify the number there; ambiguous records must be reviewed before linking.'
          using errcode = '23505';
      end if;
      raise exception 'This phone or WhatsApp number is already registered to another Nexora account. Use a different number or recover the original account.'
        using errcode = '23505';
    end if;
  end loop;

  return new;
end;
$function$;

revoke all on function studioflow_android_private.guard_auth_metadata_contact_identity()
  from public, anon, authenticated;

-- Replace, rather than stack on top of, the two original Auth-phone triggers.
-- The combined trigger keeps their normalization/duplicate checks and acquires
-- all changed contact locks in the same canonical order as the profile guards.
drop trigger if exists studioflow_guard_phone_identity_insert on auth.users;
drop trigger if exists studioflow_guard_phone_identity_update on auth.users;
drop trigger if exists studioflow_guard_auth_metadata_contact_identity on auth.users;
create trigger studioflow_guard_auth_metadata_contact_identity
before insert or update of phone, phone_confirmed_at, raw_user_meta_data on auth.users
for each row
execute function studioflow_android_private.guard_auth_metadata_contact_identity();

commit;
