begin;

-- Return only the signed-in caller's count of current contact values that
-- appear in the private legacy conflict inventory. Do not project conflict
-- phone numbers or other Auth IDs through the Customer App profile RPC.
-- This is an additive JSON field; it does not add a table column or change
-- the public studioflow_android_profile() RPC signature.
create or replace function studioflow_android_private.profile()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
  if uid is null then raise exception 'Sign in required'; end if;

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

  insert into public.studioflow_android_profiles as p (
    customer_id, full_name, phone, whatsapp_number, date_of_birth, photo_path
  ) values (uid, v_name, v_phone, v_whatsapp, dob, v_shared_photo)
  on conflict (customer_id) do update set
    full_name = coalesce(nullif(nullif(btrim(p.full_name), ''), 'null'), excluded.full_name),
    phone = case when v_verified_phone is not null then v_verified_phone
      else coalesce(nullif(nullif(btrim(p.phone), ''), 'null'), nullif(excluded.phone, ''),
        nullif(nullif(btrim(p.whatsapp_number), ''), 'null'), '') end,
    whatsapp_number = coalesce(nullif(nullif(btrim(p.whatsapp_number), ''), 'null'), excluded.whatsapp_number),
    date_of_birth = coalesce(p.date_of_birth, excluded.date_of_birth),
    photo_path = coalesce(p.photo_path, excluded.photo_path);

  return (
    select (to_jsonb(p) - 'referred_by') || jsonb_build_object(
      'full_name', coalesce(nullif(p.full_name, 'null'), ''),
      'phone', coalesce(nullif(p.phone, 'null'), ''),
      'whatsapp_number', coalesce(nullif(p.whatsapp_number, 'null'), ''),
      'date_of_birth', coalesce(p.date_of_birth::text, ''),
      'phone_identity_conflict_count', coalesce((
        select count(distinct linked.customer_id)::integer
        from studioflow_android_private.phone_identity_conflicts legacy
        cross join lateral unnest(legacy.customer_ids) as linked(customer_id)
        where uid = any(legacy.customer_ids)
          and legacy.phone_e164 in (
            studioflow_android_private.normalize_phone_e164(p.phone),
            studioflow_android_private.normalize_phone_e164(p.whatsapp_number)
          )
          and linked.customer_id <> uid
      ), 0)
    )
    from public.studioflow_android_profiles p
    where p.customer_id = uid
  );
end;
$$;

revoke all on function studioflow_android_private.profile() from public, anon, authenticated;
grant execute on function studioflow_android_private.profile() to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
