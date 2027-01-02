-- First-time Google sign-up reuses its verified pre-OAuth email/WhatsApp
-- challenge. The verified Google email comes from Auth, not the browser.
create or replace function public.nexora_registration_complete_google_preverified(
  p_uid uuid,p_phone text,p_id uuid,p_proof text,p_name text,p_birth_date date
) returns boolean language plpgsql security definer set search_path='' as $$
declare phone text:=nexora_registration_private.activation_phone(p_phone);
  verified_email text;
begin
  if p_uid is null or phone is null or p_name is null or
    length(btrim(p_name)) not between 2 and 150 or p_birth_date is null or
    p_birth_date<date '1900-01-01' or p_birth_date>(now() at time zone 'Asia/Kolkata')::date then return false;end if;
  if not public.nexora_registration_intent_eligible('google',p_uid::text,phone) then return false;end if;
  select lower(btrim(u.email)) into verified_email from auth.users u
    where u.id=p_uid and u.email_confirmed_at is not null
    and exists(select 1 from auth.identities i where i.user_id=u.id and i.provider='google');
  if verified_email is null or verified_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then return false;end if;
  perform nexora_registration_private.consume_activation(p_uid,'email',verified_email,phone,p_id,p_proof);
  update nexora_registration_private.activations set method='google' where user_id=p_uid;
  insert into public.studioflow_android_profiles(customer_id,full_name,phone,whatsapp_number,date_of_birth)
    values(p_uid,btrim(p_name),'+'||phone,'+'||phone,p_birth_date);
  return true;
end $$;
revoke all on function public.nexora_registration_complete_google_preverified(uuid,text,uuid,text,text,date) from public,anon,authenticated,service_role;
grant execute on function public.nexora_registration_complete_google_preverified(uuid,text,uuid,text,text,date) to service_role;
