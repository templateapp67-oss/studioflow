import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,existsSync} from 'node:fs';

const history=JSON.parse(readFileSync('docs/integrations/restored-supabase-history.json','utf8'));
const active=readdirSync('supabase/migrations').filter(name=>/^\d+_.+\.sql$/.test(name));
const historicalApplied=new Set(history.applied_versions);
const postExportApplied=history.post_export_applied_versions||[];
const observedProduction=JSON.parse(readFileSync('docs/integrations/observed-production-migration-applications.json','utf8'));
assert.equal(observedProduction.project_ref,'zilwgiuiygqqardzutxi');
assert.equal(observedProduction.status,'observed_applied_in_production');
const observedVersions=new Set((observedProduction.migrations||[]).map(record=>record.version));
const applied=new Set([...historicalApplied,...postExportApplied.map(record=>record.version),...observedVersions]);
assert.equal(history.applied_versions.length,history.applied_versions_in_export,
  'The exported migration baseline must remain an exact historical snapshot');
assert.equal(new Set(history.applied_versions).size,history.applied_versions.length,
  'The exported migration baseline must not contain duplicate versions');
for(const record of history.restored){
  const file=record.version+'_'+record.name+'.sql';
  assert(active.includes(file),`Restored applied migration source is missing: ${file}`);
  assert.equal(
    createHash('sha256').update(readFileSync('supabase/migrations/'+file,'utf8').replace(/\r\n?/g,'\n')).digest('hex'),
    record.file_sha256,
    `Restored migration source checksum changed: ${file}`
  );
}
for(const record of postExportApplied){
  assert(!historicalApplied.has(record.version),`Post-export migration already exists in export baseline: ${record.version}`);
  assert(active.includes(record.file),`Post-export applied migration source is missing: ${record.file}`);
  assert.equal(record.file.split('_',1)[0],record.version,`Post-export migration filename/version mismatch: ${record.file}`);
  const sql=Buffer.from(readFileSync('supabase/migrations/'+record.file,'utf8').replace(/\r\n?/g,'\n'));
  const gitBlobSha=createHash('sha1')
    .update(Buffer.concat([Buffer.from('blob '+sql.length),Buffer.from([0]),sql]))
    .digest('hex');
  // Preserve the exact Git blob identity in the ledger. For reviewed mixed-EOL
  // sources, compare the separately recorded LF-normalized checksum, so Windows
  // checkout conversion cannot masquerade as SQL drift.
  if(record.normalized_git_blob_sha) assert.match(record.normalized_git_blob_sha,/^[0-9a-f]{40}$/);
  assert.equal(gitBlobSha,record.normalized_git_blob_sha||record.git_blob_sha,
    `Post-export migration source checksum changed: ${record.file}`);
}
const supplementalPending=JSON.parse(readFileSync('docs/integrations/release-pending-migrations.json','utf8'));
// Assert the INVARIANT, not a frozen status string. The previous assertion pinned
// the literal 'pending_owner_review', which meant the suite could only pass while
// the ledger was stale: all 10 entries it called pending were in fact applied.
// What actually matters is that an applied migration is never listed as pending,
// and that anything listed as pending really is absent from production.
if((supplementalPending.migrations||[]).length){
  assert.equal(supplementalPending.status,'pending_owner_review',
    'A non-empty pending ledger must declare its owner-review state.');
}
for(const record of supplementalPending.migrations||[]){
  assert(!applied.has(record.file.split('_',1)[0]),
    `Migration listed as pending is already applied to production: ${record.file}`);
}
const pending=active.filter(name=>!applied.has(name.split('_',1)[0])).sort();
const pendingInReleaseOrder=[
  ...history.release_pending_migrations.map(r=>r.file),
  ...(supplementalPending.migrations||[]).map(r=>r.file),
];
// The supplemental ledger retains observed entries for review traceability.
const reviewedPending=pendingInReleaseOrder.filter(file=>!observedVersions.has(file.split('_',1)[0])).sort();
assert.deepEqual(pending,reviewedPending,
  'Only explicitly listed release-pending migrations may be absent from the remote applied history');
const bookingOrder=[
  '20261127143001_booking_slot_availability_repair.sql',
  '20261127143100_iron_ink_availability_ist.sql',
  '20261127143200_cross_ledger_booking_conflicts.sql',
];
assert.deepEqual(pendingInReleaseOrder.filter(file=>bookingOrder.includes(file)),
  bookingOrder.filter(file=>!applied.has(file.split('_',1)[0])),
  'The pending booking, Ink and cross-ledger repairs must appear in that release order');
