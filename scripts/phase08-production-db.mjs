// Read-only Phase 08 production contract gate. Run before and after the
// approved CLI migration apply; never prints credentials or customer data.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

const mode = process.argv[2];
assert(['preflight', 'postflight'].includes(mode), 'Usage: node scripts/phase08-production-db.mjs <preflight|postflight>');
const projectRef = process.env.SUPABASE_PROJECT_REF;
assert.equal(projectRef, 'zilwgiuiygqqardzutxi', 'Refusing to verify an unreviewed Supabase project.');
assert(process.env.SUPABASE_ACCESS_TOKEN, 'SUPABASE_ACCESS_TOKEN is required.');

const sql = `select jsonb_build_object(
  'ledger', jsonb_build_object(
    'count', (select count(*) from supabase_migrations.schema_migrations),
    'latest', (select max(version) from supabase_migrations.schema_migrations),
    'phase08', (select jsonb_object_agg(version, present) from (values
      ('20261210120000'),('20261210120100'),('20261210120200')
    ) v(version) cross join lateral (select exists(select 1 from supabase_migrations.schema_migrations m where m.version=v.version) present) p),
    'phase08Order', (select coalesce(jsonb_agg(version order by version),'[]'::jsonb) from supabase_migrations.schema_migrations where version in ('20261210120000','20261210120100','20261210120200'))
  ),
  'privateSchemas', (select count(*)::int from pg_namespace where nspname in ('studioflow_private','studioflow_android_private')),
  'tables', (select jsonb_object_agg(table_name, rls) from (
    select c.relname as table_name, c.relrowsecurity as rls
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
     where n.nspname='public' and c.relname in (
       'studioflow_booking_slot_passes','studioflow_booking_lifecycle_events',
       'studioflow_slot_pass_verification_limits','studioflow_booking_lifecycle_deliveries')
  ) t),
  'slotRevision', (select jsonb_build_object('exists', count(*)>0, 'default', max(column_default))
    from information_schema.columns where table_schema='public' and table_name='studioflow_bookings' and column_name='slot_revision'),
  'functionPresence', (select jsonb_build_object(
    'lifecycleClaim', to_regprocedure('public.studioflow_claim_booking_lifecycle_deliveries(uuid)') is not null,
    'customerPass', to_regprocedure('public.studioflow_customer_booking_pass(uuid)') is not null,
    'ownerPass', to_regprocedure('public.studioflow_owner_verify_slot_pass(uuid,text,uuid,integer)') is not null,
    'reschedule', to_regprocedure('public.studioflow_android_reschedule(uuid,date,text,text)') is not null,
    'revisionedReschedule', to_regprocedure('public.studioflow_android_reschedule_revisioned(uuid,date,text,text,integer)') is not null,
    'emailCancel', to_regprocedure('public.studioflow_email_cancel_booking_queue(uuid)') is not null,
    'emailClaim', to_regprocedure('public.studioflow_email_claim_due(integer)') is not null,
    'emailMarkFailed', to_regprocedure('public.studioflow_email_mark_failed(text,text,boolean)') is not null,
    'lifecycleTrigger', to_regprocedure('studioflow_private.apply_booking_slot_lifecycle()') is not null,
    'reminderQueue', to_regprocedure('studioflow_private.queue_booking_reminder(uuid)') is not null,
    'reminderTrigger', to_regprocedure('studioflow_private.schedule_booking_reminder()') is not null,
    'legacyPrivateReschedule', to_regprocedure('studioflow_android_private.reschedule(uuid,date,text,text)') is not null,
    'revisionedPrivateReschedule', to_regprocedure('studioflow_android_private.reschedule(uuid,date,text,text,integer)') is not null,
    'pushEnqueue', to_regprocedure('nexora_push_private.enqueue()') is not null,
    'pushCurrent', to_regprocedure('nexora_push_private.event_current(nexora_push_private.outbox)') is not null
  )),
  'claimDueDefinition', (select pg_get_functiondef(to_regprocedure('public.studioflow_email_claim_due(integer)'))),
  'eventCurrentDefinition', (select pg_get_functiondef(to_regprocedure('nexora_push_private.event_current(nexora_push_private.outbox)'))),
  'functionAcl', (select jsonb_build_object(
    'lifecycleAnon', has_function_privilege('anon',to_regprocedure('public.studioflow_claim_booking_lifecycle_deliveries(uuid)'),'execute'),
    'lifecycleAuthenticated', has_function_privilege('authenticated',to_regprocedure('public.studioflow_claim_booking_lifecycle_deliveries(uuid)'),'execute'),
    'lifecycleService', has_function_privilege('service_role',to_regprocedure('public.studioflow_claim_booking_lifecycle_deliveries(uuid)'),'execute'),
    'cancelAnon', has_function_privilege('anon',to_regprocedure('public.studioflow_email_cancel_booking_queue(uuid)'),'execute'),
    'cancelAuthenticated', has_function_privilege('authenticated',to_regprocedure('public.studioflow_email_cancel_booking_queue(uuid)'),'execute'),
    'cancelService', has_function_privilege('service_role',to_regprocedure('public.studioflow_email_cancel_booking_queue(uuid)'),'execute'),
    'customerPassAuthenticated', has_function_privilege('authenticated',to_regprocedure('public.studioflow_customer_booking_pass(uuid)'),'execute'),
    'ownerPassAuthenticated', has_function_privilege('authenticated',to_regprocedure('public.studioflow_owner_verify_slot_pass(uuid,text,uuid,integer)'),'execute'),
    'rescheduleAuthenticated', has_function_privilege('authenticated',to_regprocedure('public.studioflow_android_reschedule(uuid,date,text,text)'),'execute'),
    'revisionedRescheduleAuthenticated', has_function_privilege('authenticated',to_regprocedure('public.studioflow_android_reschedule_revisioned(uuid,date,text,text,integer)'),'execute'),
    'tablesAuthenticated', has_table_privilege('authenticated',to_regclass('public.studioflow_booking_slot_passes'),'select')
  )),
  'triggers', (select jsonb_object_agg(trigger_name, enabled) from (
    select t.tgname as trigger_name, t.tgenabled as enabled
      from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
     where not t.tgisinternal and n.nspname='public' and c.relname='studioflow_bookings'
       and t.tgname in ('studioflow_booking_slot_lifecycle','studioflow_schedule_booking_reminder','nexora_push_booking')
  ) t),
  'legacyReceiptKey', (select pg_get_constraintdef(oid) from pg_constraint
    where conrelid='public.studioflow_booking_receipts'::regclass and contype='p'),
  'retryCron', (select jsonb_build_object('active', bool_or(active), 'count', count(*)) from cron.job where jobname='studioflow-email-retry'),
  'syntheticRows', (select count(*) from auth.users where email like 'phase08-smoke-%@example.invalid')
) as result;`;

