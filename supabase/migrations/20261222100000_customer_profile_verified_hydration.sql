begin;

-- Forward-only review fixes: verified Auth status and collision-safe missing-field hydration.
create or replace function studioflow_android_private.own_customer_profile_result()
returns jsonb language sql stable security invoker set search_path='' as $$
  select (to_jsonb(p)-'referred_by') || jsonb_build_object(
    'full_name',coalesce(nullif(p.full_name,'null'),''),
    'phone',coalesce(nullif(p.phone,'null'),''),
    'whatsapp_number',coalesce(nullif(p.whatsapp_number,'null'),''),
    'date_of_birth',coalesce(p.date_of_birth::text,''),
    'verified_phone_e164',case when u.phone_confirmed_at is not null then studioflow_android_private.normalize_phone_e164(u.phone) else null end,
    'phone_identity_conflict_count',c.n,
    'phone_identity_status',case when u.phone_confirmed_at is not null and studioflow_android_private.normalize_phone_e164(u.phone) is not null then 'verified' when c.n>0 then 'ambiguous' else 'unverified' end
  )
  from public.studioflow_android_profiles p join auth.users u on u.id=p.customer_id
  cross join lateral (select studioflow_android_private.customer_contact_overlap(p.customer_id,p.phone,p.whatsapp_number) n) c
  where p.customer_id=auth.uid();
$$;

CREATE OR REPLACE FUNCTION studioflow_android_private.profile()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := auth.uid();
  meta jsonb;
  dob date;
  raw_dob text;
  v_name text;
  v_phone text;
  v_whatsapp text;
  v_verified_phone text;
  v_existing_name text;
  v_shared_phone text;
  v_shared_whatsapp text;
  v_shared_photo text;
begin
  if uid is null then raise exception 'Sign in required' using errcode='42501'; end if;

  select
    u.raw_user_meta_data,
    case when u.phone_confirmed_at is not null
      then studioflow_android_private.normalize_phone_e164(u.phone)
      else null end,
    nullif(btrim(p.full_name), ''),
    coalesce(nullif(btrim(p.phone), ''), nullif(btrim(p.phone_number), '')),
    coalesce(nullif(btrim(p.whatsapp_number), ''), nullif(btrim(p.whatsapp), '')),
    p.date_of_birth,
    p.customer_avatar_path
  into
    meta, v_verified_phone, v_existing_name, v_shared_phone,
    v_shared_whatsapp, dob, v_shared_photo
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = uid;

  if not found then raise exception 'Sign in required'; end if;

  v_name := left(coalesce(v_existing_name,
    nullif(nullif(btrim(meta->>'full_name'), ''), 'null'),
    nullif(nullif(btrim(meta->>'name'), ''), 'null'), ''), 150);

  v_whatsapp := coalesce(
    v_shared_whatsapp,
    nullif(nullif(btrim(meta->>'whatsapp_number'), ''), 'null')
  );
  v_whatsapp := studioflow_android_private.normalize_phone_e164(v_whatsapp);
  if v_whatsapp is not null and left(v_whatsapp, 3) <> '+91' then
    v_whatsapp := null;
  end if;

  v_phone := left(coalesce(
    v_verified_phone,
    studioflow_android_private.normalize_phone_e164(v_shared_phone),
    nullif(nullif(btrim(v_shared_phone), ''), 'null'),
    studioflow_android_private.normalize_phone_e164(meta->>'phone'),
    nullif(nullif(btrim(meta->>'phone'), ''), 'null'),
    studioflow_android_private.normalize_phone_e164(meta->>'phone_number'),
    nullif(nullif(btrim(meta->>'phone_number'), ''), 'null'),
    v_whatsapp, ''
  ), 30);

  raw_dob := meta->>'date_of_birth';
  if dob is null and raw_dob ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    begin
      dob := raw_dob::date;
    exception when datetime_field_overflow or invalid_datetime_format then
      dob := null;
    end;
  end if;
  if dob < date '1900-01-01'
     or dob > (now() at time zone 'Asia/Kolkata')::date then
    dob := null;
  end if;

  if not exists(select 1 from public.studioflow_android_profiles where customer_id=uid) then
  begin
    insert into public.studioflow_android_profiles(customer_id,full_name,phone,whatsapp_number,date_of_birth,photo_path)
      values(uid,v_name,v_phone,v_whatsapp,dob,v_shared_photo)
      on conflict(customer_id) do nothing;
  exception when unique_violation then
    if sqlerrm not like 'This phone or WhatsApp number is already associated with another Nexora account%' then raise; end if;
    insert into public.studioflow_android_profiles(customer_id,full_name,phone,date_of_birth,photo_path)
      values(uid,v_name,'',dob,v_shared_photo)
      on conflict(customer_id) do nothing;
  end;
  end if;

  -- Backfill only missing fields for this exact Auth UID. Never overwrite saved
  -- values. Keep non-contact updates independent of guarded contact claims.
  update public.studioflow_android_profiles p
  set full_name = case when nullif(nullif(btrim(p.full_name), ''), 'null') is null then v_name else p.full_name end,
      date_of_birth = coalesce(p.date_of_birth, dob),
      photo_path = coalesce(p.photo_path, v_shared_photo)
  where p.customer_id = uid and (
    (nullif(nullif(btrim(p.full_name), ''), 'null') is null and v_name <> '')
    or (p.date_of_birth is null and dob is not null)
    or (p.photo_path is null and v_shared_photo is not null));

  -- A colliding unverified contact is not proof of ownership. Existing guard
  -- triggers decide each claim independently; catch only their known error.
  if nullif(v_phone, '') is not null then
    begin
      update public.studioflow_android_profiles p set phone = v_phone
      where p.customer_id = uid and nullif(nullif(btrim(p.phone), ''), 'null') is null;
    exception when unique_violation then
      if sqlerrm not like 'This phone or WhatsApp number is already associated with another Nexora account%' then raise; end if;
    end;
  end if;
  if v_whatsapp is not null then
    begin
      update public.studioflow_android_profiles p set whatsapp_number = v_whatsapp
      where p.customer_id = uid and nullif(nullif(btrim(p.whatsapp_number), ''), 'null') is null;
    exception when unique_violation then
      if sqlerrm not like 'This phone or WhatsApp number is already associated with another Nexora account%' then raise; end if;
    end;
  end if;
  return studioflow_android_private.own_customer_profile_result();
end;
$function$
;

notify pgrst, 'reload schema';
commit;