// Reviewed feature migrations are the ones a human signed off before deploy.
// Assert the invariant (each is a distinct, still-present, applied source)
// rather than a fixed count, which only records how many existed at one time.
const reviewedFiles=new Set();
for(const record of history.reviewed_feature_migrations||[]){
  assert(active.includes(record.file),`Reviewed feature migration source is missing: ${record.file}`);
  assert(!reviewedFiles.has(record.file),`Reviewed feature migration listed twice: ${record.file}`);
  reviewedFiles.add(record.file);
  assert(applied.has(record.file.split('_',1)[0]),
    `Reviewed feature migration was never recorded as applied or pending: ${record.file}`);
}
// New pending migrations must be newer than every migration already recorded as applied
// except a narrowly identified owner-review hold whose SQL filename and timestamp
// must remain unchanged. The hold is explicit in the supplemental pending ledger.
const supplementalPendingMeta=new Map((supplementalPending.migrations||[]).map(r=>[r.file,r]));
const pendingMeta=new Map([
  ...(history.release_pending_migrations||[]),
  ...(supplementalPending.migrations||[]),
].map(r=>[r.file,r]));
if(pending.includes(bookingOrder[2])) assert.match(pendingMeta.get(bookingOrder[2])?.sha256||'',/^[0-9a-f]{64}$/,
  'The pending cross-ledger repair must carry its reviewed source checksum');
const latest=[...applied].sort().at(-1);
const marketplaceReviewFile='20261219193000_marketplace_partner_review_consent.sql';
const marketplaceReviewVersion=marketplaceReviewFile.split('_',1)[0];
const marketplaceReviewObservation=observedProduction.migrations.find(record=>record.version===marketplaceReviewVersion);
assert(marketplaceReviewObservation && marketplaceReviewObservation.file===marketplaceReviewFile
  && observedVersions.has(marketplaceReviewVersion) && applied.has(marketplaceReviewVersion)
  && !pendingMeta.has(marketplaceReviewFile),
  'The owner-only marketplace partner review migration is recorded as applied and must not return to the pending ledger.');
const legacyPreHotfixFiles=new Set([
  '20261217110000_staff_public_projection_and_owner_payroll.sql',
  '20261217120000_customer_profile_conflict_count_projection.sql',
  '20261217130000_studioflow_save_booking_message.sql',
  '20261217140000_studioflow_whatsapp_booking_reminders.sql',
]);
const declaredLegacyPreHotfixFiles=new Set((supplementalPending.migrations||[])
  .filter(record=>record.legacy_pre_hotfix===true)
  .map(record=>record.file));
for(const file of declaredLegacyPreHotfixFiles){
  assert(legacyPreHotfixFiles.has(file), 'Unknown legacy pre-hotfix timestamp exception: '+file);
}
const stillPendingLegacyFiles=[...legacyPreHotfixFiles].filter(file=>!observedVersions.has(file.split('_',1)[0]));
assert.deepEqual([...declaredLegacyPreHotfixFiles].sort(),stillPendingLegacyFiles.sort(),
  'Only explicitly identified, unobserved pre-hotfix migrations may retain their original timestamps.');
