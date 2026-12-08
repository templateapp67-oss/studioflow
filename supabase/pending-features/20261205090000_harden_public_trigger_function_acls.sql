-- Forward-only hardening for two trigger functions. No tables, triggers, RLS policies or booking RPCs are changed.
begin;
revoke execute on function public.sync_owner_template_catalogue() from public, anon;
grant execute on function public.sync_owner_template_catalogue() to authenticated, service_role;
revoke execute on function public.check_max_salon_social_videos() from public, anon;
grant execute on function public.check_max_salon_social_videos() to authenticated, service_role;
alter function public.check_max_salon_social_videos() set search_path = '';
do $$
begin
 if has_function_privilege('anon','public.sync_owner_template_catalogue()','EXECUTE') then raise exception 'Anon sync execution must be denied'; end if;
 if not has_function_privilege('authenticated','public.sync_owner_template_catalogue()','EXECUTE') or not has_function_privilege('service_role','public.sync_owner_template_catalogue()','EXECUTE') then raise exception 'Trusted sync execution must remain'; end if;
 if has_function_privilege('anon','public.check_max_salon_social_videos()','EXECUTE') then raise exception 'Anon trigger execution must be denied'; end if;
 if not has_function_privilege('authenticated','public.check_max_salon_social_videos()','EXECUTE') or not has_function_privilege('service_role','public.check_max_salon_social_videos()','EXECUTE') then raise exception 'Trusted trigger execution must remain'; end if;
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='check_max_salon_social_videos' and p.proconfig @> array['search_path=""']) then raise exception 'Trigger search_path must be empty'; end if;
end $$;
commit;
