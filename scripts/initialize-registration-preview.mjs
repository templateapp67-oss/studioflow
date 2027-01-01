/**
 * Manual-only hosted Preview replay. The repository's historical schema
 * reconciliation documents objects originally installed outside the ledger.
 * Install their real definitions at their earliest required boundaries,
 * without inventing, repairing or skipping any tracked migration records.
 * The dedicated Preview must be empty of Auth users, with cron and HTTP
 * egress blocked before applying any more history.
 */
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {openRegistrationPreviewWriter} from './lib/registrationPreviewWriter.mjs';
import {preparePreviewMigration} from './lib/previewMigrationStatements.mjs';

const ROOT=resolve(fileURLToPath(new URL('..',import.meta.url)));
const TARGET='jocmdjrqdhesvbmrlnko';
const FIRST='20260930070818';
const BASELINE='20260930065521';
const AUTH_MIGRATIONS=['20261230154800','20261230163855'];
const records=JSON.parse(readFileSync(join(ROOT,'docs/integrations/staging-bootstrap-history.json'),'utf8')).migration_records;
const source=readFileSync(join(ROOT,'supabase/migrations/20261203093200_shared_schema_manual_reconciliation.sql'),'utf8');
const files=readdirSync(join(ROOT,'supabase/migrations')).filter(x=>/^\d{14}_.+\.sql$/.test(x)).sort();
const versions=files.map(x=>x.slice(0,14));
assert.equal(new Set(versions).size,versions.length,'unique migration versions');
const exactFunction=source.match(/CREATE OR REPLACE FUNCTION public\.nexora_save_owner_workspace\(p_state jsonb\)[\s\S]*?\$function\$;/)?.[0];
assert.ok(exactFunction?.includes('studioflow_private.normalized_editor_assignment_id') &&
 exactFunction.includes('Cross-account profile write rejected') &&
 exactFunction.includes('Unnamed staff remains in owner_editor_state') &&
 !exactFunction.includes('STAGING_OWNER_WORKSPACE_FUNCTION_NOT_READY'),'must use real reviewed owner workspace source, never its historical stub');