for(const file of legacyPreHotfixFiles){
  if(observedVersions.has(file.split('_',1)[0])) continue;
  const record=supplementalPendingMeta.get(file);
  assert(record && record.legacy_pre_hotfix===true && record.status==='pending_owner_review' && record.owner_review==='pending',
    'An unobserved legacy pre-hotfix timestamp must remain owner-gated: '+file);
  const appliedRecord=observedProduction.migrations.find(entry=>entry.file===file);
  if(appliedRecord){
    assert(!record,'Observed legacy migration must not remain pending: '+file);
    assert(Number.isInteger(appliedRecord.database_statement_count) && appliedRecord.database_statement_count>0,
      'Observed legacy migration requires recorded statement count: '+file);
  }else{
    assert(record && record.status==='pending_owner_review' && record.owner_review==='pending',
      'An unobserved legacy pre-hotfix timestamp is an audit exception only; it must remain owner-gated: '+file);
  }
}
const heldFile='20261205090000_harden_public_trigger_function_acls.sql';
const deferred=(supplementalPending.deferred_owner_review||[]).find(record=>record.file===heldFile);
assert(deferred && deferred.path==='supabase/pending-features/20261205090000_harden_public_trigger_function_acls.sql','Preserve deferred ACL draft outside executable migrations');
assert.match(deferred.reason,/do not apply/i);
assert(!active.includes(heldFile),'Deferred ACL SQL must not be in executable migrations');
const deferredSql=Buffer.from(readFileSync(deferred.path,'utf8').replace(/\r\n?/g,'\n'));
const deferredBlobSha=createHash('sha1').update('blob '+deferredSql.length+'\0').update(deferredSql).digest('hex');
assert.equal(deferredBlobSha,deferred.git_blob_sha,'Deferred ACL source must remain byte-identical');
assert(!(supplementalPending.migrations||[]).some(record=>record.sequence_review_hold),'No expired sequence hold in executable release');
for(const file of pending){
  const meta=pendingMeta.get(file);
  if(!meta?.legacy_pre_hotfix){
    assert(file.split('_',1)[0]>latest,`Pending migration predates recorded live history: ${file}`);
  }
  const sql=readFileSync('supabase/migrations/'+file,'utf8');
  assert(!/drop\\s+(?:schema|database|table)\\b/i.test(sql),`Destructive pending SQL: ${file}`);
  if(meta?.sha256){
    assert.match(meta.sha256,/^[0-9a-f]{64}$/,`Invalid pending migration checksum: ${file}`);
    assert.equal(createHash('sha256').update(sql.replace(/\\r\\n?/g,'\\n')).digest('hex'),meta.sha256,
      `Pending migration source checksum changed: ${file}`);
  }
}
for(const record of [...history.deferred_feature_migrations,...history.superseded_unapplied_migrations]){
  assert(!active.includes(record.original_file),`Unreviewed source returned to auto-deploy: ${record.original_file}`);
  assert(existsSync(record.path),`Deferred source lost: ${record.path}`);
  assert.equal(createHash('sha256').update(readFileSync(record.path,'utf8').replace(/\r\n?/g,'\n')).digest('hex'),record.sha256,
    `Deferred source changed: ${record.path}`);
}
for(const record of history.retimestamped_unapplied_migrations){
  assert(!active.includes(record.old_file));
  assert.equal(createHash('sha256').update(readFileSync('supabase/migrations/'+record.new_file,'utf8').replace(/\r\n?/g,'\n')).digest('hex'),record.sha256);
  if(record.archived_file){
    assert.equal(createHash('sha256').update(readFileSync(record.archived_file,'utf8').replace(/\r\n?/g,'\n')).digest('hex'),record.sha256,
      `Retimestamped source differs from the archived original: ${record.old_file}`);
  }
}
assert.equal(history.deferred_feature_migrations.length,15);
assert.equal(history.superseded_unapplied_migrations.length,2);
assert.equal(history.live_catalog_evidence.applied_versions,history.applied_versions_in_export,
  'The catalog evidence count must remain tied to its original export date');
assert(history.live_catalog_evidence.captured_at);
const workflow=readFileSync('.github/workflows/production.yml','utf8');
const edgeStep=workflow.split('- name: Deploy reviewed Edge Functions')[1]?.split('\n  deploy:')[0];
assert(edgeStep,'Missing Edge deployment step after approved migrations');
assert(edgeStep.includes("github.event_name == 'workflow_dispatch' && inputs.release_mode == 'apply_and_deploy'"));
assert(edgeStep.includes('--remote="$SUPABASE_PROJECT_REF" --use-api'));
assert(!edgeStep.includes('studioflow-booking-whatsapp-reminder'),
  'The reminder Edge Function stays out of the generic deploy allowlist until worker-token configuration and Meta template approval are verified.');
assert(!edgeStep.includes('--no-verify-jwt') && !edgeStep.includes('--prune'));
assert(workflow.includes('$SUPABASE_PROJECT_REF" != "zilwgiuiygqqardzutxi"'));
const config=readFileSync('supabase/config.toml','utf8');
assert(/\[functions\.nexora-whatsapp-connect\]\s*verify_jwt\s*=\s*true/.test(config));
assert(/\[functions\.studioflow-whatsapp-booking\]\s*verify_jwt\s*=\s*false/.test(config));
assert(/\[functions\.studioflow-booking-whatsapp-reminder\]\s*verify_jwt\s*=\s*false/.test(config),
  'The dedicated reminder worker authenticates its scheduler token in-handler.');
