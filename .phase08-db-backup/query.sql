select jsonb_pretty(jsonb_build_object(
  'capturedAt', now(),
  'migrationLedger', jsonb_build_object(
    'count', (select count(*) from supabase_migrations.schema_migrations),
    'latest', (select max(version) from supabase_migrations.schema_migrations),
    'recent', (select jsonb_agg(to_jsonb(x) order by x.version desc) from (select version,name from supabase_migrations.schema_migrations order by version desc limit 12) x),
    'phase08Presence', (select jsonb_object_agg(version, present) from (values
      ('20261209020000'),('20261209020100'),('20261209020200')
    ) v(version) cross join lateral (select exists(select 1 from supabase_migrations.schema_migrations m where m.version=v.version) present) p)
  ),
  'functions', (select jsonb_agg(to_jsonb(x) order by x.identity) from (
    select p.oid::regprocedure::text as identity, n.nspname as schema, p.proname as name,
           pg_get_functiondef(p.oid) as definition, pg_get_userbyid(p.proowner) as owner,
           p.proacl::text as acl, p.prosecdef as security_definer, p.proconfig as config
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
     where (n.nspname='public' and p.proname in (
       'studioflow_update_booking','studioflow_branch_book','studioflow_branch_android_book',
       'studioflow_android_reschedule','studioflow_android_reschedule_revisioned',
       'studioflow_email_cancel_booking_queue','studioflow_email_claim_due','studioflow_email_mark_failed',
       'studioflow_email_mark_sent','studioflow_email_mark_suppressed',
       'studioflow_claim_booking_lifecycle_deliveries','studioflow_customer_booking_pass',
       'studioflow_owner_verify_slot_pass'))
        or (n.nspname='studioflow_private' and p.proname in (
       'update_booking','assign_customer_booking_pass','queue_captured_refund',
       'guard_web_checkout_order','enqueue_non_web_booking_receipts','complete_web_checkout',
       'guard_booking_identity','apply_booking_slot_lifecycle','enrich_booking_receipt_details',
       'queue_booking_reminder','schedule_booking_reminder'))
        or (n.nspname='studioflow_android_private' and p.proname in ('book','reschedule'))
        or (n.nspname='nexora_push_private' and p.proname in ('enqueue','event_current','bridge','kick'))
  ) x),
  'triggers', (select jsonb_agg(to_jsonb(x) order by x.schema,x.table_name,x.trigger_name) from (
    select n.nspname as schema, c.relname as table_name, t.tgname as trigger_name,
           pg_get_triggerdef(t.oid) as definition, t.tgenabled as enabled, t.tgisinternal as internal
      from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
     where not t.tgisinternal and (
       (n.nspname='public' and c.relname in ('studioflow_bookings','studioflow_booking_receipts','studioflow_transactional_email_outbox','studioflow_payment_orders'))
       or (n.nspname='nexora_push_private' and c.relname='outbox')
     )
  ) x),
  'rlsPolicies', (select jsonb_agg(to_jsonb(x) order by x.schemaname,x.tablename,x.policyname) from (
    select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
      from pg_policies
     where (schemaname='public' and tablename in ('studioflow_bookings','studioflow_booking_receipts','studioflow_transactional_email_outbox','studioflow_payment_orders','branches','studioflow_accounts','studioflow_websites','studioflow_staff_branch_schedules'))
       or (schemaname='nexora_push_private' and tablename='outbox')
  ) x),
  'tableSecurity', (select jsonb_agg(to_jsonb(x) order by x.schema,x.table_name) from (
    select n.nspname as schema, c.relname as table_name, c.relrowsecurity as rls_enabled,
           c.relforcerowsecurity as rls_forced, pg_get_userbyid(c.relowner) as owner, c.relacl::text as acl
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
     where n.nspname in ('public','nexora_push_private') and c.relname in (
       'studioflow_bookings','studioflow_booking_receipts','studioflow_transactional_email_outbox',
       'studioflow_payment_orders','branches','studioflow_accounts','studioflow_websites',
       'studioflow_staff_branch_schedules','outbox')
  ) x),
  'columns', (select jsonb_agg(to_jsonb(x) order by x.table_schema,x.table_name,x.ordinal_position) from (
    select table_schema,table_name,column_name,data_type,is_nullable,column_default,ordinal_position
      from information_schema.columns
     where (table_schema='public' and table_name in ('studioflow_bookings','studioflow_booking_receipts','studioflow_transactional_email_outbox','studioflow_payment_orders','branches','studioflow_accounts','studioflow_websites','studioflow_staff_branch_schedules'))
       or (table_schema='nexora_push_private' and table_name='outbox')
  ) x),
  'constraints', (select jsonb_agg(to_jsonb(x) order by x.schema,x.table_name,x.constraint_name) from (
    select n.nspname as schema, c.relname as table_name, con.conname as constraint_name,
           con.contype as constraint_type, pg_get_constraintdef(con.oid) as definition
      from pg_constraint con join pg_class c on c.oid=con.conrelid join pg_namespace n on n.oid=c.relnamespace
     where (n.nspname='public' and c.relname in ('studioflow_bookings','studioflow_booking_receipts','studioflow_transactional_email_outbox','studioflow_payment_orders','branches','studioflow_accounts','studioflow_websites','studioflow_staff_branch_schedules'))
       or (n.nspname='nexora_push_private' and c.relname='outbox')
  ) x),
  'indexes', (select jsonb_agg(to_jsonb(x) order by x.schema,x.table_name,x.index_name) from (
    select n.nspname as schema, c.relname as table_name, i.relname as index_name,
           pg_get_indexdef(i.oid) as definition, x.indisunique as unique, x.indisvalid as valid
      from pg_index x join pg_class c on c.oid=x.indrelid join pg_class i on i.oid=x.indexrelid
      join pg_namespace n on n.oid=c.relnamespace
     where (n.nspname='public' and c.relname in ('studioflow_bookings','studioflow_booking_receipts','studioflow_transactional_email_outbox','studioflow_payment_orders','branches','studioflow_accounts','studioflow_websites','studioflow_staff_branch_schedules'))
       or (n.nspname='nexora_push_private' and c.relname='outbox')
  ) x),
  'cronJobs', (select jsonb_agg(to_jsonb(x) order by x.jobname) from (
    select jobid,jobname,schedule,active from cron.job
  ) x),
  'vaultSecretNames', (select jsonb_agg(name order by name) from vault.decrypted_secrets),
  'queueCounts', jsonb_build_object(
    'pendingPush', (select count(*) from nexora_push_private.outbox where state in ('pending','processing','retry')),
    'pendingReminders', (select count(*) from public.studioflow_transactional_email_outbox where kind='booking_reminder' and status in ('pending','sending')),
    'paymentOrders', (select jsonb_agg(to_jsonb(x) order by x.status) from (select status,count(*) from public.studioflow_payment_orders group by status) x),
    'bookingReceipts', (select jsonb_agg(to_jsonb(x) order by x.status) from (select status,count(*) from public.studioflow_booking_receipts group by status) x),
    'transactionalEmail', (select jsonb_agg(to_jsonb(x) order by x.kind,x.status) from (select kind,status,count(*) from public.studioflow_transactional_email_outbox group by kind,status) x)
  )
)) as preflight;
