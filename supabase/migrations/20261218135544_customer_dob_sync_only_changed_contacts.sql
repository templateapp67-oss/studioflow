begin;

-- A DOB-only change must not re-attach stale legacy contact values to the
-- shared profile. Those unrelated values may pre-date the strict contact
-- guards and may collide with a different account. Propagate phone/WhatsApp
-- only when the matching source fields changed; actual contact edits still
-- flow through the unchanged BEFORE triggers and their ownership checks.
create or replace function studioflow_android_private.sync_customer_profile_to_shared()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_email text;
  v_phone_changed boolean := true;
  v_whatsapp_changed boolean := true;
begin
  if tg_op = 'UPDATE' then
    v_phone_changed := new.phone is distinct from old.phone;
    v_whatsapp_changed := new.whatsapp_number is distinct from old.whatsapp_number;
  end if;

  select u.email into v_email
  from auth.users u
  where u.id = new.customer_id;

  insert into public.profiles (
    id, email, full_name, phone_number, phone, whatsapp, whatsapp_number,
    date_of_birth, customer_avatar_path, role, updated_at
  ) values (
    new.customer_id, v_email, nullif(btrim(new.full_name), ''),
    nullif(btrim(new.phone), ''), nullif(btrim(new.phone), ''),
    nullif(btrim(new.whatsapp_number), ''), nullif(btrim(new.whatsapp_number), ''),
    new.date_of_birth, new.photo_path, 'customer', now()
  )
  on conflict (id) do update set
    email = coalesce(excluded.email, public.profiles.email),
    full_name = case when nullif(btrim(to_jsonb(profiles)->>'salon_name'), '') is not null then public.profiles.full_name else coalesce(excluded.full_name, public.profiles.full_name) end,
    phone_number = case
      when v_phone_changed then coalesce(excluded.phone_number, public.profiles.phone_number)
      else public.profiles.phone_number
    end,
    phone = case
      when v_phone_changed then coalesce(excluded.phone, public.profiles.phone)
      else public.profiles.phone
    end,
    whatsapp = case
      when v_whatsapp_changed then coalesce(excluded.whatsapp, public.profiles.whatsapp)
      else public.profiles.whatsapp
    end,
    whatsapp_number = case
      when v_whatsapp_changed then coalesce(excluded.whatsapp_number, public.profiles.whatsapp_number)
      else public.profiles.whatsapp_number
    end,
    date_of_birth = coalesce(excluded.date_of_birth, public.profiles.date_of_birth),
    customer_avatar_path = coalesce(excluded.customer_avatar_path, public.profiles.customer_avatar_path),
    role = coalesce(public.profiles.role, 'customer'),
    updated_at = now()
  where public.profiles.email is distinct from coalesce(excluded.email, public.profiles.email)
     or public.profiles.full_name is distinct from case when nullif(btrim(to_jsonb(profiles)->>'salon_name'), '') is not null then public.profiles.full_name else coalesce(excluded.full_name, public.profiles.full_name) end
     or public.profiles.phone_number is distinct from case
       when v_phone_changed then coalesce(excluded.phone_number, public.profiles.phone_number)
       else public.profiles.phone_number
     end
     or public.profiles.phone is distinct from case
       when v_phone_changed then coalesce(excluded.phone, public.profiles.phone)
       else public.profiles.phone
     end
     or public.profiles.whatsapp is distinct from case
       when v_whatsapp_changed then coalesce(excluded.whatsapp, public.profiles.whatsapp)
       else public.profiles.whatsapp
     end
     or public.profiles.whatsapp_number is distinct from case
       when v_whatsapp_changed then coalesce(excluded.whatsapp_number, public.profiles.whatsapp_number)
       else public.profiles.whatsapp_number
     end
     or public.profiles.date_of_birth is distinct from coalesce(excluded.date_of_birth, public.profiles.date_of_birth)
     or public.profiles.customer_avatar_path is distinct from coalesce(excluded.customer_avatar_path, public.profiles.customer_avatar_path)
     or public.profiles.role is null;

  return new;
end;
$function$;

-- This remains a trigger-only SECURITY DEFINER function. No client execution
-- is granted; auth.uid() ownership and the existing contact guards are intact.
revoke all on function studioflow_android_private.sync_customer_profile_to_shared()
  from public, anon, authenticated;

-- The reverse sync is also invoked for DOB/name/avatar changes. Do not treat
-- unchanged shared-profile contacts as edits; otherwise a DOB save can copy a
-- stale shared value back over the Customer App contact and hit its guard.
create or replace function studioflow_android_private.sync_shared_profile_to_customer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_phone text := case
    when new.phone_number is distinct from old.phone_number
      and new.phone is not distinct from old.phone
      then nullif(btrim(new.phone_number), '')
    when new.phone is distinct from old.phone
      and new.phone_number is not distinct from old.phone_number
      then nullif(btrim(new.phone), '')
    when new.phone_number is distinct from old.phone_number
      or new.phone is distinct from old.phone
      then coalesce(nullif(btrim(new.phone_number), ''), nullif(btrim(new.phone), ''))
    else null
  end;
  v_whatsapp text := case
    when new.whatsapp_number is distinct from old.whatsapp_number
      and new.whatsapp is not distinct from old.whatsapp
      then nullif(btrim(new.whatsapp_number), '')
    when new.whatsapp is distinct from old.whatsapp
      and new.whatsapp_number is not distinct from old.whatsapp_number
      then nullif(btrim(new.whatsapp), '')
    when new.whatsapp_number is distinct from old.whatsapp_number
      or new.whatsapp is distinct from old.whatsapp
      then coalesce(nullif(btrim(new.whatsapp_number), ''), nullif(btrim(new.whatsapp), ''))
    else null
  end;
begin
  update public.studioflow_android_profiles ap
  set full_name = coalesce(nullif(btrim(new.full_name), ''), ap.full_name),
      phone = coalesce(v_phone, ap.phone),
      whatsapp_number = coalesce(v_whatsapp, ap.whatsapp_number),
      date_of_birth = coalesce(new.date_of_birth, ap.date_of_birth),
      photo_path = coalesce(new.customer_avatar_path, ap.photo_path),
      updated_at = now()
  where ap.customer_id = new.id
    and (
      (nullif(btrim(new.full_name), '') is not null and ap.full_name is distinct from btrim(new.full_name))
      or (v_phone is not null and ap.phone is distinct from v_phone)
      or (v_whatsapp is not null and ap.whatsapp_number is distinct from v_whatsapp)
      or (new.date_of_birth is not null and ap.date_of_birth is distinct from new.date_of_birth)
      or (new.customer_avatar_path is not null and ap.photo_path is distinct from new.customer_avatar_path)
    );

  return new;
end;
$function$;

revoke all on function studioflow_android_private.sync_shared_profile_to_customer()
  from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
