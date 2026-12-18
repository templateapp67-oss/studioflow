-- Keep the shared Auth/contact canonicalizer complete for Indian dialing
-- prefixes. In particular, 0091 must not become NULL before signup guards,
-- verified-phone guards, or customer claim refresh can compare it.
create or replace function studioflow_android_private.normalize_phone_e164(p_phone text)
returns text
language plpgsql
immutable
parallel safe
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

  if v_digits ~ '^0091[6-9][0-9]{9}$' then return '+91' || substr(v_digits, 5); end if;
  if v_digits ~ '^[6-9][0-9]{9}$' then return '+91' || v_digits; end if;
  if v_digits ~ '^91[6-9][0-9]{9}$' then return '+' || v_digits; end if;
  if v_digits ~ '^0[6-9][0-9]{9}$' then return '+91' || substr(v_digits, 2); end if;
  return null;
end;
$$;

-- Customer claims deliberately use the same canonical value, then restrict it
-- to Indian mobile numbers. This prevents the claim inventory and Auth guards
-- from disagreeing about any supported Indian spelling.
create or replace function studioflow_android_private.normalize_indian_phone(p_phone text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when phone_e164 ~ '^\+91[6-9][0-9]{9}$' then phone_e164
    else null
  end
  from (
    select studioflow_android_private.normalize_phone_e164(p_phone) as phone_e164
  ) normalized;
$$;

-- A read-recovery insert may need a minimal own row. It must not try to claim
-- contact data or run a cross-profile identity re-hydration as a side effect.
create or replace function studioflow_android_private.sync_customer_profile_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('studioflow.customer_profile_minimal_write', true), '') = 'yes' then
    return new;
  end if;
  perform studioflow_android_private.sync_customer_identity(new.customer_id);
  return new;
end;
$$;

-- Contact-claim refresh is required only when a contact actually changes.
-- Name, DOB and avatar are propagated by the separate delta-aware shared
-- profile sync trigger and must not re-run phone ownership checks.
drop trigger if exists studioflow_customer_profile_identity_update on public.studioflow_android_profiles;
create trigger studioflow_customer_profile_identity_update
after update of phone, whatsapp_number
on public.studioflow_android_profiles
for each row execute function studioflow_android_private.sync_customer_profile_trigger();

create or replace function studioflow_android_private.ensure_customer_profile_shell()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;

  perform set_config('studioflow.customer_profile_minimal_write', 'yes', true);
  insert into public.studioflow_android_profiles(customer_id, full_name)
  values (auth.uid(), '')
  on conflict (customer_id) do nothing;
  perform set_config('studioflow.customer_profile_minimal_write', 'no', true);
end;
$$;

