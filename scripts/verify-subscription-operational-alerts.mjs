import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { assertMigrationRollback } from './lib/verify-migration-rollback.mjs';

const db = new PGlite();
try {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin;
    create table public.studioflow_transactional_email_outbox (
      id uuid primary key default gen_random_uuid(),
      event_key text not null unique,
      kind text not null check (kind in ('subscription_webhook_alert')),
      recipient_email text not null,
      email_payload jsonb not null,
      status text not null,
      retryable boolean not null,
      next_attempt_at timestamptz
    );
  `);
  const alertMigration = readFileSync('supabase/migrations/20261218135537_subscription_operational_alerts.sql', 'utf8');
  await assertMigrationRollback(db, alertMigration, '20261218135537_subscription_operational_alerts.sql');
  await db.exec(alertMigration);

  const grants = (await db.query(`select
    has_function_privilege('anon','public.queue_subscription_operational_alert(text,boolean,text)','execute') anon_exec,
    has_function_privilege('authenticated','public.queue_subscription_operational_alert(text,boolean,text)','execute') authenticated_exec,
    has_function_privilege('service_role','public.queue_subscription_operational_alert(text,boolean,text)','execute') service_exec`)).rows[0];
  assert.deepEqual(grants, { anon_exec: false, authenticated_exec: false, service_exec: true });

  const call = (type, test = false, recipient = 'ops@example.test') => db.query(
    'select public.queue_subscription_operational_alert($1,$2,$3) as queued', [type, test, recipient],
  );
  assert.equal((await call('invalid_webhook_signature')).rows[0].queued, true);
  assert.equal((await call('invalid_webhook_signature')).rows[0].queued, false,
    'duplicate events of one class/mode/hour enqueue at most one email');
  assert.equal((await call('paid_but_not_active')).rows[0].queued, true,
    'independent alert classes do not suppress each other');
  assert.equal((await call('invalid_webhook_signature', true)).rows[0].queued, true,
    'test-mode alert dedupe keys remain separate from live alerts');
  await assert.rejects(call('arbitrary_text'), /INVALID_SUBSCRIPTION_ALERT_TYPE/);
  await assert.rejects(call('paid_but_not_active', false, 'not-an-email'), /INVALID_SUBSCRIPTION_ALERT_RECIPIENT/);

  const outbox = (await db.query(`select event_key,recipient_email,email_payload,status,retryable
    from public.studioflow_transactional_email_outbox order by event_key`)).rows;
  assert.equal(outbox.length, 3);
  assert.ok(outbox.every((row) => row.recipient_email === 'ops@example.test'));
  assert.ok(outbox.every((row) => row.status === 'failed' && row.retryable));
  assert.ok(outbox.every((row) => !JSON.stringify(row.email_payload).match(/pay_|order_|@example\.test/)),
    'operational alert payloads contain no payment/order references or recipient echo');
  console.log('PASS: operational alert SQL applies, grants are service-only, alert classes/modes deduplicate hourly, and payloads contain no customer/payment identifiers.');
} finally {
  await db.close();
}
