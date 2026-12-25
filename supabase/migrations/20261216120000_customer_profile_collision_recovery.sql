begin;

-- Align the contact guard with the existing 0091 Indian-number normalizer.
create or replace function studioflow_android_private.normalize_phone_e164(p_phone text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_input text := btrim(coalesce(p_phone, ''));
  v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
begin
  if v_input = '' then return null; end if;

  if left(v_input, 1) = '+' then
    if v_digits ~ '^91[6-9][0-9]{9}$' then return '+' || v_digits; end if;
    if left(v_digits, 2) <> '91' and v_digits ~ '^[1-9][0-9]{7,14}$' then return '+' || v_digits; end if;
    return null;
  end if;
  if v_digits ~ '^0091[6-9][0-9]{9}$' then return '+' || substr(v_digits, 3); end if;
  if v_digits ~ '^[6-9][0-9]{9}$' then return '+91' || v_digits; end if;
  if v_digits ~ '^91[6-9][0-9]{9}$' then return '+' || v_digits; end if;
  if v_digits ~ '^0[6-9][0-9]{9}$' then return '+91' || substr(v_digits, 2); end if;
  return null;
end;
$$;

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

  -- A profile read must not re-claim contacts on every invocation. In
  -- particular BEFORE INSERT triggers run even when an upsert conflicts.
  if not exists (select 1 from public.studioflow_android_profiles where customer_id = uid) then
    begin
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
    exception when unique_violation then
      -- Only the explicit legacy-contact guard is recoverable. Other unique
      -- violations (including those raised by downstream triggers) must surface.
      if sqlerrm not like 'This phone or WhatsApp number is already associated with another Nexora account.%' then
        raise;
      end if;
      -- Do not copy, link or authenticate with the disputed contact. The
      -- account remains keyed solely by auth.uid(). A concurrent creator wins.
      insert into public.studioflow_android_profiles (customer_id, full_name, phone, date_of_birth, photo_path)
      values (uid, v_name, '', dob, v_shared_photo)
      on conflict (customer_id) do nothing;
      update public.studioflow_android_profiles
      set phone_identity_status = 'ambiguous', phone_identity_conflict_count = greatest(phone_identity_conflict_count, 1)
      where customer_id = uid and coalesce(phone, '') = '' and whatsapp_number is null;
    end;
  end if;

  return (
    select (to_jsonb(p) - 'referred_by') || jsonb_build_object(
      'full_name', coalesce(nullif(p.full_name, 'null'), ''),
      'phone', coalesce(nullif(p.phone, 'null'), ''),
      'whatsapp_number', coalesce(nullif(p.whatsapp_number, 'null'), ''),
      'date_of_birth', coalesce(p.date_of_birth::text, '')
    )
    from public.studioflow_android_profiles p
    where p.customer_id = uid
  );
end;
$$;

notify pgrst, 'reload schema';
commit;
