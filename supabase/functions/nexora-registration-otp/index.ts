import {createClient} from 'npm:@supabase/supabase-js@2.117.3';
import {createRegistrationGateway} from '../_shared/openwaRegistration.ts';
import {createRegistrationChallengeService} from '../_shared/openwaRegistrationChallenge.ts';
import {createRegistrationChallengeStore} from '../_shared/openwaRegistrationStore.ts';
import {createRegistrationRequestHandler} from '../_shared/openwaRegistrationRequest.ts';

// This function is excluded from the generic production deploy list. In
// addition, both this switch and the private database rollout must be enabled
// by an approved release; no default origin or key can make it send messages.
const env=(key:string)=>Deno.env.get(key)??'';
const publicKey=env('NEXORA_REGISTRATION_PUBLIC_KEY')||env('SUPABASE_ANON_KEY');
const allowedOrigins=new Set(env('NEXORA_REGISTRATION_ALLOWED_ORIGINS').split(',').map(s=>s.trim()).filter(s=>{
  try{const url=new URL(s);return url.protocol==='https:'&&url.origin===s;}catch{return false;}
}));
const db=()=>createClient(env('SUPABASE_URL'),env('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
const handler=createRegistrationRequestHandler({
  enabled:env('NEXORA_REGISTRATION_OTP_ENABLED')==='true'&&!!env('NEXORA_REGISTRATION_TURNSTILE_SECRET')&&!!publicKey,
  allowedOrigins,publicKey,
  async authenticatedGoogleUid(token){
    const {data,error}=await db().auth.getUser(token);
    return error?null:data.user?.id??null;
  },
  async eligible(subject,phone){
    const {data,error}=await db().rpc('nexora_registration_intent_eligible',{p_kind:subject.kind,p_value:subject.value,p_phone:phone});
    return !error&&data===true;
  },
  async complete(subject,phone,id,proof,name,birthDate,preverifiedEmail,preverifiedPhone){
    const rpc=preverifiedPhone?'nexora_registration_complete_google_phone':preverifiedEmail?'nexora_registration_complete_google_preverified':'nexora_registration_complete_account';
    const {data,error}=await db().rpc(rpc,{p_uid:subject.value,...(preverifiedEmail||preverifiedPhone?{}:{p_kind:subject.kind}),p_phone:phone,p_id:id,p_proof:proof,p_name:name,p_birth_date:birthDate});
    return !error&&data===true;
  },
  async registerPhone(phone,id,proof,name,birthDate,password,referral){
    // Fail before creating an account if this project does not accept
    // phone/password sign-in. Never turn on email auto-confirm or SMS delivery.
    const settings=await fetch(env('SUPABASE_URL')+'/auth/v1/settings',{headers:{apikey:publicKey},signal:AbortSignal.timeout(10000)});
    if(!settings.ok||(await settings.json()).external?.phone!==true)return false;
    const client=db();
    if(referral){
      const {data,error}=await client.rpc('studioflow_customer_validate_ref',{p_code:referral});
      if(error||!data)return false;
    }
    const {data,error}=await client.auth.admin.createUser({phone:'+'+phone,phone_confirm:true,password,user_metadata:{
      role:'customer',source:'studioflow',full_name:name,date_of_birth:birthDate,whatsapp_number:'+'+phone,
      phone_number:'+'+phone,customer_referral_code:referral,nexora_registration_challenge_id:id,nexora_registration_proof:proof,
    }});
    // The Auth insert trigger atomically consumes the one-time phone proof.
    // No email is invented or marked verified; no SMS/email OTP is requested.
    return !error&&!!data.user;
  },
  async human(token,hostname){
    const secret=env('NEXORA_REGISTRATION_TURNSTILE_SECRET');
    if(!secret)return false;
    const response=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),body:new URLSearchParams({secret,response:token}),
    });
    if(!response.ok)return false;
    const result=await response.json();
    return result.success===true&&result.hostname===hostname&&result.action==='nexora-registration';
  },
  async service(){
    const client=db();
    return createRegistrationChallengeService(env('NEXORA_REGISTRATION_HMAC_KEY'),
      createRegistrationChallengeStore((name,args)=>client.rpc(name,args)),
      createRegistrationGateway({origin:env('NEXORA_REGISTRATION_OPENWA_ORIGIN'),slug:'nexora-registration',apiKey:env('NEXORA_REGISTRATION_OPENWA_KEY')}));
  },
});
Deno.serve((request:Request)=>{
  // The anonymous email signup path accepts only the project's public key;
  // authenticated Google requests additionally require Auth getUser in handler.
  // OPTIONS is intentionally delegated to its strict origin check.
  if(request.method!=='OPTIONS'&&(!publicKey||request.headers.get('apikey')!==publicKey))
    return new Response(JSON.stringify({ok:false}),{status:403,headers:{'Cache-Control':'no-store','Content-Type':'application/json'}});
  return handler(request);
});
