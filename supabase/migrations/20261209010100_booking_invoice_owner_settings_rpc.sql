begin;

create or replace function studioflow_commercial.get_booking_invoice_owner_settings(p_owner_id uuid)
returns jsonb
language plpgsql stable security definer set search_path to ''
as $function$
declare v_draft jsonb; v_profile jsonb; v_settings jsonb;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'SERVICE_ROLE_REQUIRED' using errcode = '42501';
  end if;
  select draft into v_draft from public.studioflow_accounts where user_id=p_owner_id;
  select to_jsonb(b)-'owner_id' into v_profile
    from studioflow_commercial.billing_profiles b where b.owner_id=p_owner_id;
  select to_jsonb(s)-'owner_id' into v_settings
    from studioflow_commercial.booking_invoice_settings s where s.owner_id=p_owner_id;
  return jsonb_build_object(
    'workspace_draft',coalesce(v_draft,'{}'::jsonb),
    'billing_profile',v_profile,
    'invoice_settings',v_settings
  );
end;
$function$;

create or replace function public.studioflow_get_booking_invoice_settings(p_owner_id uuid)
returns jsonb language sql security invoker set search_path to ''
as $function$ select studioflow_commercial.get_booking_invoice_owner_settings(p_owner_id) $function$;

revoke all on function studioflow_commercial.get_booking_invoice_owner_settings(uuid) from public,anon,authenticated,service_role;
grant execute on function studioflow_commercial.get_booking_invoice_owner_settings(uuid) to service_role;
revoke all on function public.studioflow_get_booking_invoice_settings(uuid) from public,anon,authenticated;
grant execute on function public.studioflow_get_booking_invoice_settings(uuid) to service_role;

commit;
