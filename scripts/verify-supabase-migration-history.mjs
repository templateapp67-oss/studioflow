import assert from 'node:assert/strict';
import {appendFileSync,readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';

const recordedSha256=(path)=>createHash('sha256')
  .update(readFileSync(path,'utf8').replace(/\r\n?/g,'\n'))
  .digest('hex');

const raw=process.env.SUPABASE_MIGRATION_LIST_OUTPUT||'';
const localFiles=readdirSync('supabase/migrations')
  .filter(name=>/^\d{14}_.+\.sql$/.test(name))
  .sort();
const localVersions=localFiles.map(name=>name.slice(0,14));
const localSet=new Set(localVersions);
assert.equal(localSet.size,localVersions.length,'Duplicate local migration timestamps found.');

const history=JSON.parse(readFileSync('docs/integrations/restored-supabase-history.json','utf8'));
const supplementalReleasePending=JSON.parse(readFileSync('docs/integrations/release-pending-migrations.json','utf8'));
// Assert the invariant, not a frozen label. Pinning 'pending_owner_review' made this
// suite pass only while the ledger was stale: all 10 entries it called pending were
// already applied to production, so the check was defending the error.
// What matters is that nothing applied is listed as pending, and a non-empty ledger
// still declares an owner-review state.
if((supplementalReleasePending.migrations||[]).length){
  assert.equal(supplementalReleasePending.status,'pending_owner_review',
    'A non-empty pending ledger must declare its owner-review state.');
}
const pendingInReleaseOrder=[
  ...(history.release_pending_migrations||[]).map(record=>record.file),
  ...(supplementalReleasePending.migrations||[]).map(record=>record.file),
];
const pendingFiles=new Set(pendingInReleaseOrder);
assert.equal(pendingFiles.size,pendingInReleaseOrder.length,'Duplicate active pending migration files.');
assert.equal(new Set(pendingInReleaseOrder.map(file=>file.split('_',1)[0])).size,pendingInReleaseOrder.length,'Duplicate active pending migration versions.');
const approvedPendingVersions=new Set();
for(const record of [...(history.release_pending_migrations||[]),...(supplementalReleasePending.migrations||[])]){
  if(record.status!=='approved_pending_apply') continue;
  assert.equal(record.owner_review,'approved','Reviewed pending migration requires owner approval: '+record.file);
  assert.match(record.approved_at||'',/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/);
  assert.equal(record.file,record.version+'_'+record.name+'.sql');
  assert.match(record.sha256||'',/^[a-f0-9]{64}$/);
  assert.equal(recordedSha256('supabase/migrations/'+record.file),record.sha256,'Approved pending migration source changed: '+record.file);
  approvedPendingVersions.add(record.version);
}


const observedProduction=JSON.parse(readFileSync(
  'docs/integrations/observed-production-migration-applications.json','utf8'));
assert.equal(observedProduction.project_ref,'zilwgiuiygqqardzutxi',
  'Observed production migrations must be tied to the reviewed StudioFlow project.');
assert.equal(observedProduction.status,'observed_applied_in_production');
const observedApplications=observedProduction.migrations||[];
const observedVersions=observedApplications.map(record=>record.version);
assert.equal(new Set(observedVersions).size,observedVersions.length,
  'Duplicate observed production migration versions.');
for(const record of observedApplications){
  assert(/^\d{14}$/.test(record.version),'Invalid observed production migration version.');
  assert.equal(record.file,record.version+'_'+record.name+'.sql',
    'Observed production migration filename and version/name must agree.');
  assert(!pendingFiles.has(record.file),
    'Observed production-applied migrations must be removed from the pending release ledger: '+record.file);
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
  if(record.evidence_kind==='owner_supplied_read_only_migration_table_and_rls_catalog'){
    assert(Number.isInteger(record.database_statement_count) && record.database_statement_count>0,'Owner-supplied migration ledger requires a positive statement count.');
    assert(Array.isArray(record.schema_rls_tables) && record.schema_rls_tables.length>0,'Owner-supplied RLS evidence requires table names.');
    assert.equal(new Set(record.schema_rls_tables).size,record.schema_rls_tables.length,'Duplicate RLS evidence table names.');
    for(const table of record.schema_rls_tables){assert.match(table,/^[a-z][a-z0-9_]*$/,'Invalid RLS evidence table name.');}
    assert.match(record.direct_sql_verification||'',/RLS/i,'RLS evidence must document the read-only verification.');
  }
  assert(record.validation && record.validation.length>=20,
    'Observed production migration requires concrete validation evidence: '+record.file);
  const source=readFileSync('supabase/migrations/'+record.file,'utf8').replace(/\r\n?/g,'\n');
  const gitBlobSha=createHash('sha1')
    .update('blob '+Buffer.byteLength(source)+'\0')
    .update(source)
    .digest('hex');
  assert.equal(gitBlobSha,record.git_blob_sha,
    'Observed production migration source changed: '+record.file);
}
const observedVersionSet=new Set(observedVersions);
const appliedVersions=new Set([
  ...history.applied_versions,
  ...(history.post_export_applied_versions||[]).map(record=>record.version),
  ...observedVersions
]);
const bookingOrder=[
  '20261127143001_booking_slot_availability_repair.sql',
  '20261127143100_iron_ink_availability_ist.sql',
  '20261127143200_cross_ledger_booking_conflicts.sql',
];
assert.deepEqual(pendingInReleaseOrder.filter(file=>bookingOrder.includes(file)),
  bookingOrder.filter(file=>!appliedVersions.has(file.split('_',1)[0])),
  'The protected remote migration check must preserve the pending booking, Ink, then cross-ledger order.');
const listedPending=pendingInReleaseOrder
  .map(file=>file.split('_',1)[0])
  .filter(version=>!observedVersionSet.has(version))
  .sort();
const localNotApplied=[...localSet].filter(version=>!appliedVersions.has(version)).sort();
const appliedWithoutSource=[...appliedVersions].filter(version=>!localSet.has(version)).sort();
assert.deepEqual(localNotApplied,listedPending,
  'Local migration files differ from the reviewed applied/pending migration ledger.');
assert.deepEqual(appliedWithoutSource,[],
  'Migration ledger contains applied versions without local SQL source.');

// An expired owner-review hold is quarantined outside the executable chain.
const retimestampedPending=new Map(
  (history.retimestamped_applied_migrations||[]).map(record=>[record.new_file,record]));
const pendingMeta=new Map([
  ...(history.release_pending_migrations||[]),
  ...(supplementalReleasePending.migrations||[]),
].map(record=>[record.file,record]));
const legacyPreHotfixFiles=new Set([
  '20261217110000_staff_public_projection_and_owner_payroll.sql',
  '20261217120000_customer_profile_conflict_count_projection.sql',
  '20261217130000_studioflow_save_booking_message.sql',
  '20261217140000_studioflow_whatsapp_booking_reminders.sql',
]);
const declaredLegacyPreHotfixFiles=new Set((supplementalReleasePending.migrations||[])
  .filter(record=>record.legacy_pre_hotfix===true)
  .map(record=>record.file));
for(const file of declaredLegacyPreHotfixFiles){
  assert(legacyPreHotfixFiles.has(file), 'Unknown legacy pre-hotfix timestamp exception: '+file);
}
const stillPendingLegacyFiles=[...legacyPreHotfixFiles].filter(file=>!observedVersionSet.has(file.split('_',1)[0]));
assert.deepEqual([...declaredLegacyPreHotfixFiles].sort(),stillPendingLegacyFiles.sort(),
  'Only explicitly identified, unobserved pre-hotfix migrations may retain their original timestamps.');
for(const file of legacyPreHotfixFiles){
  const version=file.split('_',1)[0];
  if(observedVersionSet.has(version)) continue;
  const record=pendingMeta.get(file);
  assert(record && record.legacy_pre_hotfix===true && record.status==='pending_owner_review' && record.owner_review==='pending',
    'An unobserved legacy pre-hotfix timestamp must remain owner-gated: '+file);
  const appliedRecord=observedApplications.find(entry=>entry.file===file);
  if(appliedRecord){
    assert(!record,'Observed legacy migration must not remain pending: '+file);
    assert(Number.isInteger(appliedRecord.database_statement_count) && appliedRecord.database_statement_count>0,
      'Observed legacy migration requires recorded statement count: '+file);
  }else{
    assert(record && record.status==='pending_owner_review' && record.owner_review==='pending',
      'An unobserved legacy pre-hotfix timestamp is an audit exception only; it must remain owner-gated: '+file);
  }
}
const newestApplied=[...appliedVersions].sort().at(-1)||'';
const heldFile='20261205090000_harden_public_trigger_function_acls.sql';
const deferred=(supplementalReleasePending.deferred_owner_review||[]).find(record=>record.file===heldFile);
assert(deferred && deferred.path==='supabase/pending-features/20261205090000_harden_public_trigger_function_acls.sql','Preserve original ACL draft in quarantine');
assert.match(deferred.reason,/do not apply/i);
assert(!localFiles.includes(heldFile),'Deferred ACL migration must not be executable');
assert(!appliedVersions.has(heldFile.slice(0,14)),'Deferred ACL migration unexpectedly recorded applied');
assert(!(supplementalReleasePending.migrations||[]).some(record=>record.sequence_review_hold),'Expired sequence holds must not appear in executable migrations');
for(const file of pendingInReleaseOrder){
  if(observedVersionSet.has(file.split('_',1)[0])) continue;
  const retimestamp=retimestampedPending.get(file);
  if(retimestamp){
    assert(retimestamp.archived_file,
      'A retimestamped pending migration must record its archived original: '+file);
    assert.equal(recordedSha256(retimestamp.archived_file),retimestamp.sha256,
      'Archived retimestamped source changed: '+retimestamp.archived_file);
    continue;
  }
  if(pendingMeta.get(file)?.legacy_pre_hotfix===true){
    assert(legacyPreHotfixFiles.has(file),
      'Unknown migration may not use the legacy pre-hotfix timestamp exception: '+file);
    continue;
  }
  assert(file.split('_',1)[0]>newestApplied,
    'Pending migration predates recorded live history: '+file);
}

if(!raw.trim()){
  console.log('PASS: '+localSet.size+' local migration sources match the reviewed history ledger; remote history check runs in the protected production workflow.');
  process.exit(0);
}
const output=raw.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g,'');
const localFromCli=[];
const remoteFromCli=[];
function migrationColumns(line){
  const separator=line.includes('│')?'│':line.includes('|')?'|':null;
  if(!separator) return null;
  const cells=line.split(separator);
  // Strip framing separators only when they are literally the first/last
  // characters. Leading spaces before a separator represent an empty Local
  // cell and must be preserved for remote-only history rows.
  if(line.startsWith(separator)) cells.shift();
  if(line.trimEnd().endsWith(separator)) cells.pop();
  return cells.map(value=>value.trim().replace(/^\x60([^\x60]*)\x60$/,'$1').trim());
}
for(const line of output.split(/\r?\n/)){
  const columns=migrationColumns(line);
  if(!columns || columns.length<2) continue;
  // Supabase CLI prints Local first and Remote second. Preserve empty cells:
  // an empty Local value means remote-only; an empty Remote value means pending.
  const local=columns[0]||'';
  const remote=columns[1]||'';
  if(/^\d{14}$/.test(local)) localFromCli.push(local);
  if(/^\d{14}$/.test(remote)) remoteFromCli.push(remote);
}

