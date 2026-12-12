// Provider webhook concurrency and duplicate-delivery races.
//
// verify-webhook-security.mjs proves the claim/finish ledger is exactly-once
// when deliveries arrive one at a time. Real providers deliver in parallel:
// Razorpay retries a captured payment while the first delivery is still
// running, Meta re-sends a batch, and a crashed worker's claim is retried by a
// second worker. This suite proves the same ledger stays exactly-once under
// concurrent contenders, in two layers:
//
//   1. Offline (always): the checked-in migrations are applied to PGlite and
//      contenders are interleaved in every order that matters — parallel
//      duplicates, reclaimed-crash storms, duplicate finished events, provider
//      isolation, and signature/timestamp boundaries. Any regression in the
//      claim RPC's `on conflict` / guarded `update` shows up here without a
//      database server.
//   2. Parallel PostgreSQL (when STUDIOFLOW_TEST_POSTGRES_URL is a disposable
//      loopback server, or with --postgres-only): N real connections race the
//      same claim. Exactly one must win, which is the property a single
//      connection cannot prove.
//
// The Edge Function side is checked structurally: both public webhooks must
// claim before any side effect and must treat a lost claim as a 200
// acknowledgement instead of retrying work.
//
// Env / flags:
//   --postgres-only                 run only the parallel PostgreSQL layer
//   STUDIOFLOW_TEST_POSTGRES_URL    disposable loopback PostgreSQL URL
//   STUDIOFLOW_DISPOSABLE_POSTGRES  must be "yes" to acknowledge destruction
//   QA_WEBHOOK_CONCURRENCY          contenders per race, default 12
//   QA_WEBHOOK_CONCURRENCY_REPORT_PATH  optional JSON evidence path
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const CLAIM_MIGRATION = 'supabase/migrations/20261127090000_processed_webhook_events.sql';
const RETRY_MIGRATION = 'supabase/migrations/20261129120001_studioflow_razorpay_webhook_retry.sql';
const WEBHOOK_FUNCTIONS = [
  { name: 'razorpay', file: 'supabase/functions/studioflow-payments/index.ts', provider: 'razorpay' },
  { name: 'meta-whatsapp', file: 'supabase/functions/nexora-whatsapp-webhook/index.ts', provider: 'meta_whatsapp' },
];

const postgresOnly = process.argv.includes('--postgres-only');
const contenders = Math.max(2, Number.parseInt(process.env.QA_WEBHOOK_CONCURRENCY || '12', 10) || 12);
const reportPath = process.env.QA_WEBHOOK_CONCURRENCY_REPORT_PATH || '';
const report = {
  schemaVersion: 1,
  kind: 'studioflow-provider-webhook-concurrency',
  contenders,
  layers: { offline: { status: 'NOT_RUN' }, postgres: { status: 'NOT_RUN', reason: 'STUDIOFLOW_TEST_POSTGRES_URL unset' } },
  checks: [],
};
let checks = 0;
let failures = 0;

function saveReport() {
  if (!reportPath) return;
  report.checks = report.checks.slice(0, 500);
  report.summary = {
    checks,
    failures,
    offline: report.layers.offline.status,
    postgres: report.layers.postgres.status,
  };
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
}
function ok(layer, name, detail) {
  checks += 1;
  report.checks.push({ layer, check: name, status: 'PASS', detail });
  console.log(`PASS: [${layer}] ${name}${detail ? ` — ${detail}` : ''}`);
}
function fail(layer, name, error) {
  failures += 1;
  report.checks.push({ layer, check: name, status: 'FAIL', detail: error.message });
  throw error;
}
async function check(layer, name, fn) {
  try {
    const detail = await fn();
    ok(layer, name, detail);
  } catch (error) {
    fail(layer, name, error);
  }
}

