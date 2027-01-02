-- Executed *inside* the same transaction as every canonical migration,
-- immediately before the genuine history record and COMMIT. Managed
-- extension tables are NOT altered. PostgreSQL background workers cannot
-- see uncommitted rows, and pg_net sends only after transaction commit.
-- https://supabase.com/docs/guides/database/extensions/pg_net
-- https://supabase.com/kb/troubleshooting/pgcron-debugging-guide-n1KTaz
do $isolation$
declare j record; p record;
begin
  if exists(select 1 from auth.users) then raise exception 'Preview Auth is not empty'; end if;
  if exists(select 1 from pg_extension where extname in ('http','dblink','postgres_fdw','file_fdw','plpython3u','plperlu')) then
    raise exception 'Unexpected synchronous external-access extension in Preview';
  end if;
  if not exists(select from pg_extension where extname='pg_cron') or
     not exists(select from pg_extension where extname='pg_net') then
    raise exception 'Preview isolation extensions unavailable';
  end if;
  if exists(select 1 from net.http_request_queue) then raise exception 'PREVIEW_OUTBOUND_HTTP_BLOCKED'; end if;
  for j in select jobid,username from cron.job where active loop
    if j.username<>current_user then raise exception 'Unexpected cron job owner'; end if;
    perform cron.alter_job(j.jobid,active:=false);
  end loop;
  if exists(select 1 from cron.job where active) then raise exception 'Preview cron isolation failed'; end if;
  -- The reviewed worker functions are not registration functions. Keep them
  -- inaccessible to app/edge roles in this dedicated OTP Preview, including
  -- after replay. Do not edit their canonical bodies or grant new access.
  for p in
    select f.oid,n.nspname,f.proname,pg_get_function_identity_arguments(f.oid) args
      from pg_proc f join pg_namespace n on n.oid=f.pronamespace
      where n.nspname not in ('pg_catalog','information_schema','net','cron','extensions')
        and f.prosrc ~* 'net[[:space:]]*\.[[:space:]]*http_(post|get|delete|put|patch)'
  loop
    if (p.nspname||'.'||p.proname) not in (
      'studioflow_private.dispatch_payment_worker',
      'nexora_jobs_private.dispatch_push',
      'studioflow_private.dispatch_customer_features',
      'nexora_food_private.schedule_workers',
      'studioflow_private.dispatch_email_retry',
      'studioflow_commercial.dispatch_subscription_webhook_worker',
      'studioflow_commercial.verify_subscription_webhook_worker_token',
      'studioflow_private.dispatch_booking_whatsapp_reminders',
      'studioflow_private.dispatch_retention_worker',
      'nexora_welcome_private.dispatch'
    ) then raise exception 'Unreviewed outbound routine in Preview: %',p.proname; end if;
    if exists(select from pg_trigger where tgfoid=p.oid and not tgisinternal) then raise exception 'Outbound routine is a trigger'; end if;
    execute format('revoke all on function %I.%I(%s) from public,anon,authenticated,service_role',p.nspname,p.proname,p.args);
    if has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute') or
       has_function_privilege('service_role',p.oid,'execute') then raise exception 'Preview outbound routine remains callable'; end if;
  end loop;
end $isolation$;
