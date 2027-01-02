// Preview-only hosted migration dry run over Supabase's IPv4 shared session pooler.
// Dedicated Preview uses the owner-confirmed dashboard endpoint. Other Preview
// projects still require authenticated Management API discovery. Never guess a
// host, change migration history, use production, or pass --yes.
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
const dedicatedPreviewRef='jocmdjrqdhesvbmrlnko';
const dedicatedPreviewHost='aws-0-ap-south-1.pooler.supabase.com';
const protectedRefs=new Set(['zilwgiuiygqqardzutxi','nuwhwhlbhirzcrwzquzg','ckgrgnokgxgjxzfeoigg','nkcjuspxzuhfohghvoqx']);
export function validatePreviewRef(ref){
  if(typeof ref!=='string'||!(/^[a-z0-9]{20}$/).test(ref)||protectedRefs.has(ref))throw Error('Invalid or protected Preview project');
  return ref;
}
export function sessionPoolerHost(config){
  if(!Array.isArray(config))throw Error('Invalid Preview pooler metadata');
  const hosts=[...new Set(config.filter(x=>x?.database_type==='PRIMARY').map(x=>x.db_host))];
  if(hosts.length!==1||typeof hosts[0]!=='string'||!(/^[a-z0-9-]+\.pooler\.supabase\.com$/).test(hosts[0]))throw Error('No unique IPv4 primary Preview session pooler');
  return hosts[0];
}
export function poolerUrl(ref,host,password){
  validatePreviewRef(ref);
  if(sessionPoolerHost([{database_type:'PRIMARY',db_host:host}])!==host||typeof password!=='string'||!password)throw Error('Incomplete Preview pooler configuration');
  if(ref===dedicatedPreviewRef&&host!==dedicatedPreviewHost)throw Error('Dedicated Preview pooler host mismatch');
  return 'postgresql://postgres.'+ref+':'+encodeURIComponent(password)+'@'+host+':5432/postgres?sslmode=require';
}
export async function runPreviewDryRun({env=process.env,request=fetch,spawn=spawnSync,print=console.log,report=console.error}={}){
  const ref=validatePreviewRef(env.SUPABASE_PREVIEW_PROJECT_REF);
  const token=env.SUPABASE_ACCESS_TOKEN,password=env.SUPABASE_DB_PASSWORD;
  if(!password)throw Error('Preview database password unavailable');
  let host;
  if(ref===dedicatedPreviewRef){
    // This exact non-production project has a dashboard-confirmed session pooler.
    // Database authentication still happens in the real hosted migration dry-run.
    host=dedicatedPreviewHost;
  }else{
    if(!token)throw Error('Preview Management API token unavailable');
    let response;
    try{response=await request('https://api.supabase.com/v1/projects/'+ref+'/config/database/pooler',{headers:{Authorization:'Bearer '+token,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(15000)});}catch{throw Error('Unable to retrieve Preview pooler metadata');}
    if(!response.ok)throw Error('Preview pooler metadata request was rejected (HTTP '+response.status+')');
    let config;
    try{config=await response.json();}catch{throw Error('Invalid Preview pooler metadata response');}
    host=sessionPoolerHost(config);
  }
  const url=poolerUrl(ref,host,password);
  // CLI v3 ignores --password when --remote is a database URL. Encode the
  // existing Preview password into this ephemeral URL, never print it or log
  // an encoded secret. Capture child output and redact before writing CI logs.
  const clean=value=>{
    let output=String(value||'');
    for(const secret of new Set([url,password,encodeURIComponent(password),token].filter(Boolean)))output=output.replaceAll(secret,'[redacted]');
    return output.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi,'[redacted database URL]');
  };
  const childEnv={...env};delete childEnv.SUPABASE_ACCESS_TOKEN;delete childEnv.SUPABASE_DB_PASSWORD;
  print('Running hosted Preview migration dry-run through the IPv4 session pooler.');
  const result=spawn('supabase',['db','push','--dry-run','--remote='+url],{env:childEnv,encoding:'utf8',timeout:15*60_000,maxBuffer:4*1024*1024});
  if(result.stdout)print(clean(result.stdout));
  if(result.stderr)report(clean(result.stderr));
  if(result.error||result.signal||result.status!==0)throw Error('Hosted Preview migration dry-run failed; review the redacted CLI output');
  print('Hosted Preview migration dry-run passed.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{await runPreviewDryRun();}catch(error){console.error('::error::'+(error instanceof Error?error.message:'Preview migration dry-run failed'));process.exitCode=1;}
}
