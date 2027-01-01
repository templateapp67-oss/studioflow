// Production build gate. It never sends WhatsApp OTPs or mutates a database.
import {pathToFileURL} from 'node:url';

const PROJECT='https://zilwgiuiygqqardzutxi.supabase.co';
const GATEWAY='https://otp.nexorasalon.online';
export async function registrationProductionPreflight(env,fetcher=fetch){
  const enabled=env.VITE_NEXORA_REGISTRATION_OTP_ENABLED||'false';
  if(enabled==='false')return 'Registration OTP disabled; no gateway calls.';
  if(enabled!=='true')throw Error('Invalid registration feature flag; use true or false.');
  if(env.VITE_SUPABASE_URL!==PROJECT||!env.VITE_SUPABASE_ANON_KEY||
     !env.VITE_NEXORA_REGISTRATION_TURNSTILE_SITE_KEY||
     env.NEXORA_REGISTRATION_PRODUCTION_GATEWAY_ORIGIN!==GATEWAY){
    throw Error('Registration production configuration incomplete or not the reviewed environment.');
  }
  const key=env.VITE_SUPABASE_ANON_KEY;
  let publicKey=key.startsWith('sb_publishable_');
  if(key.split('.').length===3){
    try{publicKey=JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString('utf8')).role==='anon';}catch{publicKey=false;}
  }
  if(!publicKey)throw Error('A public Supabase key is required.');
  const options={redirect:'error',signal:AbortSignal.timeout(10000)};
  const health=await fetcher(GATEWAY+'/health',options);
  if(!health.ok)throw Error('Registration production gateway is unavailable.');
  const h=await health.json();
  if(h.ok!==true||h.service!=='openwa-otp'||h.provider!=='baileys'||h.whatsappReady!==true||h.recipientMode!=='any-valid-indian-number'||!Number.isSafeInteger(h.activeSenders)||h.activeSenders<1){
    throw Error('Registration production WhatsApp sender is not ready.');
  }
  const headers={'apikey':key,'Content-Type':'application/json',...(key.split('.').length===3?{authorization:'Bearer '+key}:{})};
  const rpc=await fetcher(PROJECT+'/rest/v1/rpc/nexora_registration_required',{...options,method:'POST',headers,body:'{}'});
  if(!rpc.ok||await rpc.json()!==true)throw Error('Registration production rollout and migrations are not enabled/verified.');
  // Intentionally invalid action: proves the dedicated Edge route is enabled
  // and accessible but can never trigger an OTP, verification or account write.
  const edge=await fetcher(PROJECT+'/functions/v1/nexora-registration-otp',{...options,method:'POST',headers:{...headers,origin:'https://nexorasalon.online'},body:'{"action":"production-readiness-check"}'});
  if(edge.status!==400)throw Error('Registration production Edge function is not ready.');
  return 'Registration production gateway, schema and Edge boundary verified; no OTP sent.';
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(await registrationProductionPreflight(process.env));}
  catch(error){console.error(error instanceof Error?error.message:'Registration readiness check failed.');process.exitCode=1;}
}
