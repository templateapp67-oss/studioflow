-- Keep authenticated salon/catalogue operations at the production CRUD boundary.
-- Do not grant TRUNCATE, TRIGGER or REFERENCES to browser-authenticated users.
begin;

revoke all on table public.salons from public, anon, authenticated, service_role;
grant select on table public.salons to anon;
grant select, insert, update, delete on table public.salons to authenticated;
grant all on table public.salons to service_role;

revoke all on table public.services from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.services to authenticated;
grant all on table public.services to service_role;

commit;
