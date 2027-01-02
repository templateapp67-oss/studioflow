import assert from 'node:assert/strict';
import { validatePreviewRef,sessionPoolerHost,poolerUrl,runPreviewDryRun } from './supabase-preview-dry-run.mjs';
const ref='a'.repeat(20),host='aws-1-ap-south-1.pooler.supabase.com',password='fixture-p@ss:/# word',token='fixture-private-token';
const config=[{database_type:'PRIMARY',db_host:host},{database_type:'READ_REPLICA',db_host:'other.pooler.supabase.com'}];
assert.equal(sessionPoolerHost(config),host);
for(const bad of [null,[],[{database_type:'PRIMARY',db_host:'evil.example.com'}],[{database_type:'PRIMARY',db_host:'aws.pooler.supabase.com.evil.example'}],[{database_type:'PRIMARY',db_host:'x.pooler.supabase.com'},{database_type:'PRIMARY',db_host:'y.pooler.supabase.com'}]])assert.throws(()=>sessionPoolerHost(bad));
for(const bad of ['wrong','https://supabase.com','zilwgiuiygqqardzutxi','nuwhwhlbhirzcrwzquzg','ckgrgnokgxgjxzfeoigg','nkcjuspxzuhfohghvoqx'])assert.throws(()=>validatePreviewRef(bad));
const url=poolerUrl(ref,host,password),parsed=new URL(url);
assert.equal(parsed.username,'postgres.'+ref);assert.equal(decodeURIComponent(parsed.password),password);assert.equal(parsed.port,'5432');assert.equal(parsed.searchParams.get('sslmode'),'require');
const env={SUPABASE_PREVIEW_PROJECT_REF:ref,SUPABASE_ACCESS_TOKEN:token,SUPABASE_DB_PASSWORD:password},output=[];let requested=0,spawned=0;
const request=async(target,options)=>{requested++;assert.equal(target,'https://api.supabase.com/v1/projects/'+ref+'/config/database/pooler');assert.equal(options.headers.Authorization,'Bearer '+token);assert.equal(options.redirect,'error');return {ok:true,json:async()=>config};};
const spawn=(cmd,args,opts)=>{spawned++;assert.equal(cmd,'supabase');assert.deepEqual(args,['db','push','--dry-run','--remote='+url]);assert.equal(opts.env.SUPABASE_ACCESS_TOKEN,undefined);assert.equal(opts.env.SUPABASE_DB_PASSWORD,undefined);return {status:0,stdout:'Target: '+url+' '+password+' '+encodeURIComponent(password),stderr:token};};
await runPreviewDryRun({env,request,spawn,print:x=>output.push(x),report:x=>output.push(x)});assert.equal(requested,1);assert.equal(spawned,1);
for(const secret of [url,password,encodeURIComponent(password),token])assert.ok(!output.join('\n').includes(secret));
await assert.rejects(runPreviewDryRun({env:{...env,SUPABASE_PREVIEW_PROJECT_REF:'zilwgiuiygqqardzutxi'},request,spawn}));assert.equal(requested,1);assert.equal(spawned,1);
await assert.rejects(runPreviewDryRun({env,request:async()=>({ok:true,json:async()=>[{database_type:'PRIMARY',db_host:'attacker.invalid'}]}),spawn}));assert.equal(spawned,1);
await assert.rejects(runPreviewDryRun({env,request,spawn:()=>({status:1,stderr:'IPv4 fixture failed'}),print:()=>{},report:()=>{}}),/dry-run failed/);
const dedicatedRef='jocmdjrqdhesvbmrlnko',dedicatedHost='aws-0-ap-south-1.pooler.supabase.com';
const dedicatedURL=poolerUrl(dedicatedRef,dedicatedHost,password);
assert.throws(()=>poolerUrl(dedicatedRef,host,password),/host mismatch/);
let dedicatedCalls=0;
for(const accessToken of [undefined,'',token]){
  const dedicatedEnv={...env,SUPABASE_PREVIEW_PROJECT_REF:dedicatedRef,SUPABASE_ACCESS_TOKEN:accessToken};
  const dedicatedOutput=[];
  await runPreviewDryRun({env:dedicatedEnv,request:async()=>{throw Error('Dedicated Preview must not request Management API');},
    spawn:(cmd,args,opts)=>{dedicatedCalls++;assert.equal(cmd,'supabase');assert.deepEqual(args,['db','push','--dry-run','--remote='+dedicatedURL]);assert.equal(opts.env.SUPABASE_ACCESS_TOKEN,undefined);assert.equal(opts.env.SUPABASE_DB_PASSWORD,undefined);return {status:0,stdout:'connected '+dedicatedURL+' '+password+' '+encodeURIComponent(password),stderr:accessToken};},
    print:x=>dedicatedOutput.push(x),report:x=>dedicatedOutput.push(x)});
  for(const secret of [dedicatedURL,password,encodeURIComponent(password),accessToken].filter(Boolean))assert.ok(!dedicatedOutput.join('\n').includes(secret));
}
assert.equal(dedicatedCalls,3);
await assert.rejects(runPreviewDryRun({env:{...env,SUPABASE_PREVIEW_PROJECT_REF:dedicatedRef,SUPABASE_DB_PASSWORD:''},request,spawn}),/password unavailable/);
await assert.rejects(runPreviewDryRun({env:{...env,SUPABASE_ACCESS_TOKEN:''},request,spawn}),/token unavailable/);
await assert.rejects(runPreviewDryRun({env:{...env,SUPABASE_PREVIEW_PROJECT_REF:dedicatedRef},request,spawn:()=>({status:1,stderr:'fixture database authentication failed'}),print:()=>{},report:()=>{}}),/dry-run failed/);
console.log('PASS: dedicated Preview uses exact pinned host and real dry-run regardless of Management API token; missing password and database failures are rejected.');
console.log('PASS: Preview-only IPv4 primary pooler discovery, correct session port, dry-run only, protected-ref rejection, host validation and credential redaction.');