const reminderFile='20261217140000_studioflow_whatsapp_booking_reminders.sql';
const reminderMeta=supplementalPendingMeta.get(reminderFile);
const reminderSql=readFileSync('supabase/migrations/'+reminderFile,'utf8');
const reminderVersion=reminderFile.split('_',1)[0];
const reminderObservation=observedProduction.migrations.find(record=>record.version===reminderVersion);
if(reminderObservation){
  assert.equal(reminderObservation.file,reminderFile, 'Recorded reminder version must match the source filename.');
  assert(!reminderMeta, 'An observed applied reminder must not remain in the pending ledger.');
  const bytes=Buffer.from(reminderSql.replace(/\r\n?/g,'\n'));
  const blob=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  assert.equal(blob,reminderObservation.git_blob_sha, 'The recorded local reminder source must remain unchanged.');
  // The observed version is history evidence, not proof that stored SQL matches this blob.
}else{
  assert(reminderMeta && reminderMeta.status==='pending_owner_review' && reminderMeta.owner_review==='pending',
    'An unobserved reminder migration must remain explicitly owner-gated.');
  assert(!applied.has(reminderVersion), 'An unobserved reminder must not be represented as applied.');
  assert.match(reminderMeta.sha256||'',/^[0-9a-f]{64}$/);
  assert.equal(createHash('sha256').update(reminderSql.replace(/\r\n?/g,'\n')).digest('hex'),reminderMeta.sha256,
    'The owner-review ledger pins the exact reminder migration source.');
const reminderObservation=observedProduction.migrations.find(record=>record.file===reminderFile);
const reminderSql=readFileSync('supabase/migrations/'+reminderFile,'utf8');
const reminderNormalized=reminderSql.replace(/\r\n?/g,'\n');
const reminderHash=createHash('sha256').update(reminderNormalized).digest('hex');
assert.equal(Number(Boolean(reminderMeta))+Number(Boolean(reminderObservation)),1,
  'The reminder migration must have exactly one release state.');
if(reminderMeta){
  assert(!applied.has(reminderFile.split('_',1)[0]));
  assert.equal(reminderMeta.status,'pending_owner_review');
  assert.equal(reminderMeta.owner_review,'pending');
  assert.equal(reminderMeta.sha256,reminderHash,'Pending reminder source must remain pinned.');
}else{
  assert(applied.has(reminderFile.split('_',1)[0]));
  assert.equal(reminderObservation.sha256,reminderHash,'Observed reminder source must remain pinned.');
  assert(Number.isInteger(reminderObservation.database_statement_count) && reminderObservation.database_statement_count>0);
}
assert.match(reminderSql,/greatest\(new\.starts_at\s*-\s*interval '1 hour',\s*now\(\)\)/i,
  'Reminder timing is derived from the current booking timestamp.');
assert.match(reminderSql,/on conflict \(booking_id, revision\) do update/i,
  'A new explicit consent can reactivate only a previously consent-skipped revision.');
assert.match(reminderSql,/normalize_booking_whatsapp_phone\(booking\.payload->>'clientPhone'\)/i,
  'The SQL claim path compares the live booking phone with the consented phone.');
assert.doesNotMatch(reminderSql,/next_attempt_at\s*=\s*null/i,
  'Terminal retries preserve the queue table NOT NULL invariant.');
assert.match(reminderSql,/studioflow_booking_whatsapp_reminder_worker/i,
  'The scheduler is gated by a dedicated Vault worker token.');
assert.doesNotMatch(reminderSql,/vault\.create_secret/i,
  'Applying the migration never provisions or rotates a secret.');
const reminderEdge=readFileSync('supabase/functions/studioflow-booking-whatsapp-reminder/index.ts','utf8');
assert.match(reminderEdge,/STUDIOFLOW_BOOKING_WHATSAPP_REMINDER_WORKER_TOKEN/);
assert.match(reminderEdge,/flow_state\?\.optOut\s*===\s*true/,
  'The worker rechecks the existing tenant-scoped STOP/opt-out state.');
const reminderCore=readFileSync('supabase/functions/studioflow-booking-whatsapp-reminder/core.ts','utf8');
assert.match(reminderCore,/type:\s*'template'/,
  'Customer reminders use the approved Meta template API, not free-form text.');
console.log(`PASS: ${applied.size} applied migration versions (captured export, ${postExportApplied.length} post-export records and ${observedVersions.size} observations), ${pending.length} listed pending migrations (production approval remains separate), ${reviewedFiles.size} reviewed feature records; 15 deferred feature drafts and the superseded test draft remain preserved. Live apply is not tested.`);