const uniqueSorted=values=>[...new Set(values)].sort();
const cliLocal=uniqueSorted(localFromCli);
const cliRemote=uniqueSorted(remoteFromCli);
const duplicateCliLocal=localFromCli.filter((version,index)=>localFromCli.indexOf(version)!==index);
const duplicateCliRemote=remoteFromCli.filter((version,index)=>remoteFromCli.indexOf(version)!==index);
assert.deepEqual([...new Set(duplicateCliLocal)],[],
  'Supabase CLI returned duplicate local migration history rows: '+[...new Set(duplicateCliLocal)].join(', '));
assert.deepEqual([...new Set(duplicateCliRemote)],[],
  'Supabase CLI returned duplicate remote migration history rows: '+[...new Set(duplicateCliRemote)].join(', '));
assert(cliLocal.length>0||localVersions.length===0,
  'Could not parse local timestamps from supabase migration list --remote; output format changed.');
assert(cliRemote.length>0||localVersions.length===0,
  'Could not parse remote timestamps from supabase migration list --remote; output format changed.');
assert.deepEqual(cliLocal,uniqueSorted(localVersions),
  'Supabase CLI local migration list does not match files checked out in supabase/migrations.');

const remoteSet=new Set(cliRemote);
const remoteOnly=cliRemote.filter(version=>!localSet.has(version));
const localOnly=uniqueSorted(localVersions.filter(version=>!remoteSet.has(version)));

