import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import pg from 'pg';
import {openRegistrationPreviewWriter} from './lib/registrationPreviewWriter.mjs';

const ref='jocmdjrqdhesvbmrlnko';
const env={GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY:'templateapp67-oss/studioflow',
  GITHUB_REF:'refs/heads/feat/openwa-registration-otp',PREVIEW_MODE:'initialize_studioflow_preview',
  PREVIEW_AVAILABLE:'true',SUPABASE_PREVIEW_PROJECT_REF:ref,
  SUPABASE_ACCESS_TOKEN:'fake-token',SUPABASE_DB_PASSWORD:'fake-@:#%/?+&= password'};
const versions=Array.from({length:36},(_,i)=>String(i+1).padStart(14,'0'));
const ledger=versions.slice(0,35).map(version=>({version}));
const isolation=readFileSync(new URL('./preview-registration-isolation.sql',import.meta.url),'utf8');
const healthy={db:'postgres',db_role:'postgres',read_only:'off',users:0};
function fixture({state=healthy,history=ledger,failWrite=false,project=ref}={}){
  const trace=[];
  const impl={
    discover:async x=>{
      assert.equal(x.projectRef,ref);assert.equal(x.password,env.SUPABASE_DB_PASSWORD);
      trace.push('discover');
      return `postgresql://postgres.${project}:${encodeURIComponent(x.password)}@aws-0-ap-south-1.pooler.supabase.com:5432/postgres`;
    },
    makeClient:config=>{
      const p=new pg.Client(config).connectionParameters;
      assert.equal(p.user,'postgres.'+ref);assert.equal(p.password,env.SUPABASE_DB_PASSWORD);
      assert.equal(config.ssl.rejectUnauthorized,true);
      assert.ok(config.ssl.ca.includes('BEGIN CERTIFICATE'));assert.ok(!config.ssl.checkServerIdentity);
      trace.push('client');
      return {connect:async()=>{trace.push('connect');},end:async()=>{trace.push('close');},
        query:async sql=>{
          if(sql.startsWith('select current_database')){trace.push('write preflight');return {rows:[state]};}
          if(sql.startsWith('select version')){trace.push('ledger');return {rows:history};}
          if(sql==='rollback'){trace.push('rollback');return {rows:[]};}
          assert.equal(sql,isolation);trace.push('reviewed isolation transaction');
          if(failWrite)throw Error('simulated SQL error');
          return {rows:[]};
        }};
    },
  };
  return {trace,impl};
}
for(const [key,value] of Object.entries({GITHUB_EVENT_NAME:'pull_request',GITHUB_REPOSITORY:'other/studioflow',
  GITHUB_REF:'refs/heads/main',PREVIEW_MODE:'dry_run',PREVIEW_AVAILABLE:'false',
  SUPABASE_PREVIEW_PROJECT_REF:'zilwgiuiygqqardzutxi',SUPABASE_ACCESS_TOKEN:'',SUPABASE_DB_PASSWORD:''})){
  const f=fixture();
  await assert.rejects(openRegistrationPreviewWriter({...env,[key]:value},versions,f.impl));
  assert.deepEqual(f.trace,[],'invalid environment must never discover or connect');
}
for(const opts of [{state:{...healthy,read_only:'on'}},{state:{...healthy,users:1}},
  {state:{...healthy,db_role:'supabase_read_only_user'}},{history:ledger.slice(0,34)},
  {history:[...ledger.slice(0,34),{version:'99999999999999'}]}]){
  const f=fixture(opts);
  await assert.rejects(openRegistrationPreviewWriter(env,versions,f.impl));
  assert.ok(f.trace.includes('close'));assert.ok(!f.trace.includes('reviewed isolation transaction'));
}
const wrong=fixture({project:'zilwgiuiygqqardzutxi'});
await assert.rejects(openRegistrationPreviewWriter(env,versions,wrong.impl));
assert.deepEqual(wrong.trace,['discover']);
const good=fixture();
const db=await openRegistrationPreviewWriter(env,versions,good.impl);
await assert.rejects(db.writeBatch('select 1;'));
await db.writeBatch(isolation);
await db.close();
assert.deepEqual(good.trace,['discover','client','connect','write preflight','ledger','write preflight','ledger','reviewed isolation transaction','close']);
const failed=fixture({failWrite:true});
const failingDb=await openRegistrationPreviewWriter(env,versions,failed.impl);
await assert.rejects(failingDb.writeBatch(isolation),/simulated SQL error/);
await failingDb.close();
assert.deepEqual(failed.trace.slice(-3),['reviewed isolation transaction','rollback','close']);
console.log('PASS: explicit Preview PostgreSQL writer verifies certificate, project, empty Auth and exact ledger; rejects read-only session, wrong target, malformed batch and failed writes.');
