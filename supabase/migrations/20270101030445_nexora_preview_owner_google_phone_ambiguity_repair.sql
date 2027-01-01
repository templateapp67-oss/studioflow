CREATE OR REPLACE FUNCTION public.nexora_registration_complete_owner(p_uid uuid, p_kind text, p_phone text, p_id uuid, p_proof text, p_name text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
declare v_normalized_phone text:=nexora_registration_private.activation_phone(p_phone); verified_email text;
begin
  if p_uid is null or v_normalized_phone is null or p_kind not in ('google','account')
    or p_name is null or length(btrim(p_name)) not between 2 and 150 then return false;end if;
  if not public.nexora_registration_intent_eligible(p_kind,p_uid::text,v_normalized_phone) then return false;end if;
  if p_kind='google' then
    select lower(btrim(u.email)) into verified_email from auth.users u
      where u.id=p_uid and u.email_confirmed_at is not null
      and exists(select 1 from auth.identities i where i.user_id=u.id and i.provider='google');
    if verified_email is null then return false;end if;
    perform nexora_registration_private.consume_activation(p_uid,'email',verified_email,v_normalized_phone,p_id,p_proof);
    update nexora_registration_private.activations as a set method='google' where a.user_id=p_uid;
  else
    perform nexora_registration_private.consume_activation(p_uid,'account',p_uid::text,v_normalized_phone,p_id,p_proof);
  end if;
  update public.profiles as p set whatsapp_number='+'||v_normalized_phone where p.id=p_uid;
  if not found then raise exception 'Owner profile unavailable' using errcode='42501';end if;
  return true;
end $function$;
