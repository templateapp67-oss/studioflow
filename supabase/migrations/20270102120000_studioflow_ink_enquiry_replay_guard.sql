-- Add replay protection without replacing the live submit_ink_enquiry RPC
-- or its validation, published-site checks, and existing rate-limit controls.
-- Protect both RPC and direct inserts; serialize matching replays.
begin;

create or replace function studioflow_ink_private.enforce_enquiry_replay_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_digits text := pg_catalog.regexp_replace(coalesce(new.phone,''),'[^0-9]','','g');
  v_message text := pg_catalog.btrim(coalesce(new.message,''));
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    pg_catalog.jsonb_build_array(new.site_id, v_digits, v_message)::text, 13));
  if exists (
    select 1 from public.ink_enquiries e
    where e.site_id=new.site_id
      and e.created_at>pg_catalog.statement_timestamp()-interval '5 minutes'
      and pg_catalog.regexp_replace(coalesce(e.phone,''),'[^0-9]','','g')=v_digits
      and pg_catalog.btrim(coalesce(e.message,''))=v_message
  ) then
    raise exception 'Enquiry already received' using errcode='22023';
  end if;
  return new;
end;
$function$;

revoke all on function studioflow_ink_private.enforce_enquiry_replay_guard() from public, anon, authenticated;
drop trigger if exists ink_enquiries_enforce_replay_guard on public.ink_enquiries;
create trigger ink_enquiries_enforce_replay_guard
before insert on public.ink_enquiries
for each row execute function studioflow_ink_private.enforce_enquiry_replay_guard();

commit;