// An actual protected release can apply explicitly reviewed pending versions.
 // Keep their recorded approval/source hash intact until the observed ledger is
 // reconciled; never accept a newly applied unapproved pending entry.
 const appliedAfterReview=listedPending.filter(version=>remoteSet.has(version)&&approvedPendingVersions.has(version));
 const genuinelyPending=listedPending.filter(version=>!appliedAfterReview.includes(version));
 assert.deepEqual(localOnly,genuinelyPending,
  [
    'Local/remote migration history is not aligned with the reviewed release plan.',
    'Local-only (pending) versions: '+(localOnly.join(', ')||'(none)'),
    'Listed pending versions (excluding exact reviewed versions now present remotely): '+(genuinelyPending.join(', ')||'(none)')
  ].join('\n'));

assert.deepEqual(remoteOnly,[],
  [
    'Remote Supabase history contains applied versions with no matching local SQL source.',
    'Remote-only versions: '+(remoteOnly.join(', ')||'(none)'),
    'Restore the exact original migration source into supabase/migrations before continuing.',
    'Do not automatically run supabase migration repair --status reverted: it removes applied history and may cause already-executed SQL to run again.'
  ].join('\n'));

const postExport=history.post_export_applied_versions||[];
for(const record of postExport){
  assert(remoteSet.has(record.version),
    'Post-export version is recorded as applied in the ledger but missing from remote history: '+record.version);
  assert(localSet.has(record.version),
    'Post-export version is recorded as applied but its SQL source is missing locally: '+record.file);
}

const ownerReviewVersions=new Set([
  ...(supplementalReleasePending.migrations||[]).filter(record=>!approvedPendingVersions.has(record.version)).map(record=>record.file.split('_',1)[0]),
  ...(history.release_pending_migrations||[])
    .filter(record=>record.status!=='approved_pending_apply'||record.owner_review!=='approved')
    .map(record=>record.file.split('_',1)[0]),
]);
const pendingOwnerReview=localOnly.filter(version=>ownerReviewVersions.has(version)).sort();

if(process.env.GITHUB_OUTPUT){
  appendFileSync(process.env.GITHUB_OUTPUT,
    `pending_migrations=${localOnly.length}\n`+
    `pending_owner_review_count=${pendingOwnerReview.length}\n`+
    `pending_owner_review_versions=${pendingOwnerReview.join(',')}\n`);
}

console.log(
  'PASS: '+localSet.size+' local migration sources match '+remoteSet.size+
  ' remote applied versions; '+localOnly.length+' genuinely pending migrations; '+
  observedVersions.length+' exact-version production-history observations are excluded from the pending ledger; '+
  appliedAfterReview.length+' explicitly reviewed, remotely applied migration(s) await ledger bookkeeping.'
);