const run = spawnSync('supabase', ['db', 'query', sql, `--remote=${projectRef}`, '--read-only', '--output=json'], {
  encoding: 'utf8', env: process.env, maxBuffer: 10 * 1024 * 1024,
});
if (run.status !== 0) {
  process.stderr.write(`${run.stdout || ''}\n${run.stderr || ''}`);
  process.exit(run.status || 1);
}
const parsed = JSON.parse(run.stdout);
const row = Array.isArray(parsed) ? parsed[0] : parsed;
const result = row?.result && typeof row.result === 'object' ? row.result : row;
assert(result?.ledger, 'Supabase CLI returned an unexpected JSON shape.');

if (mode === 'preflight') {
  assert.equal(result.privateSchemas, 2);
  assert.equal(result.ledger.count, 280, 'Production migration count changed; re-review before applying.');
  assert.equal(result.ledger.latest, '20261210110000');
  assert.deepEqual(result.ledger.phase08, {
    '20261210120000': false, '20261210120100': false, '20261210120200': false,
  });
  assert.equal(result.syntheticRows, 0);
  console.log('PASS: production preflight has 280 migrations, latest 20261210110000, both private schemas, and no Phase 08 versions or synthetic smoke rows.');
} else {
  console.log('Phase 08 postflight observation: ' + JSON.stringify({
    ledger: result.ledger, privateSchemas: result.privateSchemas, tables: result.tables,
    slotRevision: result.slotRevision, functionPresence: result.functionPresence,
    functionAcl: result.functionAcl, triggers: result.triggers, legacyReceiptKey: result.legacyReceiptKey,
    retryCron: result.retryCron, syntheticRows: result.syntheticRows,
  }));
  try {
  assert.equal(result.privateSchemas, 2);
  assert.equal(result.ledger.count, 283, 'Expected exactly three newly applied Phase 08 migrations.');
  assert.equal(result.ledger.latest, '20261210120200');
  assert.deepEqual(result.ledger.phase08, {
    '20261210120000': true, '20261210120100': true, '20261210120200': true,
  });
  assert.deepEqual(result.ledger.phase08Order, ['20261210120000', '20261210120100', '20261210120200']);
  assert.equal(result.slotRevision.exists, true);
  assert.match(String(result.slotRevision.default), /1/);
  assert.deepEqual(Object.keys(result.tables).sort(), [
    'studioflow_booking_lifecycle_deliveries', 'studioflow_booking_lifecycle_events',
    'studioflow_booking_slot_passes', 'studioflow_slot_pass_verification_limits',
  ]);
  assert(Object.values(result.tables).every(Boolean), 'All Phase 08 history tables must enforce RLS.');
  assert.deepEqual(result.functionPresence, {
    lifecycleClaim: true, customerPass: true, ownerPass: true, reschedule: true,
    revisionedReschedule: true, emailCancel: true, emailClaim: true, emailMarkFailed: true,
    lifecycleTrigger: true, reminderQueue: true, reminderTrigger: true,
    legacyPrivateReschedule: true, revisionedPrivateReschedule: true,
    pushEnqueue: true, pushCurrent: true,
  });
  assert.deepEqual(result.functionAcl, {
    lifecycleAnon: false, lifecycleAuthenticated: false, lifecycleService: true,
    cancelAnon: false, cancelAuthenticated: false, cancelService: true,
    customerPassAuthenticated: true, ownerPassAuthenticated: true,
    rescheduleAuthenticated: true, revisionedRescheduleAuthenticated: true,
    tablesAuthenticated: false,
  });
  assert.deepEqual(result.triggers, {
    nexora_push_booking: 'O', studioflow_booking_slot_lifecycle: 'O',
    studioflow_schedule_booking_reminder: 'O',
  });
  assert.equal(result.legacyReceiptKey, 'PRIMARY KEY (booking_id, channel)');
  assert.match(result.claimDueDefinition, /booking_reminder/);
  assert.match(result.eventCurrentDefinition, /slot_revision/);
  assert.deepEqual(result.retryCron, {active: true, count: 1});
  assert.equal(result.syntheticRows, 0);
  console.log('PASS: production postflight recorded 20261210120000/20100/20200 in order; revision, lifecycle, push, reminder, RLS, ACL, trigger, legacy receipt-key and retry-worker contracts are active.');
  } catch (error) {
    console.log('::error::Phase 08 postflight assertion: ' + String(error?.message || error).replace(/[\r\n]+/g, ' '));
    throw error;
  }
}
