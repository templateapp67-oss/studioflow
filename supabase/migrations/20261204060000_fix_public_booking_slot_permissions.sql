-- Bind the existing read-only slot helpers when the wrappers are defined.
-- The wrappers still run as the caller and require the existing helper EXECUTE
-- privileges. Guest requests do not need USAGE on studioflow_private.
create or replace function public.studioflow_available_slots(
  p_slug text, p_service_id text, p_date date, p_stylist_id text
) returns jsonb
language sql stable security invoker set search_path = ''
return studioflow_private.availability(p_slug, p_service_id, p_date, p_stylist_id);

create or replace function public.studioflow_branch_available_slots(
  p_slug text, p_service_id text, p_date date, p_stylist text, p_branch uuid
) returns jsonb
language sql stable security invoker set search_path = ''
return studioflow_private.branch_slots(p_slug, jsonb_build_array(p_service_id), p_date, p_stylist, p_branch);

create or replace function public.studioflow_branch_android_slots(
  p_slug text, p_services jsonb, p_date date, p_stylist text, p_branch uuid
) returns jsonb
language sql stable security invoker set search_path = ''
return (
  select coalesce(jsonb_agg(slot order by slot->>'time'), '[]'::jsonb)
  from jsonb_array_elements(studioflow_private.branch_slots(p_slug, p_services, p_date, p_stylist, p_branch)) slot
  where coalesce((slot->>'available')::boolean, false)
);
