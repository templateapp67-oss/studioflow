import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const fixture = JSON.parse(readFileSync('scripts/fixtures/production-sourceless-migrations.json', 'utf8'));
const history = JSON.parse(readFileSync('docs/integrations/restored-supabase-history.json', 'utf8'));
const supplemental = JSON.parse(readFileSync('docs/integrations/release-pending-migrations.json', 'utf8'));
const observed = JSON.parse(readFileSync('docs/integrations/observed-production-migration-applications.json', 'utf8'));

const appliedVersions = new Set([
  ...(history.applied_versions || []),
  ...(history.post_export_applied_versions || []).map(record => record.version),
  ...(observed.migrations || []).map(record => record.version),
]);
const pendingByFile = new Map();
for (const record of history.release_pending_migrations || []) {
  pendingByFile.set(record.file, record.status || 'pending');
}
for (const record of supplemental.migrations || []) {
  pendingByFile.set(record.file, supplemental.status || record.status || 'pending');
}

function walkSql(root) {
  const stat = statSync(root, { throwIfNoEntry: false });
  if (!stat) return [];
  if (stat.isFile()) return root.endsWith('.sql') ? [root] : [];
  if (!stat.isDirectory()) return [];
  return readdirSync(root, { withFileTypes: true })
    .flatMap(entry => walkSql(join(root, entry.name)));
}

const files = [
  ...['supabase/migrations', 'supabase/pending-features', 'supabase/reconciled-migrations',
    'supabase/superseded-migrations', 'supabase/rollback', 'backend']
    .flatMap(walkSql),
].sort();
const sqlByFile = new Map(files.map(file => [
  file,
  readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\r\n]*/g, ' '),
]));

