import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';

const { db } = await createOfflineMigratedDb({ includeSubscriptions: true });
const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const otherUser = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
try {
  await db.exec(readFileSync('supabase/migrations/20261203111354_studioflow_free_forever_plan_fallback.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/20261204120000_marketplace_partner_applications.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/20261219193000_marketplace_partner_review_consent.sql', 'utf8'));
  const reviewSql = 'select public.studioflow_request_marketplace_partner_review($1, $2) as result';
  const agreement = 'marketplace-partner-v1';
  await db.query('insert into auth.users(id) values ($1), ($2)', [owner, otherUser]);
  await db.query('insert into public.studioflow_accounts(user_id) values ($1) on conflict do nothing', [owner]);

  await db.exec('set role anon');
  await assert.rejects(db.query('select public.studioflow_request_marketplace_partner()'), { code: '42501' });
  await assert.rejects(db.query(reviewSql, [agreement, true]), { code: '42501' });
  await db.exec('reset role');

  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [otherUser]);
  await db.exec('set role authenticated');
  await assert.rejects(db.query('select public.studioflow_request_marketplace_partner()'), /WORKSPACE_ACCESS_DENIED/);
  await assert.rejects(db.query(reviewSql, [agreement, true]), { code: '42501' });
  await db.exec('reset role');

  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [owner]);
  await db.exec('set role authenticated');
  const sql = 'select public.studioflow_request_marketplace_partner() as result';
  const first = (await db.query(sql)).rows[0].result;
  const second = (await db.query(sql)).rows[0].result;
  assert.equal(first.status, 'pending_review');
  assert.ok(first.requested_at);
  assert.deepEqual(first, second);
  for (const input of [[agreement, false], [agreement, null], ['old-agreement', true], [null, true]]) {
    await assert.rejects(db.query(reviewSql, input), /MARKETPLACE_PARTNER_AGREEMENT_REQUIRED/);
  }
  const review = (await db.query(reviewSql, [agreement, true])).rows[0].result;
  assert.equal(review.status, 'pending_review');
  assert.equal(review.agreement_version, agreement);
  assert.match(review.reference, /^[0-9a-f-]{36}$/);
  assert.ok(review.accepted_at);
  assert.deepEqual((await db.query(reviewSql, [agreement, true])).rows[0].result, review);

  await db.exec('reset role');

  const { rows } = await db.query(`
    select a.owner_id, p.plan_key, p.billing_period, p.price_paise::integer, p.entitlements->>'commission_bps' as commission_bps
    from studioflow_commercial.audit_events a
    join studioflow_commercial.plan_versions p on p.id = a.subject_id
    where a.event_type = 'marketplace_partner.applied'
  `);
  assert.deepEqual(rows, [{
    owner_id: owner, plan_key: 'marketplace_partner', billing_period: 'partner', price_paise: 0, commission_bps: '1000',
  }]);
  assert.deepEqual((await db.query(`
    select owner_id, actor_id, request_key from studioflow_commercial.audit_events
    where event_type = 'marketplace_partner.review_requested'
  `)).rows, [{ owner_id: owner, actor_id: owner, request_key: agreement }]);
  const termCount = (await db.query(
    'select count(*)::integer as count from studioflow_commercial.workspace_terms where owner_id = $1',
    [owner],
  )).rows[0].count;
  assert.equal(termCount, 0);
  const effective = (await db.query(
    'select studioflow_commercial.effective_entitlements($1) as entitlements',
    [owner],
  )).rows[0].entitlements;
  assert.equal(effective.commission_bps, 0);
} finally {
  await db.close();
}
console.log('PASS: owner-only Partner application, versioned offer, retry idempotency, explicit versioned agreement consent, and zero commission before activation.');
