-- Dedicated Preview-only infrastructure; never a tracked application migration.
-- Disable all scheduled work and reject every pg_net request before replaying
-- historic migrations, some of which contain production-origin HTTP routes.
begin;
do $$ begin
  if exists (select 1 from auth.users) then
    raise exception 'Preview initialization requires an empty Auth database';
  end if;
end $$;
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create schema if not exists studioflow_preview_isolation;
revoke all on schema studioflow_preview_isolation from public, anon, authenticated, service_role;
do $$ begin
  if exists (select 1 from cron.job where active) then
    raise exception 'Preview has active scheduled jobs; initialization stopped';
  end if;
  if exists (select 1 from net.http_request_queue) then
    raise exception 'Preview has queued HTTP requests; initialization stopped';
  end if;
end $$;
create or replace function studioflow_preview_isolation.disable_cron()
returns trigger language plpgsql set search_path='' as $$
begin
  new.active := false;
  return new;
end $$;
create or replace function studioflow_preview_isolation.block_http()
returns trigger language plpgsql set search_path='' as $$
begin
  raise exception 'PREVIEW_OUTBOUND_HTTP_BLOCKED' using errcode='42501';
end $$;
revoke all on function studioflow_preview_isolation.disable_cron() from public, anon, authenticated, service_role;
revoke all on function studioflow_preview_isolation.block_http() from public, anon, authenticated, service_role;
drop trigger if exists studioflow_preview_disable_cron on cron.job;
create trigger studioflow_preview_disable_cron before insert or update on cron.job
for each row execute function studioflow_preview_isolation.disable_cron();
drop trigger if exists studioflow_preview_block_http on net.http_request_queue;
create trigger studioflow_preview_block_http before insert or update on net.http_request_queue
for each row execute function studioflow_preview_isolation.block_http();
-- Verify the pg_cron and pg_net entry points themselves, not just trigger names.
-- Any mismatch aborts the enclosing transaction; no net request can be committed.
do $test$
declare jid bigint;
begin
  jid := cron.schedule('studioflow-preview-isolation-test', '* * * * *', 'select 1');
  if not exists (select 1 from cron.job where jobid=jid and not active) then
    raise exception 'Preview cron isolation failed';
  end if;
  perform cron.unschedule(jid);
  begin
    perform net.http_post(url:='https://example.invalid/preview-isolation');
    raise exception 'Preview outbound HTTP guard failed';
  exception when insufficient_privilege then
    if sqlerrm <> 'PREVIEW_OUTBOUND_HTTP_BLOCKED' then raise; end if;
  end;
end $test$;
commit;
