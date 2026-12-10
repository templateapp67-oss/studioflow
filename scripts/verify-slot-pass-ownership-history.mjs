import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const migrationPath = 'supabase/migrations/20261210120500_studioflow_slot_pass_ownership_history.sql';
const migration = readFileSync(migrationPath, 'utf8').replace(/\r\n?/g, '\n');
const manifest = JSON.parse(readFileSync('docs/integrations/observed-production-migration-applications.json', 'utf8'));
const record = manifest.migrations.find(item => item.version === '20261210120500');

assert.ok(record, 'observation manifest entry exists');
assert.equal(record.file, '20261210120500_studioflow_slot_pass_ownership_history.sql');
assert.equal(record.database_statement_count, 8, 'production stores eight statements for this migration');
assert.equal(record.evidence_kind, 'direct_supabase_read_only_migration_table');
assert.equal(record.direct_sql_verification, 'verified_read_only');
assert.equal(record.prior_cli_evidence?.url,
  'https://github.com/templateapp67-oss/studioflow/actions/runs/48555570615/job/149198645173');
assert.equal(record.static_verification, 'scripts/verify-slot-pass-ownership-history.mjs');
const gitBlobSha = createHash('sha1')
  .update('blob ' + Buffer.byteLength(migration) + '\0')
  .update(migration)
  .digest('hex');
assert.equal(gitBlobSha, record.git_blob_sha, 'manifest hash matches the exact SQL source blob');

assert.equal((migration.match(/^begin;$/gim) || []).length, 1, 'one explicit transaction begins');
assert.equal((migration.match(/^commit;$/gim) || []).length, 1, 'one explicit transaction commits');
assert.match(migration, /add column if not exists owner_id_at_issue uuid/i);
assert.match(migration, /add column if not exists customer_id_at_issue uuid/i);
assert.match(migration, /and pass\.owner_id_at_issue is null/i, 'backfill only fills rows without an owner issuance snapshot');
assert.match(migration, /security definer\s+set search_path\s*=\s*''/i);
assert.match(migration, /new\.slot_revision[\s\S]*?new\.slot_pass_code/i);
assert.match(migration, /pass\.revision = new\.slot_revision[\s\S]*?pass\.code = new\.slot_pass_code[\s\S]*?pass\.owner_id_at_issue is null/i);
assert.match(migration, /revoke all on function studioflow_private\.capture_booking_pass_ownership\(\)\s+from public, anon, authenticated/i);
assert.match(migration, /drop trigger if exists studioflow_capture_booking_pass_ownership/i);
assert.match(migration, /after insert or update on public\.studioflow_bookings/i);
assert.match(migration, /for each row when \(new\.slot_pass_code is not null\)/i);

const db = new PGlite();
const ownerA = '71000000-0000-4000-8000-000000000001';
const customerA = '71000000-0000-4000-8000-000000000002';
const ownerB = '71000000-0000-4000-8000-000000000003';
const customerB = '71000000-0000-4000-8000-000000000004';
const bookingBackfill = '72000000-0000-4000-8000-000000000001';
const bookingPreserved = '72000000-0000-4000-8000-000000000002';
const bookingUpdate = '72000000-0000-4000-8000-000000000003';
const bookingInsert = '72000000-0000-4000-8000-000000000004';
const at = '2030-01-01T10:00:00.000Z';

