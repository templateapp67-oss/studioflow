-- Complete a first-time authenticated Google identity by consuming the same
-- phone-bound WhatsApp proof verified before OAuth. Never trust client email
-- or mark an unverified email as confirmed.
create or replace function public.nexora_registration_complete_google_phone(
  p_uid uuid,p_phone text,p_id uuid,p_proof text,p_name text,p_birth_date date
) returns boolean language plpgsql security definer set search_path='' as $$
declare phone text:=nexora_registration_private.activation_phone(p_phone);
begin
  if p_uid is null or phone is null or p_name is null or
    length(btrim(p_name)) not between 2 and 150 or p_birth_date is null or
    p_birth_date<date '1900-01-01' or p_birth_date>(now() at time zone 'Asia/Kolkata')::date then return false;end if;
  if not public.nexora_registration_intent_eligible('google',p_uid::text,phone) then return false;end if;
  perform nexora_registration_private.consume_activation(p_uid,'phone',phone,phone,p_id,p_proof);
  update nexora_registration_private.activations set method='google' where user_id=p_uid;
  insert into public.studioflow_android_profiles(customer_id,full_name,phone,whatsapp_number,date_of_birth)
    values(p_uid,btrim(p_name),'+'||phone,'+'||phone,p_birth_date);
  return true;
end $$;
revoke all on function public.nexora_registration_complete_google_phone(uuid,text,uuid,text,text,date) from public,anon,authenticated,service_role;
grant execute on function public.nexora_registration_complete_google_phone(uuid,text,uuid,text,text,date) to service_role;

-- A caller carrying a registration proof must fail closed even if the rollout
-- is disabled between the service eligibility check and Auth user insertion.
create or replace function nexora_registration_private.guard_auth_signup()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  meta jsonb:=coalesce(new.raw_user_meta_data,'{}'::jsonb);
  id_text text:=meta->>'nexora_registration_challenge_id';
  proof text:=meta->>'nexora_registration_proof';
  phone text;
  method text;
  subject text;
begin
  new.raw_user_meta_data:=meta-'nexora_registration_challenge_id'-'nexora_registration_proof';
  if not exists(select 1 from nexora_registration_private.rollout where singleton and enabled) then
    if id_text is not null or proof is not null then
      raise exception 'Registration verification unavailable' using errcode='42501';
    end if;
    return new;
  end if;
  if (meta ? 'customer_referral_code' or (meta->>'source'='studioflow' and meta->>'role'='customer')
      or id_text is not null or proof is not null) is not true then return new;end if;
  if id_text is null or id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Verify your WhatsApp number before registration' using errcode='42501';
  end if;
  phone:=nexora_registration_private.activation_phone(meta->>'whatsapp_number');
  if nullif(btrim(new.email),'') is not null then
    method:='email';subject:=lower(btrim(new.email));
  else
    method:='phone';subject:=nexora_registration_private.activation_phone(new.phone);
    if phone is distinct from subject then raise exception 'Verify your WhatsApp number before registration' using errcode='42501';end if;
  end if;
  perform nexora_registration_private.consume_activation(new.id,method,subject,phone,id_text::uuid,proof);
  return new;
end $$;
revoke all on function nexora_registration_private.guard_auth_signup() from public,anon,authenticated,service_role;
