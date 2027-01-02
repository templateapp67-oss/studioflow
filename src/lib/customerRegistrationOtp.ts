// Only the browser-safe API and short-lived registration proof are used here. No gateway
// origin, API key, service key, HMAC key or OTP is stored in browser storage.
import {supabase} from './supabase';
export const registrationUiEnabled = import.meta.env?.VITE_NEXORA_REGISTRATION_OTP_ENABLED === 'true';
export type RegistrationKind = 'email'|'phone'|'google'|'account';
export type RegistrationIntent = {kind:RegistrationKind;phone:string;email?:string};
export type RegistrationProof = {challengeId:string;proof:string;binding:string;expiresAt:number};

export function registrationBinding(intent:RegistrationIntent):string {
  const raw=intent.phone.trim().replace(/^\+/,'');
  const number=/^[6-9]\d{9}$/.test(raw)?'91'+raw:raw;
  return [intent.kind,number,intent.kind==='email'?(intent.email??'').trim().toLowerCase():''].join(':');
}
export function validRegistrationIntent(intent:RegistrationIntent){
  const raw=intent.phone.trim().replace(/^\+/,'');
  return /^(?:91)?[6-9]\d{9}$/.test(raw) &&
    (intent.kind!=='email'||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(intent.email?.trim()??''));
}
export function matchingRegistrationProof(intent:RegistrationIntent,proof:RegistrationProof|null|undefined){
  return proof?.binding===registrationBinding(intent)&&proof.expiresAt>Date.now()?proof:null;
}
export function registrationMetadata(intent:RegistrationIntent,proof:RegistrationProof|null|undefined){
  const verified=matchingRegistrationProof(intent,proof);
  if(!verified)throw new Error('Verify your WhatsApp number before creating your account.');
  return {nexora_registration_challenge_id:verified.challengeId,nexora_registration_proof:verified.proof};
}
async function request(body:Record<string,unknown>){
  const {data,error}=await supabase.functions.invoke('nexora-registration-otp',{body});
  if(error||!data||data.ok!==true){
    // A send failure is not an incorrect code. Do not expose which contact or
    // account already exists, or raw server/provider diagnostics.
    if(body.action==='send')throw new Error('Could not send WhatsApp OTP. For a new account, use a WhatsApp number and email (if required) not already linked to an account. If you already have an account, sign in. Otherwise, try again later.');
    throw new Error('WhatsApp verification could not be completed. Please check the code or try again later.');
  }
  return data as Record<string,unknown>;
}
// Only a human-verified server lookup can route a Google sign-in attempt.
// The hint is not authentication and must not authorize a workspace.
export async function googleSignInPrecheck(email:string,turnstileToken:string):Promise<'signin'|'signup'>{
  const normalized=email.trim().toLowerCase();
  if(normalized.length>254||!/^\S+@\S+\.\S+$/.test(normalized)||!turnstileToken)throw new Error('Enter your Gmail and complete human verification.');
  const {data,error}=await supabase.functions.invoke('nexora-registration-otp',{body:{action:'google-signin-check',email:normalized,turnstileToken}});
  if(error||data?.ok!==true||(data.next!=='signin'&&data.next!=='signup'))throw new Error('Could not check this account. Refresh verification and try again.');
  return data.next;
}
export async function sendRegistrationOtp(intent:RegistrationIntent,consent:boolean,turnstileToken:string){
  if(!validRegistrationIntent(intent)||!consent||!turnstileToken)throw new Error('Enter valid details, consent and complete human verification.');
  const data=await request({action:'send',...intent,consent,turnstileToken});
  if(typeof data.challengeId!=='string'||!/^[0-9a-f-]{36}$/i.test(data.challengeId)||data.expiresIn!==300)throw new Error('Could not send a WhatsApp verification code.');
  return {challengeId:data.challengeId,expiresIn:300};
}
export async function verifyRegistrationOtp(intent:RegistrationIntent,challengeId:string,otp:string,expiresAt:number):Promise<RegistrationProof>{
  const data=await request({action:'verify',...intent,challengeId,otp});
  if(typeof data.proof!=='string'||!/^[0-9a-f]{64}$/.test(data.proof))throw new Error('Invalid or expired WhatsApp code.');
  return {challengeId,proof:data.proof,binding:registrationBinding(intent),expiresAt};
}
export async function registrationPending(owner=false):Promise<boolean>{
  if(!registrationUiEnabled)return false;
  const {data,error}=await supabase.rpc(owner?'nexora_owner_registration_pending':'nexora_registration_pending');
  if(error||typeof data!=='boolean')throw new Error('Could not verify your registration status. Please retry.');
  return data;
}
export async function completeGoogleWithVerifiedPhone(intent:RegistrationIntent,proof:RegistrationProof|null|undefined,name:string,birthDate:string){
  if(intent.kind!=='phone')throw new Error('Verify your WhatsApp number before continuing.');
  const verified=matchingRegistrationProof(intent,proof);
  if(!verified)throw new Error('Verify your WhatsApp number before continuing.');
  await request({action:'complete',kind:'google',phone:intent.phone,challengeId:verified.challengeId,proof:verified.proof,name,birthDate,preverifiedPhone:true});
}
export async function completeGoogleWithVerifiedEmail(intent:RegistrationIntent,proof:RegistrationProof|null|undefined,name:string,birthDate:string){
  if(intent.kind!=='email')throw new Error('Verify your WhatsApp number before continuing.');
  const verified=matchingRegistrationProof(intent,proof);
  if(!verified)throw new Error('Select the Google account with the email you verified, or verify again.');
  await request({action:'complete',kind:'google',phone:intent.phone,challengeId:verified.challengeId,proof:verified.proof,name,birthDate,preverifiedEmail:true});
}
export async function completeRegistration(intent:RegistrationIntent,proof:RegistrationProof|null|undefined,name:string,birthDate:string){
  if(intent.kind!=='account'&&intent.kind!=='google')throw new Error('Sign in to finish registration.');
  const verified=matchingRegistrationProof(intent,proof);
  if(!verified)throw new Error('Verify your WhatsApp number before continuing.');
  await request({action:'complete',...intent,challengeId:verified.challengeId,proof:verified.proof,name,birthDate});
}

export async function completeOwnerRegistration(intent:RegistrationIntent,proof:RegistrationProof|null|undefined,name:string){
  if(intent.kind!=='email'&&intent.kind!=='account')throw new Error('Sign in to finish registration.');
  const verified=matchingRegistrationProof(intent,proof);
  if(!verified)throw new Error('Verify your WhatsApp number before continuing.');
  await request({action:'complete',kind:intent.kind==='email'?'google':'account',phone:intent.phone,challengeId:verified.challengeId,proof:verified.proof,name,owner:true,...(intent.kind==='email'?{preverifiedEmail:true}:{})});
}