function record(version,name){
  const r=records.find(x=>x.version===version && x.name===name);
  assert.ok(r && r.statement_count===1 && r.statements.length===1, 'reviewed historical prerequisite not found: '+name);
  return r.statements[0];
}
function missingTable(table,sql){
  return `do $preview_prereq$ begin if to_regclass('public.${table}') is null then execute $preview_ddl$${sql}$preview_ddl$; end if; end $preview_prereq$;`;
}
// Guard definitions with immutable tracked provenance, not the old stub.
// Archived statements are exact historical schema-only prerequisites and
// are applied only to this uninitialized isolated Preview.
const phases=[
 {before:FIRST,sql:[
   `do $preview_prereq$ begin if to_regprocedure('public.nexora_save_owner_workspace(jsonb)') is null then execute $preview_ddl$${exactFunction}$preview_ddl$; revoke all on function public.nexora_save_owner_workspace(jsonb) from public,anon,authenticated,service_role; end if; end $preview_prereq$;`,
   record('20261202104737','staging_bootstrap_growth_partner_ban_columns'),
   record('20261202104750','staging_bootstrap_growth_partner_deleted_at_column'),
 ]},
 {before:'20261017034620',sql:[
   missingTable('studioflow_customer_preferences',record('20261202105649','staging_bootstrap_customer_preferences_manual_table')),
   missingTable('studioflow_customer_reward_claims',record('20261202105901','staging_bootstrap_customer_reward_claims')),
 ]},
 {before:'20261113053832',sql:[
   missingTable('studioflow_payment_orders',record('20261202110156','staging_bootstrap_payment_orders_manual_table')),
   missingTable('studioflow_templates_backup_20261106',record('20261202110248','staging_bootstrap_template_catalogue_backup_manual_table')),
 ]},
 {before:'20261115173757',sql:[
   missingTable('payment_orders',record('20261202110400','staging_bootstrap_payment_orders_manual_table')),
 ]},
 // The domain RLS policy and subsequent anonymous column grant require the
 // historical service columns earlier than the owner-workspace repair.
 {before:'20261121120000',sql:[
   record('20261202110732','staging_bootstrap_services_manual_columns'),
   record('20261202110803','staging_bootstrap_services_owner_id'),
   record('20261202110859','staging_bootstrap_authenticated_services_owner_id_grant'),
 ]},
 {before:'20261127143001',sql:[
   `do $preview_prereq$ begin if to_regprocedure('public.nexora_catalog_uuid(uuid,text,text)') is null then execute $preview_ddl$${record('20261202111505','staging_bootstrap_nexora_catalog_uuid_resolver')}$preview_ddl$; revoke all on function public.nexora_catalog_uuid(uuid,text,text) from public,anon,authenticated,service_role; end if; end $preview_prereq$;`,
   record('20261202111526','staging_bootstrap_salon_services_status'),
 ]},
 {before:'20261203184000',sql:[readFileSync(join(ROOT,'scripts/preview-payroll-legacy-prerequisites.sql'),'utf8')]},
 {before:'20261204150300',sql:[readFileSync(join(ROOT,'scripts/preview-push-legacy-prerequisites.sql'),'utf8')]},
 {before:'20261227171000',sql:[readFileSync(join(ROOT,'scripts/preview-staff-schedule-prerequisites.sql'),'utf8')]},
];
for(const phase of phases) assert.ok(versions.includes(phase.before));
assert.ok(phases.every((p,i)=>i===0||p.before>phases[i-1].before));
assert.ok(AUTH_MIGRATIONS.every(v=>versions.includes(v)));
const sources=new Map(files.filter(f=>f.slice(0,14)>BASELINE).map(f=>[f,readFileSync(join(ROOT,'supabase/migrations',f),'utf8')]));
for(const [f,sql] of sources)preparePreviewMigration(sql,f);
for(const phase of phases)preparePreviewMigration(phase.sql.join('\n'),'prerequisite '+phase.before);
if(process.argv.includes('--plan')){
  console.log('PASS: '+phases.length+' historical prerequisite boundaries, '+versions.length+' exact tracked migrations; real reconciled owner RPC, no stub.');
  for(const phase of phases)console.log('Prerequisites before '+phase.before+': '+phase.sql.length+' archived definitions.');
  process.exit(0);
}
const env=process.env;
assert.equal(env.GITHUB_EVENT_NAME,'workflow_dispatch');
assert.equal(env.GITHUB_REPOSITORY,'templateapp67-oss/studioflow');
assert.equal(env.GITHUB_REF,'refs/heads/feat/openwa-registration-otp');
assert.equal(env.PREVIEW_MODE,'initialize_studioflow_preview');
assert.equal(env.PREVIEW_AVAILABLE,'true');
assert.equal(env.SUPABASE_PREVIEW_PROJECT_REF,TARGET);
assert.ok(env.SUPABASE_ACCESS_TOKEN && env.SUPABASE_DB_PASSWORD);
const remote='--remote='+TARGET;
function cli(args,{cwd=ROOT,capture=false}={}){
  const out=spawnSync('supabase',args,{cwd,env,encoding:'utf8',stdio:capture?['ignore','pipe','inherit']:'inherit',maxBuffer:32*1024*1024});
  assert.ifError(out.error);
  if(out.status!==0) throw Error('Preview initialization stopped at a real CLI failure; no further stages executed.');
  return out.stdout;
}
function query(sql){
  const data=JSON.parse(cli(['db','query',sql,remote,'--read-only','--agent=no','--output','json'],{capture:true}));
  assert.ok(Array.isArray(data),'Unexpected CLI read-only JSON shape; refusing write');
  return data;
}
function applied(){
  const rows=query('select version from supabase_migrations.schema_migrations order by version');
  const got=rows.map(x=>x.version);
  assert.ok(got.every((v,i)=>v===versions[i]),'Remote ledger is not an exact tracked prefix; refusing replay');
  return got;
}
function emptyAuth(){
  const rows=query('select count(*)::integer as n from auth.users');
  assert.equal(rows[0]?.n,0,'Preview Auth is not empty');
}
let writer;
try{
  emptyAuth();
  let got=applied();
  assert.ok(got.includes(BASELINE),'Run only after the known historical baseline prefix is installed');
  // Supported pg_cron API and transaction-local queue checks, no managed-table
  // DDL. Each original migration and its true ledger entry commit atomically.
  writer=await openRegistrationPreviewWriter(env,versions);
  await writer.initialize();
  for(const file of files.slice(got.length)){
    const v=file.slice(0,14);
    const phase=phases.find(p=>p.before===v);
    if(phase){
      await writer.prerequisite(phase.sql.join('\n'),'prerequisite '+v);
      console.log('Preview prerequisites installed before '+v);
    }
    const sql=sources.get(file);
    assert.ok(sql!==undefined,'Unexpected migration outside the plan');
    await writer.apply(file,sql,got);
    got=[...got,v];
    console.log('Applied canonical Preview migration '+v);
  }
  assert.deepEqual(applied(),versions);
  await writer.verify();
  const result=query(`select
    to_regprocedure('public.nexora_registration_required()') is not null as registration_rpc,
    to_regclass('nexora_registration_private.challenges') is not null as challenges,
    to_regclass('nexora_registration_private.activations') is not null as activations,
    (select count(*)::integer from nexora_registration_private.rollout where enabled) as enabled,
    position('studioflow_private.normalized_editor_assignment_id' in pg_get_functiondef('public.nexora_save_owner_workspace(jsonb)'::regprocedure))>0 as real_owner_rpc`)[0];
  assert.deepEqual(result,{registration_rpc:true,challenges:true,activations:true,enabled:0,real_owner_rpc:true});
  emptyAuth();
  cli(['db','push','--dry-run',remote,'--password',env.SUPABASE_DB_PASSWORD]);
  console.log('PASS: exact Preview ledger, real owner function, disabled registration rollout, no active cron or outgoing HTTP.');
}finally{if(writer)await writer.close();}