// Keep these patterns literal and capture identifiers for comparison; avoid building a RegExp from fixture data.
const functionDefinitionPattern = /\bcreate\s+(?:or\s+replace\s+)?function\s+(?:(?:public)\s*\.\s*)?"?([a-z_][a-z0-9_]*)"?\s*\(/gi;
const tableDefinitionPattern = /\bcreate\s+(?:unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?(?:(?:public)\s*\.\s*)?"?([a-z_][a-z0-9_]*)"?/gi;
function definitionSources(pattern, name) {
  const expected = name.toLowerCase();
  return [...sqlByFile]
    .filter(([, sql]) => [...sql.matchAll(pattern)].some(match => match[1].toLowerCase() === expected))
    .map(([file]) => file);
}
function functionDefinitionSources(name) {
  return definitionSources(functionDefinitionPattern, name);
}
function tableDefinitionSources(name) {
  return definitionSources(tableDefinitionPattern, name);
}
function classify(file) {
  const migration = file.match(/^supabase\/migrations\/(\d{14})_.+\.sql$/);
  if (migration) {
    const version = migration[1];
    if (appliedVersions.has(version)) return 'ledger-applied source (audit still found object absent)';
    const fileName = file.split('/').at(-1);
    if (pendingByFile.has(fileName)) return `release-pending: ${pendingByFile.get(fileName)}`;
    return 'active migration source not classified by release ledger';
  }
  if (/^supabase\/migrations\/[^/]+\.sql$/.test(file)) return 'non-timestamped helper (not in migration chain)';
  if (file.startsWith('supabase/pending-features/')) return 'feature draft (not in executable migration chain)';
  if (file.startsWith('supabase/reconciled-migrations/')) return 'reconciliation archive';
  if (file.startsWith('supabase/superseded-migrations/')) return 'superseded source';
  if (file.startsWith('supabase/rollback/')) return 'rollback source';
  if (file.startsWith('backend/')) return 'backend SQL script (not an executable Supabase migration)';
  return 'unclassified SQL source';
}

const conditionalInstallNotes = new Map([
  ['get_branch_available_slots', 'The applied 20261127143100 source replaces this RPC only when it already exists; it does not create the missing function. The full body remains in the branch feature draft.'],
  ['studioflow_owner_walk_in', 'The applied 20261114115141 source creates this wrapper only when studioflow_private.owner_walk_in exists; the private implementation is in feature/backend SQL sources.'],
]);
const explicitDisposition = new Map([
  ['studioflow_accounts_backup', 'Optional runbook object; do not provision unless the snapshot schedule and service-role-only contract are explicitly approved.'],
  ['studioflow_clinic_service_audit', 'Backend-only trigger dependency; requires a reviewed timestamped migration before the clinic service-change workflow is enabled.'],
]);

function rpcDisposition(name, sources) {
  if (!sources.length) return 'NEW SQL DEFINITION REQUIRED';
  if (conditionalInstallNotes.has(name)) return 'CONDITIONAL ACTIVE SOURCE; definition still needed when absent';
  if (name.startsWith('studioflow_ziya_')) return 'QUARANTINED draft; do not activate until the documented compatibility redesign and demo-approval checks are complete';
  const executable = sources.some(file => /^supabase\/migrations\/\d{14}_.+\.sql$/.test(file));
  if (executable) return 'Definition exists in active migration source; verify ledger status and deploy only through reviewed release';
  return 'Definition exists only in draft/backend/archive source; promote only after compatibility/security review';
}
function relationDisposition(name, sources) {
  if (!sources.length) return 'NEW TABLE DEFINITION REQUIRED';
  if (explicitDisposition.has(name)) return explicitDisposition.get(name);
  if (sources.some(file => /^supabase\/migrations\/\d{14}_.+\.sql$/.test(file))) {
    return 'DDL exists in active migration source; verify ledger status and deploy only through reviewed release';
  }
  if (name === 'studioflow_owner_expenses') return 'DDL exists in the approved-pending owner-expense migration; not yet applied';
  return 'DDL exists only in draft/backend/helper source; promote only after compatibility/security review';
}

const rpcResults = (fixture.known_absent_rpcs || []).map(name => ({
  name,
  sources: functionDefinitionSources(name),
}));
const relationResults = [
  ...(fixture.known_absent_tables || []),
  ...(fixture.known_absent_backend_tables || []),
].map(name => ({ name, sources: tableDefinitionSources(name) }));

for (const item of rpcResults) {
  assert(item.sources.length > 0,
    `Audit RPC ${item.name} has no SQL function definition in the scanned repository sources.`);
  for (const source of item.sources) {
    if (source.startsWith('supabase/migrations/')) {
      assert.notEqual(classify(source), 'active migration source not classified by release ledger',
        `${item.name} is in an active migration that is missing from the applied/pending ledger: ${source}`);
    }
  }
}
for (const item of relationResults) {
  assert(item.sources.length > 0,
    `Audit relation ${item.name} has no SQL table definition in the scanned repository sources.`);
  for (const source of item.sources) {
    if (source.startsWith('supabase/migrations/')) {
      assert.notEqual(classify(source), 'active migration source not classified by release ledger',
        `${item.name} is in an active migration that is missing from the applied/pending ledger: ${source}`);
    }
  }
}

console.log('AUDIT RPC SOURCE CROSS-REFERENCE');
for (const { name, sources } of rpcResults) {
  console.log(`- ${name}: ${rpcDisposition(name, sources)}`);
  for (const source of sources) console.log(`    ${classify(source)} — ${source}`);
  const note = conditionalInstallNotes.get(name);
  if (note) console.log(`    NOTE: ${note}`);
}
console.log('\nAUDIT RELATION SOURCE CROSS-REFERENCE');
for (const { name, sources } of relationResults) {
  console.log(`- ${name}: ${relationDisposition(name, sources)}`);
  for (const source of sources) console.log(`    ${classify(source)} — ${source}`);
}

const missingRpcDefinitions = rpcResults.filter(item => item.sources.length === 0).map(item => item.name);
const missingRelationDefinitions = relationResults.filter(item => item.sources.length === 0).map(item => item.name);
assert.deepEqual(missingRpcDefinitions, [], 'All audit-listed RPC names must have a cross-referenced SQL source.');
assert.deepEqual(missingRelationDefinitions, [], 'All audit-listed relation names must have a cross-referenced SQL DDL source.');

console.log(`\nPASS: source-cross-referenced ${rpcResults.length} audit RPCs and ${relationResults.length} audit relations; this is repository inventory only, not evidence of live presence/application.`);