try {
  await db.exec([
    'create role anon;',
    'create role authenticated;',
    'create role service_role;',
    'create schema studioflow_private;',
    'create table public.studioflow_bookings (id uuid primary key, owner_id uuid not null, customer_id uuid, slot_revision integer not null default 1, slot_pass_code text);',
    'create table public.studioflow_booking_slot_passes (booking_id uuid not null references public.studioflow_bookings(id) on delete cascade deferrable initially deferred, code text not null, revision integer not null, starts_at timestamptz not null, ends_at timestamptz not null, issued_at timestamptz not null default now(), invalidated_at timestamptz, invalidated_reason text, primary key (booking_id, revision), unique (code));',
  ].join('\n'));
  await db.query(
    'insert into public.studioflow_bookings(id,owner_id,customer_id,slot_revision,slot_pass_code) values ($1,$2,$3,1,$4),($5,$6,$7,1,$8),($9,$2,$3,1,null)',
    [bookingBackfill,ownerA,customerA,'PASS-BACKFILL',bookingPreserved,ownerB,customerB,'PASS-PRESERVED',bookingUpdate],
  );
  await db.query(
    'insert into public.studioflow_booking_slot_passes(booking_id,code,revision,starts_at,ends_at) values ($1,$2,1,$3::timestamptz,$3::timestamptz + interval \'1 hour\'),($4,$5,1,$3::timestamptz,$3::timestamptz + interval \'1 hour\')',
    [bookingBackfill,'PASS-BACKFILL',at,bookingPreserved,'PASS-PRESERVED'],
  );

  await db.exec(migration);
  const readPass = async code => (await db.query(
    'select owner_id_at_issue,customer_id_at_issue from public.studioflow_booking_slot_passes where code=$1',
    [code],
  )).rows[0];
  let backfilled = await readPass('PASS-BACKFILL');
  assert.equal(backfilled.owner_id_at_issue, ownerA);
  assert.equal(backfilled.customer_id_at_issue, customerA);
  let preserved = await readPass('PASS-PRESERVED');
  assert.equal(preserved.owner_id_at_issue, ownerB, 'legacy snapshot is initialized from the booking owner');
  assert.equal(preserved.customer_id_at_issue, customerB, 'legacy snapshot is initialized from the booking customer');

  // Simulate a previously captured immutable snapshot differing from current
  // associations; a later retry/re-application must not rewrite either value.
  await db.query(
    'update public.studioflow_booking_slot_passes set owner_id_at_issue=$1,customer_id_at_issue=$2 where code=$3',
    [ownerA,customerA,'PASS-PRESERVED'],
  );
  await db.exec(migration);
  backfilled = await readPass('PASS-BACKFILL');
  assert.equal(backfilled.owner_id_at_issue, ownerA);
  assert.equal(backfilled.customer_id_at_issue, customerA);
  preserved = await readPass('PASS-PRESERVED');
  assert.equal(preserved.owner_id_at_issue, ownerA, 'existing issuance owner snapshot is not overwritten on re-apply');
  assert.equal(preserved.customer_id_at_issue, customerA, 'existing issuance customer snapshot is not overwritten on re-apply');

  await db.query(
    'insert into public.studioflow_booking_slot_passes(booking_id,code,revision,starts_at,ends_at) values ($1,$2,2,$3::timestamptz,$3::timestamptz + interval \'1 hour\')',
    [bookingUpdate,'PASS-REV2',at],
  );
  await db.query(
    'update public.studioflow_bookings set slot_revision=2,slot_pass_code=$1 where id=$2',
    ['PASS-REV2',bookingUpdate],
  );
  let updated = await readPass('PASS-REV2');
  assert.equal(updated.owner_id_at_issue, ownerA);
  assert.equal(updated.customer_id_at_issue, customerA);
  await db.query(
    'update public.studioflow_bookings set owner_id=$1,customer_id=$2 where id=$3',
    [ownerB,customerB,bookingUpdate],
  );
  updated = await readPass('PASS-REV2');
  assert.equal(updated.owner_id_at_issue, ownerA, 'same revision/code changes cannot rewrite issuance owner');
  assert.equal(updated.customer_id_at_issue, customerA, 'same revision/code changes cannot rewrite issuance customer');

  await db.exec('begin');
  await db.query(
    'insert into public.studioflow_booking_slot_passes(booking_id,code,revision,starts_at,ends_at) values ($1,$2,1,$3::timestamptz,$3::timestamptz + interval \'1 hour\')',
    [bookingInsert,'PASS-INSERT',at],
  );
  await db.query(
    'insert into public.studioflow_bookings(id,owner_id,customer_id,slot_revision,slot_pass_code) values ($1,$2,$3,1,$4)',
    [bookingInsert,ownerB,customerB,'PASS-INSERT'],
  );
  await db.exec('commit');
  const inserted = await readPass('PASS-INSERT');
  assert.equal(inserted.owner_id_at_issue, ownerB);
  assert.equal(inserted.customer_id_at_issue, customerB);

  const privileges = (await db.query(
    "select has_function_privilege('anon','studioflow_private.capture_booking_pass_ownership()','execute') as anon_can_execute, has_function_privilege('authenticated','studioflow_private.capture_booking_pass_ownership()','execute') as authenticated_can_execute, has_function_privilege('service_role','studioflow_private.capture_booking_pass_ownership()','execute') as service_can_execute",
  )).rows[0];
  assert.deepEqual(privileges, { anon_can_execute:false, authenticated_can_execute:false, service_can_execute:false });

  console.log('PASS: exact 20261210120500 SQL executes in isolated PGlite; repeat application is safe; existing snapshots backfill once and remain preserved; INSERT/UPDATE pass issuance snapshots are captured; direct function execution is revoked. This is local fixture evidence only, not production SQL verification.');
} finally {
  await db.close();
}
