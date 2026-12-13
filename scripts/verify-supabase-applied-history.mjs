import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';

// This inventory comes from the owner's production history export, not from
// a generated fixture catalog. Never mark remote migrations applied here.
const manifest = JSON.parse(readFileSync('docs/integrations/restored-supabase-history.json', 'utf8'));
const directory = 'supabase/migrations';
const files = readdirSync(directory).filter(name => /^\d+_.+\.sql$/.test(name));
const postExportVersions = (manifest.post_export_applied_versions ?? []).map(record => record.version);
assert.equal(new Set(postExportVersions).size, postExportVersions.length,
  'Duplicate post-export applied migration history records.');
const byVersion = new Map();
for (const file of files) {
  const version = file.split('_', 1)[0];
  assert(!byVersion.has(version), `Duplicate migration version: ${version}`);
  byVersion.set(version, file);
}
assert.equal(new Set(manifest.applied_versions).size, manifest.applied_versions_in_export);
for (const version of manifest.applied_versions) {
  assert(byVersion.has(version), `Missing recorded applied migration: ${version}`);
}
for (const record of manifest.post_export_applied_versions ?? []) {
  const expectedName = `${record.version}_${record.name}.sql`;
  assert.equal(byVersion.get(record.version), expectedName,
    `Missing recorded post-export applied migration: ${expectedName}`);
}
for (const alias of manifest.reconciled_aliases ?? []) {
  assert(!files.includes(alias.removed_file), `Duplicate historical alias reintroduced: ${alias.removed_file}`);
  assert(files.includes(alias.canonical_file), `Missing canonical alias target: ${alias.canonical_file}`);
  const appliedVersions = new Set([
    ...manifest.applied_versions,
    ...(manifest.post_export_applied_versions ?? []).map(record => record.version),
  ]);
  assert(appliedVersions.has(alias.canonical_file.split('_', 1)[0]),
    `Alias target is not recorded applied: ${alias.canonical_file}`);
  if (alias.archived_file) {
    assert(!files.includes(alias.archived_file.split('/').at(-1)), `Archived alias is active: ${alias.archived_file}`);
    const archived = readFileSync(alias.archived_file, 'utf8').replace(/\r\n?/g, '\n');
    assert.equal(createHash('sha256').update(archived).digest('hex'), alias.removed_file_sha256,
      `Archived alias source changed: ${alias.archived_file}`);
  }
}
for (const record of manifest.restored) {
  const expectedName = `${record.version}_${record.name}.sql`;
  assert.equal(byVersion.get(record.version), expectedName);
  // Git stores these tracked SQL sources with LF. Normalize Windows checkout
  // CRLFs before comparing against the owner's exported source hash.
  const content = readFileSync(`${directory}/${expectedName}`, 'utf8').replace(/\r\n?/g, '\n');
  assert.equal(createHash('sha256').update(content).digest('hex'), record.file_sha256,
    `Recorded applied SQL changed: ${expectedName}; use a new additive migration`);
}
const observedProduction = JSON.parse(readFileSync(
  'docs/integrations/observed-production-migration-applications.json', 'utf8'));
assert.equal(observedProduction.project_ref, 'zilwgiuiygqqardzutxi');
assert.equal(observedProduction.status, 'observed_applied_in_production');
const pendingManifest = JSON.parse(readFileSync(
  'docs/integrations/release-pending-migrations.json', 'utf8'));
const pendingFiles = new Set((pendingManifest.migrations ?? []).map(record => record.file));
const observedVersions = (observedProduction.migrations ?? []).map(record => record.version);
assert.equal(new Set(observedVersions).size, observedVersions.length,
  'Duplicate observed production migration versions.');
for (const record of observedProduction.migrations ?? []) {
  const expectedName = `${record.version}_${record.name}.sql`;
  assert.equal(record.file, expectedName);
  assert.equal(byVersion.get(record.version), expectedName,
    `Observed production migration source is missing: ${expectedName}`);
  assert(pendingFiles.has(expectedName),
    `Observed production migration must remain traceable to the protected pending ledger: ${expectedName}`);
  const hasDirectDatabaseEvidence =
    Number.isInteger(record.database_statement_count) && record.database_statement_count > 0;
  const hasProtectedCliHistoryEvidence =
    record.database_statement_count === null &&
    record.evidence_kind === 'protected_production_cli_history' &&
    /^https:\/\/github\.com\/[^/]+\/[^/]+\/actions\/runs\/\d+\/job\/\d+$/.test(record.evidence_url || '') &&
    Number.isFinite(Date.parse(record.observed_at || '')) &&
    record.direct_sql_verification === 'pending_permission' &&
    typeof record.static_verification === 'string' &&
    /^scripts\/verify-[a-z0-9-]+\.mjs$/.test(record.static_verification);
  assert(hasDirectDatabaseEvidence || hasProtectedCliHistoryEvidence,
    'Observed production migration requires a positive direct statement count or explicit protected CLI-only evidence with direct SQL pending: '+record.file);
  if (record.version === '20261210120500') {
    assert.equal(record.database_statement_count, 8,
      'Production migration history stores eight statements for 20261210120500.');
    assert.equal(record.evidence_kind, 'direct_supabase_read_only_migration_table');
    assert.equal(record.direct_sql_verification, 'verified_read_only');
    assert.equal(record.prior_cli_evidence?.url,
      'https://github.com/templateapp67-oss/studioflow/actions/runs/48555570615/job/149198645173');
  }
  if (hasProtectedCliHistoryEvidence) {
    assert.equal(record.static_verification, 'scripts/verify-slot-pass-ownership-history.mjs',
      'CLI-only production observations require the dedicated local SQL fixture verifier.');
  }
  assert(!pendingFiles.has(expectedName),
    `Observed production-applied migration must be excluded from the pending ledger: ${expectedName}`);
  assert(
    (Number.isInteger(record.database_statement_count) && record.database_statement_count > 0) ||
    (record.version === '20261210120500' &&
      record.database_statement_count === null &&
      record.evidence_kind === 'protected_production_cli_history' &&
      record.evidence_url === 'https://github.com/templateapp67-oss/studioflow/actions/runs/48555570615/job/149198645173' &&
      record.observed_at === '2026-12-10T13:45:31.9510917Z' &&
      record.direct_sql_verification === 'A fresh exact-version read-only query returned this version; statement count and full schema state were not queried.') ||
    (record.version === '20261211000100' &&
      record.database_statement_count === null &&
      record.evidence_kind === 'direct_read_only_schema_migrations_query' &&
      record.direct_sql_verification === 'The exact version row was returned by a read-only query of supabase_migrations.schema_migrations; statement count and full schema state were not queried.'),
    'Observed production migration requires a verified statement count or narrowly documented exact-version history evidence: '+record.file);
  const source = readFileSync(`${directory}/${expectedName}`, 'utf8').replace(/\r\n?/g, '\n');
  const gitBlobSha = createHash('sha1')
    .update(`blob ${Buffer.byteLength(source)}\0`)
    .update(source)
    .digest('hex');
  assert.equal(gitBlobSha, record.git_blob_sha,
    `Observed production migration SQL changed: ${expectedName}`);
}
console.log(`PASS: all ${manifest.applied_versions.length} recorded applied versions exist once; ${manifest.restored.length} restored SQL files match their recorded hashes. Live migration execution is not tested; observed production apps are matched to their exact Git blobs.`);
