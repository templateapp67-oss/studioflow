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
const appliedVersions=new Set([
  ...history.applied_versions,
  ...(history.post_export_applied_versions||[]).map(record=>record.version)
]);
const supplementalReleasePending=JSON.parse(readFileSync('docs/integrations/release-pending-migrations.json','utf8'));
assert.equal(supplementalReleasePending.status,'pending_owner_review',
  'Supplemental executable migrations must remain explicitly owner-review pending.');
const pendingInReleaseOrder=[
  ...(history.release_pending_migrations||[]).map(record=>record.file),
  ...(supplementalReleasePending.migrations||[]).map(record=>record.file),
];
const bookingOrder=[
  '20261127143001_booking_slot_availability_repair.sql',
  '20261127143100_iron_ink_availability_ist.sql',
  '20261127143200_cross_ledger_booking_conflicts.sql',
];
assert.deepEqual(pendingInReleaseOrder.filter(file=>bookingOrder.includes(file)),
  bookingOrder.filter(file=>!appliedVersions.has(file.split('_',1)[0])),
  'The protected remote migration check must preserve the pending booking, Ink, then cross-ledger order.');
const listedPending=pendingInReleaseOrder.map(file=>file.split('_',1)[0]).sort();
const localNotApplied=[...localSet].filter(version=>!appliedVersions.has(version)).sort();
const appliedWithoutSource=[...appliedVersions].filter(version=>!localSet.has(version)).sort();
assert.deepEqual(localNotApplied,listedPending,
  'Local migration files differ from the reviewed applied/pending migration ledger.');
assert.deepEqual(appliedWithoutSource,[],
  'Migration ledger contains applied versions without local SQL source.');

// Every pending migration must sort after the newest recorded applied version,
// so the protected push never proposes an older migration than production has
// already run. The only exceptions are pending sources explicitly recorded in
// the reviewed ledger as a retimestamp of an earlier-authored, still-unapplied
// file (supabase/reconciled-migrations/ holds the archived original). A new
// out-of-order draft still fails here.
const retimestampedPending=new Map(
  (history.retimestamped_applied_migrations||[]).map(record=>[record.new_file,record]));
const newestApplied=[...appliedVersions].sort().at(-1)||'';
for(const file of pendingInReleaseOrder){
  const retimestamp=retimestampedPending.get(file);
  if(retimestamp){
    assert(retimestamp.archived_file,
      'A retimestamped pending migration must record its archived original: '+file);
    assert.equal(recordedSha256(retimestamp.archived_file),retimestamp.sha256,
      'Archived retimestamped source changed: '+retimestamp.archived_file);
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

assert.deepEqual(localOnly,listedPending,
  [
    'Local/remote migration history is not aligned with the reviewed release plan.',
    'Local-only (pending) versions: '+(localOnly.join(', ')||'(none)'),
    'Listed pending versions (not evidence of production approval): '+(listedPending.join(', ')||'(none)')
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

if(process.env.GITHUB_OUTPUT){
  appendFileSync(process.env.GITHUB_OUTPUT,`pending_migrations=${localOnly.length}\n`);
}

console.log(
  'PASS: '+localSet.size+' local migration sources match '+remoteSet.size+
  ' remote applied versions; '+localOnly.length+' listed pending migrations (production approval remains separate).'
);