create or replace function studioflow_android_private.update_customer_non_contact_details(
  p_name text,
  p_birth_date date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if p_name is null or length(btrim(p_name)) not between 2 and 150 then
    raise exception 'Enter a valid name';
  end if;
  if p_birth_date is null
     or p_birth_date < date '1900-01-01'
     or p_birth_date > (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Enter a valid date of birth';
  end if;

  perform studioflow_android_private.ensure_customer_profile_shell();

  update public.studioflow_android_profiles
  set full_name = btrim(p_name),
      date_of_birth = p_birth_date,
      updated_at = now()
  where customer_id = auth.uid()
    and (
      full_name is distinct from btrim(p_name)
      or date_of_birth is distinct from p_birth_date
    );
end;
$$;

create or replace function studioflow_android_private.update_customer_contact_details(
  p_phone text,
  p_whatsapp text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current_phone text;
  v_current_whatsapp text;
  v_next_phone text;
  v_next_whatsapp text;
  v_current_phone_e164 text;
  v_next_phone_e164 text;
  v_current_whatsapp_e164 text;
  v_next_whatsapp_e164 text;
begin
  if auth.uid() is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if p_phone is null or length(btrim(p_phone)) > 30 then
    raise exception 'Enter a valid contact phone';
  end if;
  if p_whatsapp is null or length(btrim(p_whatsapp)) > 30 then
    raise exception 'Enter a valid WhatsApp number';
  end if;
  v_next_whatsapp_e164 := studioflow_android_private.normalize_indian_phone(btrim(p_whatsapp));
  if v_next_whatsapp_e164 is null then
    raise exception 'Enter a valid +91 WhatsApp number';
  end if;

  perform studioflow_android_private.ensure_customer_profile_shell();

  select phone, whatsapp_number
  into v_current_phone, v_current_whatsapp
  from public.studioflow_android_profiles
  where customer_id = auth.uid();

  v_current_phone_e164 := studioflow_android_private.normalize_phone_e164(v_current_phone);
  v_next_phone_e164 := studioflow_android_private.normalize_phone_e164(btrim(p_phone));
  v_current_whatsapp_e164 := studioflow_android_private.normalize_indian_phone(v_current_whatsapp);
  v_next_whatsapp_e164 := studioflow_android_private.normalize_indian_phone(btrim(p_whatsapp));

  -- Formatting-only edits keep the original stored representation and do not
  -- re-trigger a duplicate-contact guard for the same canonical number.
  v_next_phone := case
    when v_current_phone_e164 is not null and v_current_phone_e164 = v_next_phone_e164
      then v_current_phone
    else btrim(p_phone)
  end;
  v_next_whatsapp := case
    when v_current_whatsapp_e164 is not null and v_current_whatsapp_e164 = v_next_whatsapp_e164
      then v_current_whatsapp
    else btrim(p_whatsapp)
  end;

  if v_next_phone is distinct from v_current_phone
     or v_next_whatsapp is distinct from v_current_whatsapp then
    update public.studioflow_android_profiles
    set phone = v_next_phone,
        whatsapp_number = v_next_whatsapp,
        updated_at = now()
    where customer_id = auth.uid();
  end if;
end;
$$;

-- Backwards-compatible RPC: old clients still submit all fields together.
create or replace function studioflow_android_private.update_customer_details(
  p_name text,
  p_phone text,
  p_whatsapp text,
  p_birth_date date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform studioflow_android_private.update_customer_non_contact_details(p_name, p_birth_date);
  perform studioflow_android_private.update_customer_contact_details(p_phone, p_whatsapp);
end;
$$;

create or replace function public.studioflow_customer_update_non_contact_details(
  p_name text,
  p_birth_date date
)
returns void
language sql
security invoker
set search_path = ''
as $$ select studioflow_android_private.update_customer_non_contact_details(p_name, p_birth_date) $$;

create or replace function public.studioflow_customer_update_contact_details(
  p_phone text,
  p_whatsapp text
)
returns void
language sql
security invoker
set search_path = ''
as $$ select studioflow_android_private.update_customer_contact_details(p_phone, p_whatsapp) $$;

create or replace function public.studioflow_customer_update_details(
  p_name text,
  p_phone text,
  p_whatsapp text,
  p_birth_date date
)
returns void
language sql
security invoker
set search_path = ''
as $$ select studioflow_android_private.update_customer_details(p_name, p_phone, p_whatsapp, p_birth_date) $$;

revoke all on function studioflow_android_private.ensure_customer_profile_shell() from public, anon, authenticated;
revoke all on function studioflow_android_private.update_customer_non_contact_details(text, date) from public, anon, authenticated;
revoke all on function studioflow_android_private.update_customer_contact_details(text, text) from public, anon, authenticated;
revoke all on function studioflow_android_private.update_customer_details(text, text, text, date) from public, anon, authenticated;
revoke all on function public.studioflow_customer_update_non_contact_details(text, date) from public, anon, authenticated;
revoke all on function public.studioflow_customer_update_contact_details(text, text) from public, anon, authenticated;
revoke all on function public.studioflow_customer_update_details(text, text, text, date) from public, anon, authenticated;

grant execute on function studioflow_android_private.update_customer_non_contact_details(text, date) to authenticated, service_role;
grant execute on function studioflow_android_private.update_customer_contact_details(text, text) to authenticated, service_role;
grant execute on function studioflow_android_private.update_customer_details(text, text, text, date) to authenticated, service_role;
grant execute on function public.studioflow_customer_update_non_contact_details(text, date) to authenticated, service_role;
grant execute on function public.studioflow_customer_update_contact_details(text, text) to authenticated, service_role;
grant execute on function public.studioflow_customer_update_details(text, text, text, date) to authenticated, service_role;

-- Rebuild only the derived, per-customer contact claims and ambiguity count.
-- No Auth user, account owner, booking, points balance or contact value is
-- transferred, rewritten or merged.
do $$
declare
  v_customer_id uuid;
begin
  for v_customer_id in
    select customer_id
    from public.studioflow_android_profiles
    order by customer_id
  loop
    perform studioflow_android_private.refresh_customer_phone_claims(v_customer_id);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
commit;
