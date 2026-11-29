import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { createOfflineMigratedDb } from './lib/offline-migrated-db.mjs';

const ownerId = '104d41b7-a3e6-4e45-a646-095bcc43ae01';
const otherOwnerId = '104d41b7-a3e6-4e45-a646-095bcc43ae02';
const { db: source } = await createOfflineMigratedDb();
let restored;

try {
  await source.query('insert into auth.users (id, email) values ($1, $2), ($3, $4)', [
    ownerId, 'restore-owner@example.test', otherOwnerId, 'restore-other@example.test',
  ]);
  await source.query(
    `insert into public.studioflow_accounts (user_id, draft, revision)
     values ($1, '{"profile":{"businessName":"Restore fixture"}}'::jsonb, 3)
     on conflict (user_id) do update set draft=excluded.draft, revision=excluded.revision`,
    [ownerId],
  );
  const snapshot = await source.dumpDataDir();
  assert.ok(snapshot.size > 0, 'database snapshot contains the seeded database');
  const account = (db) => db.query(
    'select draft, revision from public.studioflow_accounts where user_id=$1',
    [ownerId],
  );
  const before = await account(source);
  assert.equal(before.rows[0]?.revision, 3);

  await source.query('delete from public.studioflow_accounts where user_id=$1', [ownerId]);
  assert.equal((await account(source)).rows.length, 0, 'source simulates account data loss');

  restored = new PGlite({ loadDataDir: snapshot, extensions: { pgcrypto } });
  assert.deepEqual((await account(restored)).rows, before.rows, 'restore recovers the exact draft and revision');

  await restored.exec('set role authenticated');
  for (const [caller, expectedRows] of [[otherOwnerId, 0], [ownerId, 1]]) {
    await restored.query("select set_config('request.jwt.claim.sub', $1, false)", [caller]);
    assert.equal((await account(restored)).rows.length, expectedRows, 'restored owner RLS stays tenant scoped');
  }
  await restored.exec('reset role');
  console.log('PASS: isolated database backup restores the exact owner draft, revision and tenant access after simulated data loss.');
} finally {
  await restored?.close();
  await source.close();
}
