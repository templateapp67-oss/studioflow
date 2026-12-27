import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';
import { assertMigrationRollback } from './lib/verify-migration-rollback.mjs';

const migration = 'supabase/migrations/20261214170000_studioflow_subscription_renewal_reminders.sql';
const termPreferenceMigration = 'supabase/migrations/20261214210000_subscription_term_renewal_reminder_preference.sql';
const read = file => readFileSync(file, 'utf8');
const ui = read('src/components/OwnerPlanBilling.tsx');
assert.match(ui, /subscription_renewal_enabled,subscription_renewal_in_app_enabled/);
assert.match(ui, /upsert\(\{[\s\S]*subscription_renewal_enabled: reminderDraftEnabled/);
assert.match(ui, /Could not save renewal reminder settings[\s\S]*previous saved settings are unchanged/);
assert.match(ui, /In-app inbox[\s\S]*only configured renewal reminder channel/);
assert.match(ui, /Email and WhatsApp renewal reminders are not enabled/);
assert.match(ui, /Renew manually · choose a plan/);
assert.match(ui, /Autopay status: Off for this prepaid purchase/);
assert.match(ui, /Manage or cancel it separately below/);
const saveHandler = ui.slice(ui.indexOf('const saveRenewalReminderPreferences'), ui.indexOf('const sharePaymentReceipt'));
assert.doesNotMatch(saveHandler, /create_order|startRecurringCheckout|payment|razorpay/i);

const { db } = await createOfflineMigratedDb({ includeSubscriptions: true });
try {
  // The offline harness focuses on commercial tables; recreate the legacy
  // inbox contract so its real hardening migrations can be replayed here.
  await db.exec(`create table public.in_app_notifications(
    id uuid primary key default gen_random_uuid(), owner_id uuid,
    user_email text not null default '', title text, message text,
    is_read boolean default false, created_at timestamptz default now()
  )`);
  for (const file of [
    'supabase/migrations/20261204150100_notification_preferences_table.sql',
    'supabase/migrations/20261204150200_notification_preferences_backfill.sql',
    'supabase/migrations/20261214030000_studioflow_in_app_booking_notifications.sql',
    'supabase/migrations/20261214160000_studioflow_subscription_payment_in_app_notification.sql',
    migration,
    termPreferenceMigration,
  ]) {
    const sql = read(file);
    if (file.endsWith('20261214160000_studioflow_subscription_payment_in_app_notification.sql') || file === migration || file === termPreferenceMigration) {
      await assertMigrationRollback(db, sql, file.split('/').at(-1));
    }
    await db.exec(sql);
  }

  const owner = '827225d2-7ef1-43b4-b243-4f375f5ed651';
  const other = '927225d2-7ef1-43b4-b243-4f375f5ed652';
  await db.query('insert into auth.users(id,email) values ($1,$2),($3,$4)', [owner, 'renewal-owner@example.test', other, 'other-owner@example.test']);
  await db.query('insert into public.studioflow_accounts(user_id) values ($1),($2)', [owner, other]);
  await db.query(`insert into public.notification_preferences(owner_id) values ($1),($2)`, [owner, other]);

  const { rows: [permissions] } = await db.query(`
    select has_table_privilege('authenticated','public.notification_preferences','SELECT') as can_select,
      has_column_privilege('authenticated','public.notification_preferences','subscription_renewal_enabled','UPDATE') as can_update,
      has_column_privilege('anon','public.notification_preferences','subscription_renewal_enabled','UPDATE') as anon_update,
      has_function_privilege('authenticated','studioflow_commercial.sync_subscription_reminder_jobs(uuid,timestamptz)','EXECUTE') as auth_scheduler
  `);
  assert.equal(permissions.can_select, true);
  assert.equal(permissions.can_update, true);
  assert.equal(permissions.anon_update, false);
  assert.equal(permissions.auth_scheduler, false, 'clients cannot invoke the service-only scheduler directly');

  const { rows: [plan] } = await db.query(`
    select id from studioflow_commercial.plan_versions
    where billing_period='annual' and price_paise > 0 order by version desc limit 1
  `);
  assert.ok(plan?.id, 'annual fixture plan exists');
  const fakeNow = '2032-01-01T00:00:00Z';
  const endsAt = '2032-02-20T00:00:00Z';
  const startsAt = '2031-02-20T00:00:00Z';
  const { rows: [term] } = await db.query(`
    insert into studioflow_commercial.workspace_terms(owner_id,plan_version_id,policy_version_id,starts_at,ends_at,request_key)
    select $1, $2, id, $3::timestamptz, $4::timestamptz, 'renewal-fixture'
    from studioflow_commercial.policy_versions where policy_key='nexora_subscription' order by version desc limit 1
    returning id
  `, [owner, plan.id, startsAt, endsAt]);
  assert.ok(term?.id);

  // A term gets a persisted default-on, three-day choice; authenticated owner
  // RPCs can change only their active term, and the preference survives reload.
  const { rows: [currentTerm] } = await db.query(`
    insert into studioflow_commercial.workspace_terms(owner_id,plan_version_id,policy_version_id,starts_at,ends_at,request_key)
    select $1, $2, id, now() - interval '1 day', now() + interval '45 days', 'active-term-preference-fixture'
    from studioflow_commercial.policy_versions where policy_key='nexora_subscription' order by version desc limit 1
    returning id
  `, [other, plan.id]);
  assert.ok(currentTerm?.id);
  const { rows: [defaultSetting] } = await db.query(`select renewal_reminder_enabled, reminder_days_before
    from studioflow_commercial.workspace_settings where workspace_term_id=$1`, [currentTerm.id]);
  assert.deepEqual(defaultSetting, { renewal_reminder_enabled: true, reminder_days_before: 3 });
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${other}',false);`);
  const { rows: [loadedPreference] } = await db.query(`select public.studioflow_owner_subscription_reminder($1) as value`, [currentTerm.id]);
  assert.deepEqual(loadedPreference.value, { renewal_reminder_enabled: true, reminder_days_before: 3 });
  const { rows: [savedPreference] } = await db.query(`select public.studioflow_set_subscription_renewal_reminder($1,false) as value`, [currentTerm.id]);
  assert.deepEqual(savedPreference.value, { renewal_reminder_enabled: false, reminder_days_before: 3 });
  await db.exec('reset role');
  await db.query(`update public.notification_preferences set
    subscription_renewal_enabled=true, subscription_renewal_in_app_enabled=true where owner_id=$1`, [other]);
  await db.query('select studioflow_commercial.sync_subscription_reminder_jobs($1,now())', [other]);
  const { rows: [disabledTermJob] } = await db.query(`select status from studioflow_commercial.subscription_notification_queue
    where owner_id=$1 and workspace_term_id=$2 and notice_type='subscription_expiring_3_days'`, [other, currentTerm.id]);
  assert.equal(disabledTermJob.status, 'suppressed', 'turning off a term preference suppresses its three-day reminder');
  await db.exec('set role authenticated; select set_config(\'request.jwt.claim.sub\',\'' + other + '\',false);');
  await db.query(`select public.studioflow_set_subscription_renewal_reminder($1,true)`, [currentTerm.id]);
  await db.exec('reset role');
  const { rows: [enabledTermJob] } = await db.query(`select status from studioflow_commercial.subscription_notification_queue
    where owner_id=$1 and workspace_term_id=$2 and notice_type='subscription_expiring_3_days'`, [other, currentTerm.id]);
  assert.equal(enabledTermJob.status, 'pending', 're-enabling the term preference schedules the three-day reminder again');
  await db.exec('set role authenticated');
  const crossOwnerPreference = await db.query(`select public.studioflow_set_subscription_renewal_reminder($1,false)`, [term.id]).catch(error => error);
  assert.ok(crossOwnerPreference instanceof Error, 'another owner cannot change a term reminder preference');
  await db.exec('reset role');

  // No explicit opt-in means no reminder jobs. Turning both flags on schedules
  // future reminders only and is safe to repeat.
  const { rows: [offCount] } = await db.query(`
    select count(*)::int as count from studioflow_commercial.subscription_notification_queue
    where owner_id=$1 and workspace_term_id=$2 and status in ('pending','failed')
  `, [owner, term.id]);
  assert.equal(offCount.count, 0, 'default-off preference schedules nothing');
  await db.query(`update public.notification_preferences set
    subscription_renewal_enabled=true, subscription_renewal_in_app_enabled=true where owner_id=$1`, [owner]);
  await db.query('select studioflow_commercial.sync_subscription_reminder_jobs($1,$2::timestamptz)', [owner, fakeNow]);
  await db.query('select studioflow_commercial.sync_subscription_reminder_jobs($1,$2::timestamptz)', [owner, fakeNow]);
  const { rows: [scheduled] } = await db.query(`
    select count(*)::int as total,
      count(*) filter (where notice_type='subscription_expiring_30_days')::int as d30,
      count(*) filter (where notice_type='subscription_expiring_7_days')::int as d7,
      count(*) filter (where notice_type='subscription_expiring_3_days')::int as d3,
      count(*) filter (where notice_type='subscription_expiring_1_day')::int as d1,
      count(*) filter (where notice_type='subscription_due_today')::int as due,
      count(distinct notice_type)::int as distinct_events
    from studioflow_commercial.subscription_notification_queue
    where owner_id=$1 and workspace_term_id=$2 and channel='in_app' and status='pending'
  `, [owner, term.id]);
  assert.deepEqual(scheduled, { total: 1, d30: 0, d7: 0, d3: 1, d1: 0, due: 0, distinct_events: 1 });

  const { rows: [dispatchResult] } = await db.query(
    "select studioflow_private.dispatch_subscription_notifications_at('2032-02-17T00:00:00Z'::timestamptz) as sent",
  );
  assert.equal(dispatchResult.sent, 1, 'the single three-day reminder is dispatched from the fake clock');
  const { rows: [duplicateDispatch] } = await db.query(
    "select studioflow_private.dispatch_subscription_notifications_at('2032-02-17T00:15:00Z'::timestamptz) as sent",
  );
  assert.equal(duplicateDispatch.sent, 0, 'a processed reminder is not sent twice');
  const { rows: [inboxDedupe] } = await db.query(`
    select count(*)::int as count from public.in_app_notifications
    where owner_id=$1 and dedupe_key=$2
  `, [owner, `subscription-reminder:${term.id}:subscription_expiring_3_days:in_app`]);
  assert.equal(inboxDedupe.count, 1, 'in-app notification has event/term/channel dedupe');
  const { rows: [noDueNotice] } = await db.query(`
    select count(*)::int as count from studioflow_commercial.subscription_notification_queue
    where owner_id=$1 and workspace_term_id=$2 and notice_type='subscription_due_today'
      and status in ('pending','failed','processing')
  `, [owner, term.id]);
  assert.equal(noDueNotice.count, 0, 'expiry day does not create a second reminder');
  const { rows: [noCharge] } = await db.query(`
    select (select count(*)::int from studioflow_commercial.subscription_orders where owner_id=$1) as orders,
      (select count(*)::int from studioflow_commercial.subscription_payment_events where owner_id=$1) as payments
  `, [owner]);
  assert.deepEqual(noCharge, { orders: 0, payments: 0 }, 'reminder scheduling and dispatch create no payment or order');

  // Newly purchased short terms do not receive already-past offsets.
  const { rows: [shortTerm] } = await db.query(`
    insert into studioflow_commercial.workspace_terms(owner_id,plan_version_id,policy_version_id,starts_at,ends_at,request_key)
    select $1, $2, id, $3::timestamptz, $4::timestamptz, 'short-renewal-fixture'
    from studioflow_commercial.policy_versions where policy_key='nexora_subscription' order by version desc limit 1
    returning id
  `, [owner, plan.id, '2032-02-20T00:00:00Z', '2032-02-25T00:00:00Z']);
  await db.query('select studioflow_commercial.sync_subscription_reminder_jobs($1,$2::timestamptz)', [owner, fakeNow]);
  const { rows: [shortOffsets] } = await db.query(`
    select array_agg(notice_type order by notice_type) as notices
    from studioflow_commercial.subscription_notification_queue
    where owner_id=$1 and workspace_term_id=$2 and status='pending'
  `, [owner, shortTerm.id]);
  assert.deepEqual(shortOffsets.notices, ['subscription_expiring_3_days']);

  // Cancellation invalidates unsent reminders for that term.
  await db.query(`insert into studioflow_commercial.subscription_cancellation_events
    (owner_id,workspace_term_id,action,effective_at) values ($1,$2,'requested',$3::timestamptz)`,
  [owner, shortTerm.id, '2032-02-25T00:00:00Z']);
  const { rows: [cancelled] } = await db.query(`
    select count(*) filter (where status='suppressed')::int as count,
      count(*) filter (where status='pending')::int as pending
    from studioflow_commercial.subscription_notification_queue where owner_id=$1 and workspace_term_id=$2
  `, [owner, shortTerm.id]);
  assert.equal(cancelled.count, 3);
  assert.equal(cancelled.pending, 0);

  // A recorded refund invalidates the next term's optional reminders too.
  const { rows: [refundTerm] } = await db.query(`
    insert into studioflow_commercial.workspace_terms(owner_id,plan_version_id,policy_version_id,starts_at,ends_at,request_key)
    select $1, $2, id, $3::timestamptz, $4::timestamptz, 'refund-renewal-fixture'
    from studioflow_commercial.policy_versions where policy_key='nexora_subscription' order by version desc limit 1
    returning id
  `, [owner, plan.id, '2032-02-25T00:00:00Z', '2033-02-25T00:00:00Z']);
  const { rows: [capture] } = await db.query(`
    insert into studioflow_commercial.subscription_payment_events
      (owner_id,workspace_term_id,provider,provider_reference,entry_kind,amount_paise,currency,verified_at)
    values ($1,$2,'razorpay','pay_renewalfixture','capture',10000,'INR','2032-02-25T00:00:00Z')
    returning id
  `, [owner, refundTerm.id]);
  await db.query(`insert into studioflow_commercial.subscription_refunds
    (owner_id,workspace_term_id,capture_event_id,provider_refund_id,amount_paise,currency,status)
    values ($1,$2,$3,'rfnd_renewalfixture',10000,'INR','created')`, [owner, refundTerm.id, capture.id]);
  const { rows: [refunded] } = await db.query(`
    select count(*) filter (where status='suppressed')::int as count,
      count(*) filter (where status='pending')::int as pending
    from studioflow_commercial.subscription_notification_queue where owner_id=$1 and workspace_term_id=$2
  `, [owner, refundTerm.id]);
  assert.equal(refunded.count, 5);
  assert.equal(refunded.pending, 0);

  // A later term creates a fresh queue. Consent OFF cancels its queued optional
  // events; no queue state change can create a payment, order, mandate, or debit.
  const { rows: [offTerm] } = await db.query(`
    insert into studioflow_commercial.workspace_terms(owner_id,plan_version_id,policy_version_id,starts_at,ends_at,request_key)
    select $1, $2, id, $3::timestamptz, $4::timestamptz, 'off-renewal-fixture'
    from studioflow_commercial.policy_versions where policy_key='nexora_subscription' order by version desc limit 1
    returning id
  `, [owner, plan.id, '2033-02-25T00:00:00Z', '2034-02-25T00:00:00Z']);
  await db.query('select studioflow_commercial.sync_subscription_reminder_jobs($1,$2::timestamptz)', [owner, fakeNow]);
  await db.query(`update public.notification_preferences set subscription_renewal_enabled=false where owner_id=$1`, [owner]);
  const { rows: [suppressed] } = await db.query(`
    select count(*) filter (where status='suppressed')::int as count,
      count(*) filter (where status='pending')::int as pending
    from studioflow_commercial.subscription_notification_queue where owner_id=$1 and workspace_term_id=$2
  `, [owner, offTerm.id]);
  assert.equal(suppressed.count, 5);
  assert.equal(suppressed.pending, 0);

  // Unrelated account cannot read or mutate the owner's settings under RLS.
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${other}',false);`);
  const { rows: [isolation] } = await db.query(`select count(*)::int as count from public.notification_preferences where owner_id='${owner}'`);
  assert.equal(isolation.count, 0);
  const crossOwnerUpdate = await db.query(`update public.notification_preferences
    set subscription_renewal_enabled=true where owner_id='${owner}' returning owner_id`);
  assert.equal(crossOwnerUpdate.rows.length, 0, 'another signed-in owner cannot update this preference');
  await db.exec('reset role');
  console.log('PASS: account consent and default-on term preference, owner ACL, one three-day reminder per term, short-plan suppression, fake-clock dispatch/dedupe, cancellation/refund and opt-out suppression; no payment/order created by reminders (isolated PGlite).');
} finally {
  await db.close();
}
