import assert from 'node:assert/strict';
import { previewDryRun } from './supabase-preview-dry-run.mjs';

const ref='a'.repeat(20),host='aws-1-ap-south-1.pooler.supabase.com',password='fixture-p@ss:/# word',token='fixture-private-token';
const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'templateapp67-oss/studioflow',GITHUB_EVENT_NAME:'pull_request',
  SUPABASE_PREVIEW_PROJECT_REF:ref,SUPABASE_ACCESS_TOKEN:token,SUPABASE_DB_PASSWORD:password};
const primary=db_host=>({database_type:'PRIMARY',db_name:'postgres',db_host});
const config=[primary(host),{database_type:'READ_REPLICA',db_name:'postgres',db_host:'other.pooler.supabase.com'}];
const uri=(project,hostname)=>'postgresql://postgres.'+project+':'+encodeURIComponent(password)+'@'+hostname+':5432/postgres?sslmode=require';
const url=uri(ref,host),parsed=new URL(url),output=[];
assert.equal(parsed.username,'postgres.'+ref);
assert.equal(decodeURIComponent(parsed.password),password);
assert.equal(parsed.port,'5432');
assert.equal(parsed.searchParams.get('sslmode'),'require');
let requested=0,spawned=0;
const request=async(target,options)=>{requested++;assert.equal(target,'https://api.supabase.com/v1/projects/'+ref+'/config/database/pooler');assert.equal(options.headers.Authorization,'Bearer '+token);assert.equal(options.redirect,'error');return {ok:true,json:async()=>config};};
const fixtureRun=(cmd,args,opts)=>{
  spawned++;assert.equal(cmd,'supabase');assert.deepEqual(args,['db','push','--dry-run','--remote='+url]);
  assert.equal(opts.env.SUPABASE_ACCESS_TOKEN,undefined);assert.equal(opts.env.SUPABASE_DB_PASSWORD,undefined);
  return {status:0,stdout:'Target: '+url+' '+password+' '+encodeURIComponent(password),stderr:token};
};
const deps={request,run:fixtureRun,log:x=>output.push(x)};
await previewDryRun(env,deps);
assert.equal(requested,1);assert.equal(spawned,1);
for(const secret of [url,password,encodeURIComponent(password),token])assert.ok(!output.join('\n').includes(secret));
for(const bad of ['wrong','https://supabase.com','zilwgiuiygqqardzutxi','nuwhwhlbhirzcrwzquzg','ckgrgnokgxgjxzfeoigg','nkcjuspxzuhfohghvoqx']){
  await assert.rejects(previewDryRun({...env,SUPABASE_PREVIEW_PROJECT_REF:bad},deps),/non-production preview/);
}
assert.equal(requested,1);assert.equal(spawned,1);
for(const bad of [null,[],[primary('evil.example.com')],[primary('aws.pooler.supabase.com.evil.example')],[primary('x.pooler.supabase.com'),primary('y.pooler.supabase.com')]]){
  await assert.rejects(previewDryRun(env,{...deps,request:async()=>({ok:true,json:async()=>bad})}),/could not validate the response/);
}
assert.equal(spawned,1);
await assert.rejects(previewDryRun(env,{...deps,run:()=>({status:1,stderr:'IPv4 fixture failed'})}),/dry-run failed/);
const dedicatedRef='jocmdjrqdhesvbmrlnko',dedicatedHost='aws-0-ap-south-1.pooler.supabase.com';
const dedicatedURL=uri(dedicatedRef,dedicatedHost);
let dedicatedCalls=0;
for(const accessToken of [undefined,'',token]){
  const dedicatedEnv={...env,SUPABASE_PREVIEW_PROJECT_REF:dedicatedRef,SUPABASE_ACCESS_TOKEN:accessToken};
  const dedicatedOutput=[];
  await previewDryRun(dedicatedEnv,{
    discover:()=>assert.fail('Dedicated Preview must not request Management API'),
    request:()=>assert.fail('Dedicated Preview must not request Management API'),
    run:(cmd,args,opts)=>{dedicatedCalls++;assert.equal(cmd,'supabase');assert.deepEqual(args,['db','push','--dry-run','--remote='+dedicatedURL]);assert.equal(opts.env.SUPABASE_ACCESS_TOKEN,undefined);assert.equal(opts.env.SUPABASE_DB_PASSWORD,undefined);return {status:0,stdout:'connected '+dedicatedURL+' '+password+' '+encodeURIComponent(password),stderr:accessToken};},
    log:x=>dedicatedOutput.push(x)});
  for(const secret of [dedicatedURL,password,encodeURIComponent(password),accessToken].filter(Boolean))assert.ok(!dedicatedOutput.join('\n').includes(secret));
}
assert.equal(dedicatedCalls,3);
await assert.rejects(previewDryRun({...env,SUPABASE_PREVIEW_PROJECT_REF:dedicatedRef,SUPABASE_DB_PASSWORD:''},deps),/non-production preview/);
await assert.rejects(previewDryRun({...env,SUPABASE_ACCESS_TOKEN:''},deps),/non-production preview/);
await assert.rejects(previewDryRun({...env,SUPABASE_PREVIEW_PROJECT_REF:dedicatedRef},{...deps,run:()=>({status:1,stderr:'fixture database authentication failed'})}),/dry-run failed/);
console.log('PASS: dedicated Preview uses exact pinned host and real TLS dry-run regardless of Management API token; missing password and database failures are rejected.');
console.log('PASS: Preview-only IPv4 primary pooler discovery, correct session port, dry-run only, protected-ref rejection, host validation and credential redaction.');
