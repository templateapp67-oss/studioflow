begin;

-- The first unified-identity migration snapshots pre-existing shared phone
-- contacts in phone_identity_conflicts. These records are legacy contact data,
-- not proof that two users are the same person. Customer profile hydration
-- must preserve/read those existing rows without treating them as a new claim.
--
-- The exception is deliberately scoped to:
--   1. the exact normalized phone recorded in the conflict inventory; and
--   2. an Auth user ID listed in that inventory for that exact phone.
-- New users and newly introduced numbers continue to be rejected by the guards.
-- Verified Auth phone linking remains strict in guard_verified_phone_identity().

create or replace function studioflow_android_private.guard_customer_contact_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_phone text;
  v_whatsapp text;
begin
  if tg_op = 'INSERT' then
    v_phone := studioflow_android_private.normalize_phone_e164(new.phone);
    v_whatsapp := studioflow_android_private.normalize_phone_e164(new.whatsapp_number);
  else
    v_phone := case when new.phone is distinct from old.phone
      then studioflow_android_private.normalize_phone_e164(new.phone) end;
    v_whatsapp := case when new.whatsapp_number is distinct from old.whatsapp_number
      then studioflow_android_private.normalize_phone_e164(new.whatsapp_number) end;
  end if;

  if v_phone is null and v_whatsapp is null then
    return new;
  end if;

  -- Keep the same deterministic lock order used by the Auth-phone guard.
  if v_phone is not null and v_whatsapp is not null then
    if v_phone <= v_whatsapp then
      perform pg_advisory_xact_lock(hashtextextended(v_phone, 20261214));
      if v_whatsapp <> v_phone then
        perform pg_advisory_xact_lock(hashtextextended(v_whatsapp, 20261214));
      end if;
    else
      perform pg_advisory_xact_lock(hashtextextended(v_whatsapp, 20261214));
      perform pg_advisory_xact_lock(hashtextextended(v_phone, 20261214));
    end if;
  elsif v_phone is not null then
    perform pg_advisory_xact_lock(hashtextextended(v_phone, 20261214));
  else
    perform pg_advisory_xact_lock(hashtextextended(v_whatsapp, 20261214));
  end if;

  -- Only a collision that was inventoried before this migration can pass.
  -- Membership is checked against the same customer_id; another account
  -- cannot borrow the exception by choosing a number from the inventory.
  if exists (
    with requested(phone_e164) as (
      select v_phone where v_phone is not null
      union
      select v_whatsapp where v_whatsapp is not null
    )
    select 1
    from requested r
    where not exists (
      select 1
      from studioflow_android_private.phone_identity_conflicts legacy
      where legacy.phone_e164 = r.phone_e164
        and new.customer_id = any(legacy.customer_ids)
    )
    and (
      exists (
        select 1
        from public.studioflow_android_profiles ap
        where ap.customer_id <> new.customer_id
          and (
            studioflow_android_private.normalize_phone_e164(ap.phone) = r.phone_e164
            or studioflow_android_private.normalize_phone_e164(ap.whatsapp_number) = r.phone_e164
          )
      )
      or exists (
        select 1
        from public.profiles p
        where p.id <> new.customer_id
          and (
            studioflow_android_private.normalize_phone_e164(p.phone) = r.phone_e164
            or studioflow_android_private.normalize_phone_e164(p.phone_number) = r.phone_e164
            or studioflow_android_private.normalize_phone_e164(p.whatsapp) = r.phone_e164
            or studioflow_android_private.normalize_phone_e164(p.whatsapp_number) = r.phone_e164
          )
      )
      or exists (
        select 1
        from auth.users u
        where u.id <> new.customer_id
          and (
            studioflow_android_private.normalize_phone_e164(u.phone) = r.phone_e164
            or studioflow_android_private.normalize_phone_e164(u.raw_user_meta_data->>'phone') = r.phone_e164
            or studioflow_android_private.normalize_phone_e164(u.raw_user_meta_data->>'phone_number') = r.phone_e164
            or studioflow_android_private.normalize_phone_e164(u.raw_user_meta_data->>'whatsapp_number') = r.phone_e164
          )
      )
    )
  ) then
    raise exception 'This phone or WhatsApp number is already associated with another Nexora account. Sign in to the original account and verify the number there; ambiguous legacy contacts require review.'
      using errcode = '23505';
  end if;

  return new;
end;
$function$;

revoke all on function studioflow_android_private.guard_customer_contact_identity() from public, anon, authenticated;

create or replace function studioflow_android_private.guard_shared_profile_contact_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_contacts text[] := array[]::text[];
  v_contact text;
begin
  if tg_op = 'INSERT' then
    v_contacts := array[
      studioflow_android_private.normalize_phone_e164(new.phone),
      studioflow_android_private.normalize_phone_e164(new.phone_number),
      studioflow_android_private.normalize_phone_e164(new.whatsapp),
      studioflow_android_private.normalize_phone_e164(new.whatsapp_number)
    ];
  else
    if new.phone is distinct from old.phone then
      v_contacts := array_append(v_contacts, studioflow_android_private.normalize_phone_e164(new.phone));
    end if;
    if new.phone_number is distinct from old.phone_number then
      v_contacts := array_append(v_contacts, studioflow_android_private.normalize_phone_e164(new.phone_number));
    end if;
    if new.whatsapp is distinct from old.whatsapp then
      v_contacts := array_append(v_contacts, studioflow_android_private.normalize_phone_e164(new.whatsapp));
    end if;
    if new.whatsapp_number is distinct from old.whatsapp_number then
      v_contacts := array_append(v_contacts, studioflow_android_private.normalize_phone_e164(new.whatsapp_number));
    end if;
  end if;

  for v_contact in
    select distinct value
    from unnest(v_contacts) as contacts(value)
    where value is not null
    order by value
  loop
    perform pg_advisory_xact_lock(hashtextextended(v_contact, 20261214));

    -- Preserve only the pre-migration value belonging to this same Auth ID.
    -- The Auth verified-phone guard is intentionally not changed by this
    -- exception, so legacy contacts still cannot become login identities.
    if exists (
      select 1
      from studioflow_android_private.phone_identity_conflicts legacy
      where legacy.phone_e164 = v_contact
        and new.id = any(legacy.customer_ids)
    ) then
      continue;
    end if;

    if exists (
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
    ) or exists (
      select 1
      from auth.users u
      where u.id <> new.id
        and (
          studioflow_android_private.normalize_phone_e164(u.phone) = v_contact
          or studioflow_android_private.normalize_phone_e164(u.raw_user_meta_data->>'phone') = v_contact
          or studioflow_android_private.normalize_phone_e164(u.raw_user_meta_data->>'phone_number') = v_contact
          or studioflow_android_private.normalize_phone_e164(u.raw_user_meta_data->>'whatsapp_number') = v_contact
        )
    ) then
      raise exception 'This phone or WhatsApp number is already associated with another Nexora account. Sign in to the original account and verify the number there; ambiguous legacy contacts require review.'
        using errcode = '23505';
    end if;
  end loop;

  return new;
end;
$function$;

revoke all on function studioflow_android_private.guard_shared_profile_contact_identity() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
