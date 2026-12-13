import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';

const orderedMigrations = [
  '20261211100000_subscription_webhook_durable_ingress.sql',
  '20261211103000_subscription_event_idempotency.sql',
  '20261211110000_razorpay_subscription_event_processing.sql',
  '20261211113000_subscription_webhook_dispatch_claims.sql',
  '20261211120000_razorpay_subscription_customer_consent.sql',
];
const manualBundle = readFileSync(
  'docs/integrations/manual-rollout/subscription-webhook-migrations.bundle.sql',
  'utf8',
);
let previousBundleOffset = -1;
for (const name of orderedMigrations) {
  const migration = readFileSync(`supabase/migrations/${name}`, 'utf8');
  const bundleOffset = manualBundle.indexOf(migration);
  assert.ok(bundleOffset > previousBundleOffset, `${name} appears byte-for-byte in the manual bundle in dependency order`);
  previousBundleOffset = bundleOffset;
}

// The shared isolated schema replay already applies 20261211100000 after the
// production commercial and webhook prerequisites. Apply the remaining files
// in their actual timestamp order twice to catch cross-migration conflicts and
// non-idempotent ACL/signature changes.
const { db } = await createOfflineMigratedDb({ includeSubscriptions: true });
try {
  // The comprehensive fixture intentionally omits some live profile contact
  // columns; the Phase 04 migration reads the production profile email shape.
  await db.exec('alter table public.profiles add column if not exists email text, add column if not exists user_id uuid');
  for (const name of [
    '20261211103000_subscription_event_idempotency.sql',
    '20261211110000_razorpay_subscription_event_processing.sql',
    '20261211113000_subscription_webhook_dispatch_claims.sql',
    '20261211120000_razorpay_subscription_customer_consent.sql',
  ]) {
    const sql = readFileSync(`supabase/migrations/${name}`, 'utf8');
    try {
      await db.exec(sql);
      await db.exec(sql);
    } catch (error) {
      console.error('Migration chain failed:', name, error?.message, error?.code, error?.cause?.message);
      throw new Error(`Migration chain failed at ${name}: ${error?.message || 'unknown database error'}`);
    }
  }

  let state;
  try {
    ({ rows: [state] } = await db.query(`
    select
      to_regclass('studioflow_commercial.razorpay_subscription_mappings') is not null as recurring_map,
      to_regclass('studioflow_commercial.razorpay_subscription_consents') is not null as recurring_consent,
      has_function_privilege('service_role','public.sync_razorpay_subscription_consent(text,text,text,text,timestamptz,timestamptz,boolean)','EXECUTE') as consent_webhook_sync,
      has_function_privilege('authenticated','public.sync_razorpay_subscription_consent(text,text,text,text,timestamptz,timestamptz,boolean)','EXECUTE') as customer_consent_webhook_sync,
      to_regclass('studioflow_commercial.subscription_webhook_requeue_audit') is not null as requeue_audit,
      to_regprocedure('public.enqueue_subscription_webhook(text,text,text,text)') is not null as split_enqueue,
      to_regprocedure('public.enqueue_subscription_webhook(text,text,text,text,text)') is not null as legacy_enqueue_adapter,
      to_regprocedure('public.finish_subscription_webhook_dispatch(text,uuid,uuid,text,text,jsonb)') is not null as result_finish,
      has_function_privilege('service_role','public.register_razorpay_subscription_mapping(text,text,text,uuid,uuid,uuid,bigint,text)','EXECUTE') as backend_mapping,
      has_function_privilege('anon','public.register_razorpay_subscription_mapping(text,text,text,uuid,uuid,uuid,bigint,text)','EXECUTE') as anon_mapping,
      (to_regprocedure('public.claim_subscription_webhook_event(text,text,text)') is null or not has_function_privilege('service_role','public.claim_subscription_webhook_event(text,text,text)','EXECUTE')) as legacy_claim,
      (to_regprocedure('public.requeue_subscription_webhook(text,text)') is null or not has_function_privilege('service_role','public.requeue_subscription_webhook(text,text)','EXECUTE')) as unlogged_requeue,
      has_function_privilege('postgres','studioflow_commercial.dispatch_subscription_webhook_worker()','EXECUTE') as cron_dispatch
  `));
  } catch (error) {
    throw new Error(`Unable to inspect pending migration chain schema: ${error?.message || 'database error'}`);
  }
  assert.deepEqual(state, {
    recurring_map: true,
    recurring_consent: true,
    consent_webhook_sync: true,
    customer_consent_webhook_sync: false,
    requeue_audit: true,
    split_enqueue: true,
    legacy_enqueue_adapter: true,
    result_finish: true,
    backend_mapping: true,
    anon_mapping: false,
    legacy_claim: true,
    unlogged_requeue: true,
    cron_dispatch: true,
  });
  console.log('PASS: the 5 pending migrations apply in sequence and reapply cleanly; webhook compatibility, consent lifecycle RPCs and least-privilege grants are preserved.');
} finally {
  await db.close();
}