// ---------------------------------------------------------------------------
// Layer 1: offline claim-ledger races on PGlite
// ---------------------------------------------------------------------------
async function offlineLayer() {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  await db.exec('create role anon nologin; create role authenticated nologin; create role service_role nologin;');
  await db.exec(readFileSync(CLAIM_MIGRATION, 'utf8'));
  await db.exec(readFileSync(RETRY_MIGRATION, 'utf8'));

  const nowSeconds = () => Math.floor(Date.now() / 1000);
  const claim = async (provider, eventId, createdAt = nowSeconds(), tolerance = 300) => {
    const { rows } = await db.query(
      'select public.studioflow_claim_webhook_event($1,$2,$3,$4::timestamptz,$5) as result',
      [provider, eventId, 'payment_link.paid', createdAt === null ? null : new Date(createdAt * 1000).toISOString(), tolerance],
    );
    return rows[0].result;
  };
  const finish = (provider, eventId, status) =>
    db.query('select public.studioflow_finish_webhook_event($1,$2,$3)', [provider, eventId, status]);
  const status = async (provider, eventId) => {
    const { rows } = await db.query('select status from public.processed_webhook_events where provider = $1 and event_id = $2', [provider, eventId]);
    return rows[0]?.status ?? null;
  };
  const rowCount = async (provider, eventId) => {
    const { rows } = await db.query('select count(*)::int as n from public.processed_webhook_events where provider = $1 and event_id = $2', [provider, eventId]);
    return rows[0].n;
  };

  // A burst of duplicates for a brand new event: exactly one claim wins and the
  // ledger keeps a single row (unique constraint, not application logic).
  await check('offline', 'duplicate burst yields exactly one winner and one ledger row', async () => {
    const results = [];
    for (let index = 0; index < contenders; index += 1) results.push(await claim('razorpay', 'evt-dup-burst'));
    const winners = results.filter((result) => result.claimed);
    assert.equal(winners.length, 1, `expected exactly one claim, received ${winners.length}`);
    assert.deepEqual(winners[0], { claimed: true, reason: null });
    assert.ok(results.filter((result) => !result.claimed).every((result) => result.reason === 'duplicate' || result.reason === 'in_progress'),
      'every loser is refused as duplicate/in_progress');
    assert.equal(await rowCount('razorpay', 'evt-dup-burst'), 1, 'no duplicate ledger rows');
    return `${contenders} contenders, 1 winner`;
  });

  // A worker that crashed after claiming: after the 10 minute lease, a burst of
  // retries must produce exactly one reclaim, never two workers doing the work.
  await check('offline', 'crashed-claim reclaim storm elects exactly one worker', async () => {
    assert.deepEqual(await claim('meta_whatsapp', 'msg-crash-storm'), { claimed: true, reason: null });
    await db.query("update public.processed_webhook_events set received_at = now() - interval '11 minutes' where event_id = 'msg-crash-storm'");
    const results = [];
    for (let index = 0; index < contenders; index += 1) results.push(await claim('meta_whatsapp', 'msg-crash-storm'));
    const reclaims = results.filter((result) => result.claimed);
    assert.equal(reclaims.length, 1, `expected exactly one reclaim, received ${reclaims.length}`);
    assert.deepEqual(reclaims[0], { claimed: true, reason: 'reclaimed' });
    assert.ok(results.filter((result) => !result.claimed).every((result) => result.reason === 'duplicate'), 'losers see the live claim');
    return `${contenders} reclaimers, 1 winner`;
  });

  // A completed event never becomes claimable again, no matter how many
  // provider retries arrive afterwards.
  await check('offline', 'processed event is permanently duplicate for a retry burst', async () => {
    await claim('razorpay', 'evt-processed-storm');
    await finish('razorpay', 'evt-processed-storm', 'processed');
    const results = [];
    for (let index = 0; index < contenders; index += 1) results.push(await claim('razorpay', 'evt-processed-storm'));
    assert.ok(results.every((result) => !result.claimed && result.reason === 'duplicate'), 'every retry is a duplicate');
    assert.equal(await status('razorpay', 'evt-processed-storm'), 'processed', 'ledger status is unchanged');
    return `${contenders} retries refused`;
  });

  // Concurrent finishes of the same claim are idempotent and cannot resurrect
  // a processed row or downgrade it after the fact.
  await check('offline', 'parallel finish calls are idempotent', async () => {
    await claim('razorpay', 'evt-finish-race');
    await Promise.all(Array.from({ length: contenders }, () => finish('razorpay', 'evt-finish-race', 'processed')));
    assert.equal(await status('razorpay', 'evt-finish-race'), 'processed');
    await finish('razorpay', 'evt-finish-race', 'failed');
    assert.equal(await status('razorpay', 'evt-finish-race'), 'processed', 'a late failure cannot overwrite a processed row');
    return `${contenders} finish calls`;
  });

  // The same provider event id under two providers is two independent
  // deliveries; provider isolation must not collapse them.
  await check('offline', 'identical event ids stay isolated per provider', async () => {
    const shared = 'evt-shared-id';
    const razorpay = await claim('razorpay', shared);
    const whatsapp = await claim('meta_whatsapp', shared);
    assert.equal(razorpay.claimed, true);
    assert.equal(whatsapp.claimed, true);
    assert.equal(await rowCount('razorpay', shared), 1);
    assert.equal(await rowCount('meta_whatsapp', shared), 1);
    return 'two providers, two claims';
  });

  // Independent events must all proceed: the ledger must not serialise
  // unrelated traffic into false duplicates.
  await check('offline', 'independent events all claim', async () => {
    const results = await Promise.all(
      Array.from({ length: contenders }, (_, index) => claim(index % 2 ? 'razorpay' : 'meta_whatsapp', `evt-independent-${index}`)),
    );
    assert.ok(results.every((result) => result.claimed), 'every distinct event is claimed');
    return `${contenders} distinct events`;
  });

  // Failed deliveries are retryable exactly once at a time.
  await check('offline', 'failed delivery retry elects one worker', async () => {
    await claim('meta_whatsapp', 'msg-failed-retry');
    await finish('meta_whatsapp', 'msg-failed-retry', 'failed');
    const results = [];
    for (let index = 0; index < contenders; index += 1) results.push(await claim('meta_whatsapp', 'msg-failed-retry'));
    const winners = results.filter((result) => result.claimed);
    assert.equal(winners.length, 1, `expected one retry winner, received ${winners.length}`);
    assert.deepEqual(winners[0], { claimed: true, reason: 'reclaimed' });
    return 'one retry winner';
  });

  // Razorpay's retry window and future-skew guard must both hold under bursts.
  await check('offline', 'razorpay retry window and skew guard hold under bursts', async () => {
    const stale = await claim('razorpay', 'evt-stale-burst', nowSeconds() - 7200);
    assert.deepEqual(stale, { claimed: false, reason: 'stale' });
    const future = await claim('razorpay', 'evt-future-burst', nowSeconds() + 7200);
    assert.deepEqual(future, { claimed: false, reason: 'future' });
    const delayed = await claim('razorpay', 'evt-delayed-burst', nowSeconds() - 7200, 86400);
    assert.equal(delayed.claimed, true, 'documented retry window is accepted');
    const skewed = await claim('razorpay', 'evt-skew-burst', nowSeconds() + 900, 86400);
    assert.deepEqual(skewed, { claimed: false, reason: 'future' }, 'widening the retry window never widens future skew');
    return 'stale/future boundaries enforced';
  });

  // An empty or unknown event id must never create a ledger row that could
  // swallow a later legitimate delivery.
  await check('offline', 'invalid claims never poison the ledger', async () => {
    const before = (await db.query('select count(*)::int as n from public.processed_webhook_events')).rows[0].n;
    await assert.rejects(() => claim('razorpay', ''));
    await assert.rejects(() => claim('razorpay', 'x'.repeat(257)));
    await assert.rejects(() => db.query("select public.studioflow_claim_webhook_event('bogus', 'evt-1', null, null, 300)"));
    const after = (await db.query('select count(*)::int as n from public.processed_webhook_events')).rows[0].n;
    assert.equal(after, before, 'rejected claims leave the ledger untouched');
    return 'three invalid claims rejected';
  });

  await db.close();

  // Edge Function structure: claim before side effects, duplicate -> 200.
  await check('offline', 'both webhooks claim before side effects and acknowledge duplicates', async () => {
    for (const webhook of WEBHOOK_FUNCTIONS) {
      const source = readFileSync(webhook.file, 'utf8');
      const claimIndex = source.indexOf('await claimWebhookEvent(');
      assert.ok(claimIndex > 0, `${webhook.file} calls claimWebhookEvent`);
      assert.equal(
        (source.match(/claimWebhookEvent\(/g) || []).length,
        1,
        `${webhook.file} claims exactly once per delivery`,
      );
      assert.match(
        source,
        /claim\.claimed|claim\?\.claimed|!claim\.claimed/,
        `${webhook.file} branches on the claim result`,
      );
      const duplicateIndex = source.search(/reason\s*===\s*['"](duplicate|in_progress)['"]/);
      assert.ok(duplicateIndex > claimIndex, `${webhook.file} handles duplicate/in_progress claims after claiming`);
      const nextAwait = source.indexOf('await ', claimIndex + 'await claimWebhookEvent('.length);
      assert.ok(
        nextAwait === -1 || duplicateIndex < nextAwait,
        `${webhook.file} acknowledges a duplicate before any further awaited work`,
      );
      const finishIndex = source.indexOf('finishWebhookEvent(');
      assert.ok(finishIndex > claimIndex, `${webhook.file} finishes only after claiming`);
      assert.ok(
        source.includes(`provider:'${webhook.provider}'`) || source.includes(`provider: '${webhook.provider}'`),
        `${webhook.file} claims under provider ${webhook.provider}`,
      );
    }
    return `${WEBHOOK_FUNCTIONS.length} webhook functions`;
  });
}

// ---------------------------------------------------------------------------
// Layer 2: real parallel PostgreSQL contenders
// ---------------------------------------------------------------------------
async function postgresLayer() {
  const input = process.env.STUDIOFLOW_TEST_POSTGRES_URL;
  assert.ok(input, 'STUDIOFLOW_TEST_POSTGRES_URL is required for the parallel PostgreSQL layer');
  const url = new URL(input);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol), 'a PostgreSQL URL is required');
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'refusing a non-loopback PostgreSQL host');
  assert.equal(url.pathname, '/postgres', 'connect to the postgres maintenance database on a disposable server');
  assert.equal(process.env.STUDIOFLOW_DISPOSABLE_POSTGRES, 'yes', 'explicitly acknowledge the entire server is disposable');

  const pg = (await import('pg')).default;
  const dbName = `studioflow_webhook_race_${crypto.randomUUID().replace(/-/g, '')}`;
  const dbUrl = new URL(url);
  dbUrl.pathname = `/${dbName}`;
  const admin = new pg.Client({ connectionString: url.toString() });
  const clients = [];
  const createdRoles = [];
  let createdDb = false;

  const connect = async () => {
    const client = new pg.Client({ connectionString: dbUrl.toString() });
    await client.connect();
    clients.push(client);
    await client.query("set statement_timeout='20s'; set lock_timeout='15s'");
    return client;
  };
  const claimOn = async (client, provider, eventId, createdAtSeconds) => {
    const { rows } = await client.query(
      "select public.studioflow_claim_webhook_event($1,$2,$3,$4::timestamptz,$5) as result",
      [provider, eventId, 'payment_link.paid', new Date(createdAtSeconds * 1000).toISOString(), 300],
    );
    return rows[0].result;
  };
  const finishOn = (client, provider, eventId, status) =>
    client.query('select public.studioflow_finish_webhook_event($1,$2,$3)', [provider, eventId, status]);

  try {
    await admin.connect();
    const meta = (await admin.query(
      "select current_database() db, (select rolsuper from pg_roles where rolname=current_user) super, current_setting('server_version_num')::int version, inet_server_addr()::text address",
    )).rows[0];
    assert.equal(meta.db, 'postgres', 'connected to the maintenance database');
    assert.equal(meta.super, true, 'temporary database creation requires a disposable superuser');
    assert.ok(meta.version >= 150000, `PostgreSQL 15+ required, received ${meta.version}`);
    assert.ok(['127.0.0.1/32', '127.0.0.1', '::1/128', '::1'].includes(meta.address), 'server must itself be loopback');
    // Both disposable PostgreSQL suites use the same cluster-wide roles.
    // Hold the lock on the maintenance connection through database and role cleanup.
    await admin.query("set lock_timeout = '90s'");
    await admin.query("select pg_advisory_lock(hashtext('studioflow-disposable-test-roles'))");
    await admin.query('reset lock_timeout');
    for (const role of ['anon', 'authenticated', 'service_role']) {
      const existing = await admin.query('select 1 from pg_roles where rolname = $1', [role]);
      if (!existing.rowCount) {
        await admin.query(`create role ${role} nologin`);
        createdRoles.push(role);
      }
    }
    await admin.query(`create database ${dbName}`);
    createdDb = true;

    // `setup` stays the disposable superuser (needed only to seed a crashed
    // claim); every contender runs as service_role, the only role the claim
    // RPC is granted to.
    const setup = await connect();
    await setup.query(readFileSync(CLAIM_MIGRATION, 'utf8'));
    await setup.query(readFileSync(RETRY_MIGRATION, 'utf8'));
    const now = Math.floor(Date.now() / 1000);
    const serviceWorkers = async () => {
      const pool = await Promise.all(Array.from({ length: contenders }, () => connect()));
      for (const worker of pool) await worker.query('set role service_role');
      return pool;
    };

    await check('postgres', `${contenders} parallel connections race one Razorpay event`, async () => {
      const pool = await serviceWorkers();
      const results = await Promise.all(pool.map((worker) => claimOn(worker, 'razorpay', 'evt-pg-parallel', now)));
      const winners = results.filter((result) => result.claimed);
      assert.equal(winners.length, 1, `exactly one parallel claim may win, received ${winners.length}: ${JSON.stringify(results)}`);
      assert.ok(
        results.filter((result) => !result.claimed).every((result) => ['duplicate', 'in_progress'].includes(result.reason)),
        `losing contenders must be refused with duplicate/in_progress: ${JSON.stringify(results.filter((result) => !result.claimed))}`,
      );
      await setup.query('reset role');
      const { rows } = await setup.query("select count(*)::int n from public.processed_webhook_events where event_id = 'evt-pg-parallel'");
      assert.equal(rows[0].n, 1, 'one ledger row survives the parallel race');

      // Parallel finishes followed by a retry burst: processed stays final.
      await Promise.all(pool.map((worker) => finishOn(worker, 'razorpay', 'evt-pg-parallel', 'processed').catch(() => null)));
      const retries = await Promise.all(pool.map((worker) => claimOn(worker, 'razorpay', 'evt-pg-parallel', now)));
      assert.ok(retries.every((result) => !result.claimed && result.reason === 'duplicate'), 'a processed event is never re-claimed');
      return `${contenders} parallel contenders, 1 winner`;
    });

    await check('postgres', 'parallel reclaim after a crashed claim elects one worker', async () => {
      await setup.query('reset role');
      await setup.query("insert into public.processed_webhook_events(provider,event_id,status,received_at) values('meta_whatsapp','msg-pg-crash','claimed', now() - interval '11 minutes')");
      const pool = await serviceWorkers();
      const results = await Promise.all(pool.map((worker) => claimOn(worker, 'meta_whatsapp', 'msg-pg-crash', now)));
      const winners = results.filter((result) => result.claimed);
      assert.equal(winners.length, 1, `exactly one reclaim winner expected, received ${winners.length}: ${JSON.stringify(results)}`);
      assert.deepEqual(winners[0], { claimed: true, reason: 'reclaimed' });
      return `${contenders} parallel reclaimers`;
    });

    await check('postgres', 'parallel claims across both providers stay isolated', async () => {
      const pool = await serviceWorkers();
      const results = await Promise.all(pool.map((worker, index) =>
        claimOn(worker, index % 2 ? 'razorpay' : 'meta_whatsapp', `evt-pg-mixed-${Math.floor(index / 2)}`, now)));
      // Each id is claimed once per provider, so paired contenders both win.
      assert.equal(results.filter((result) => result.claimed).length, contenders, `both providers claim the same id independently: ${JSON.stringify(results)}`);
      return `${contenders} mixed-provider claims`;
    });
  } finally {
    for (const client of clients) await client.end().catch(() => {});
    if (createdDb) await admin.query(`drop database if exists ${dbName} with (force)`).catch(() => {});
    for (const role of createdRoles) await admin.query(`drop role if exists ${role}`).catch(() => {});
    await admin.end().catch(() => {});
  }
}

try {
  if (!postgresOnly) {
    await offlineLayer();
    report.layers.offline.status = 'PASS';
  }
  if (process.env.STUDIOFLOW_TEST_POSTGRES_URL) {
    try {
      await postgresLayer();
      report.layers.postgres.status = 'PASS';
      report.layers.postgres.reason = undefined;
    } catch (error) {
      report.layers.postgres.status = 'FAIL';
      report.layers.postgres.reason = error.message;
      throw error;
    }
  } else if (postgresOnly) {
    throw new Error('--postgres-only requires STUDIOFLOW_TEST_POSTGRES_URL');
  } else {
    report.layers.postgres.status = 'SKIPPED';
    console.log('SKIPPED: [postgres] parallel claim race requires STUDIOFLOW_TEST_POSTGRES_URL (disposable loopback server); the dedicated CI job supplies one.');
  }
} catch (error) {
  saveReport();
  console.error(`FAIL: provider webhook concurrency: ${error.message}`);
  process.exit(1);
}

report.status = 'PASS';
saveReport();
const layers = [report.layers.offline.status, report.layers.postgres.status].filter((value) => value !== 'NOT_RUN');
console.log(`\nProvider webhook concurrency passed ${checks} checks (${layers.join(' + ')}).`);
