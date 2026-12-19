import {useCallback,useEffect,useRef,useState} from 'react';
import type {Session} from '@supabase/supabase-js';
import {supabase} from '../../lib/supabase';
import {isCustomerProfileContactConflict} from '../../lib/customerProfileErrors';
import {message} from './model';
import {isRecord} from '../../lib/normalizeWorkspace';
import {withTimeout} from '../../lib/asyncDeadline';
import {buildStorageFileName,validateUploadFile} from '../../utils/fileSignature';
export type CustomerProfile={customer_id?:string;full_name:string;phone:string;photo_path?:string;referral_code?:string;whatsapp_number?:string;date_of_birth?:string;verified_phone_e164?:string;phone_identity_status?:'unverified'|'ambiguous'|'verified';phone_identity_conflict_count?:number};
export type CustomerPreferences={theme:'light'|'dark';language:'en'|'hi';notifications_enabled?:boolean};
const EMPTY:CustomerProfile={full_name:'',phone:''};
const OWN_PROFILE_FIELDS='customer_id,full_name,phone,photo_path,referral_code,whatsapp_number,date_of_birth';
const OPTIONAL_IDENTITY_FIELDS='verified_phone_e164,phone_identity_status,phone_identity_conflict_count';

function isMissingOptionalProfileColumn(error:{code?:string;message?:string;details?:string}){
 return (error.code==='42703'||error.code==='PGRST204')
  && /\b(?:verified_phone_e164|phone_identity_status|phone_identity_conflict_count)\b/i.test(
   [error.message,error.details].join(' ')
  );
}

// Missing-RPC fallback is intentionally read-only. Do not call the legacy
// combined write, which cannot preserve the split contact-claim safeguards.
export function isMissingCustomerProfileSaveRpc(error:{code?:string;message?:string;details?:string}|null,rpc:string){
 if(!error||(error.code!=='PGRST202'&&error.code!=='42883'))return false;
 const text=[error.message,error.details].join(' ');
 if(rpc==='studioflow_customer_update_non_contact_details'){
  return /\bstudioflow_customer_update_non_contact_details\b/i.test(text);
 }
 if(rpc==='studioflow_customer_update_contact_details'){
  return /\bstudioflow_customer_update_contact_details\b/i.test(text);
 }
 return false;
}

/**
 * True when a failure is really "this request had no valid session", not a bug.
 *
 * The RPC is granted to `authenticated` only, so when the browser holds an
 * expired or absent access token PostgREST runs the call as `anon` and Postgres
 * answers `permission denied for function studioflow_android_profile`. Reporting
 * that as "Could not load your customer profile" with a Retry button is a dead
 * end: retrying sends the same dead token and fails identically, forever.
 * The grants themselves are correct (20261128000000); the fix belongs here.
 */
export function isMissingSessionError(error:unknown){
 const code=String((error as any)?.code??'');
 const text=(error instanceof Error?error.message:String((error as any)?.message??''))||'';
 if(code==='42501'||code==='PGRST301')return true;
 return /permission denied for function|JWT expired|invalid JWT|not authenticated|sign in required/i.test(text);
}
export const CUSTOMER_BUCKET='nexora-customer-private';
/**
 * A contact-identity collision must not make an authenticated customer lose
 * access to their own profile. The profile RPC can hydrate legacy fields and
 * therefore run the contact guards; on that specific error, read only this
 * Auth user's row through the existing customer_id = auth.uid() RLS policy.
 */
export function isCustomerIdentityConflictError(error:unknown){
 const value=error&&typeof error==='object'?error as {code?:unknown;message?:unknown;details?:unknown;hint?:unknown;constraint?:unknown}:{};
 const text=[value.message,value.details,value.hint,value.constraint,error instanceof Error?error.message:'']
  .filter(part=>typeof part==='string').join(' ').toLowerCase();
 return [
  /this phone or whatsapp number is already associated with another nexora account/i,
  /this phone number is already associated with another account contact/i,
  /this phone number is already saved on another customer profile/i,
  /phone number is already associated with an existing customer account/i,
 ].some(pattern=>pattern.test(text))
  ||/studioflow_customer_phone_(?:signup|link)_unique/.test(text);
}
export async function readCustomerProfile(uid:string){
 let data:any=null,identityConflict=false;
 try{
  const result=await withTimeout(supabase.rpc('studioflow_android_profile'),15000,'Loading your customer profile');
  if(result.error)throw result.error;
  data=result.data;
  if(data!=null&&!isRecord(data))throw new Error('Your customer profile returned invalid data. Please retry.');
 }catch(error){
  if(!isCustomerIdentityConflictError(error))throw error;
  identityConflict=true;
  // Do not query another account, auth.users metadata, or the conflict inventory.
  // The RLS policy permits this SELECT only for the current auth.uid().
  const readOwn=(fields:string)=>withTimeout(
   supabase.from('studioflow_android_profiles').select(fields)
    .eq('customer_id',uid).maybeSingle(),
   12000,
   'Loading your own customer profile'
  );
  let own=await readOwn(`${OWN_PROFILE_FIELDS},${OPTIONAL_IDENTITY_FIELDS}`);
  // An older database may not have the identity migration yet. Do not
  // infer verification from a contact phone or hide other database errors.
  if(own.error&&isMissingOptionalProfileColumn(own.error)){
   own=await readOwn(OWN_PROFILE_FIELDS);
  }
  if(own.error)throw own.error;
  data=own.data;
 }
 const missing=data==null;
 // Preserve the empty profile contract when there is no row to normalize.
 const profile:CustomerProfile=missing?{...EMPTY}:{
  ...data,
  full_name:typeof data?.full_name==='string'?data.full_name:'',
  phone:typeof data?.phone==='string'?data.phone:'',
  verified_phone_e164:typeof data?.verified_phone_e164==='string'?data.verified_phone_e164:undefined,
  phone_identity_status:
   data?.phone_identity_status==='verified'||data?.phone_identity_status==='ambiguous'||data?.phone_identity_status==='unverified'
    ?data.phone_identity_status:undefined,
  phone_identity_conflict_count:typeof data?.phone_identity_conflict_count==='number'?data.phone_identity_conflict_count:0
 };
 let photoUrl='',photoError='';
 if(typeof profile.photo_path==='string'&&profile.photo_path){
  try{
   const result=await withTimeout(supabase.storage.from(CUSTOMER_BUCKET).createSignedUrl(profile.photo_path,3600),12000,'Loading your profile photo');
   if(result.error||!result.data?.signedUrl)throw result.error||new Error('No photo link');
   photoUrl=result.data.signedUrl;
  }catch{
   photoError='Profile photo could not load. Retry to refresh its private link.';
  }
 }
 return{profile,photoUrl,photoError,missing,identityConflict};
}
export async function prepareAvatar(file:File):Promise<Blob>{if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Choose a JPEG, PNG or WebP photograph.');if(file.size>10*1024*1024)throw new Error('Choose a photograph smaller than 10 MB.');await validateUploadFile(file,{maxBytes:10*1024*1024,allowed:['jpeg','png','webp']});const image=await createImageBitmap(file);try{const size=Math.min(640,image.width,image.height);if(size<1)throw new Error('This image could not be opened.');const canvas=document.createElement('canvas');canvas.width=size;canvas.height=size;const context=canvas.getContext('2d');if(!context)throw new Error('Photo processing is unavailable. Try another image.');const crop=Math.min(image.width,image.height);context.fillStyle='#ffffff';context.fillRect(0,0,size,size);context.drawImage(image,(image.width-crop)/2,(image.height-crop)/2,crop,crop,0,0,size,size);return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('Photo could not be prepared.')),'image/jpeg',.88));}finally{image.close();}}
export async function uploadCustomerAvatar(uid:string,blob:Blob){if(!uid)throw new Error('Sign in before uploading your profile photograph.');const check=await validateUploadFile(blob,{maxBytes:5*1024*1024,allowed:['jpeg']});const path=buildStorageFileName(check.signature,`${uid}/photos`);const bucket=supabase.storage.from(CUSTOMER_BUCKET);const result=await bucket.upload(path,blob,{contentType:'image/jpeg',upsert:false});if(result.error)throw result.error;const record=await supabase.rpc('studioflow_android_record_upload',{p_path:path,p_document:false});if(record.error){await bucket.remove([path]).catch(()=>{});throw record.error;}return path;}
export function useCustomerProfile(session:Session|null,revision:number){
 const uid=session?.user?.id||'',current=useRef(uid),ticket=useRef(0);current.current=uid;
 const [state,setState]=useState<{uid:string;profile:CustomerProfile;photoUrl:string;preferences:CustomerPreferences;loaded:boolean;missing?:boolean;failed?:boolean;authRequired?:boolean;contactConflict?:boolean}>({uid:'',profile:EMPTY,photoUrl:'',preferences:{theme:'light',language:'en'},loaded:false}),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const reload=useCallback(async()=>{const id=++ticket.current;setError('');if(!uid){let preferences:CustomerPreferences={theme:'light',language:'en'};try{const local=JSON.parse(localStorage.getItem('nexora_customer_preferences_v1')||'{}');preferences={theme:local.theme==='dark'?'dark':'light',language:local.language==='hi'?'hi':'en'}}catch{}setState({uid:'',profile:EMPTY,photoUrl:'',preferences,loaded:true});return;}
 try{const [result,prefs]=await Promise.all([readCustomerProfile(),withTimeout(supabase.from('studioflow_customer_preferences').select('theme,language,notifications_enabled').eq('customer_id',uid).maybeSingle(),15000,'Loading your preferences')]);if(id!==ticket.current||current.current!==uid)return;if(prefs.error)throw prefs.error;setError(result.photoError);setState({uid,...result,preferences:prefs.data||{theme:'light',language:'en'},loaded:true,failed:false});}catch(e){if(id===ticket.current&&current.current===uid){setError(message(e));{const authRequired=isMissingSessionError(e),contactConflict=isCustomerProfileContactConflict(e);setState(s=>s.uid===uid?{...s,loaded:true,failed:true,authRequired,contactConflict}:{uid,profile:EMPTY,photoUrl:'',preferences:{theme:'light',language:'en'},loaded:true,failed:true,authRequired,contactConflict})}}}},[uid]);
 const [state,setState]=useState<{uid:string;profile:CustomerProfile;photoUrl:string;preferences:CustomerPreferences;loaded:boolean;missing?:boolean;failed?:boolean;authRequired?:boolean;identityConflict?:boolean}>({uid:'',profile:EMPTY,photoUrl:'',preferences:{theme:'light',language:'en'},loaded:false}),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const reload=useCallback(async()=>{const id=++ticket.current;setError('');if(!uid){let preferences:CustomerPreferences={theme:'light',language:'en'};try{const local=JSON.parse(localStorage.getItem('nexora_customer_preferences_v1')||'{}');preferences={theme:local.theme==='dark'?'dark':'light',language:local.language==='hi'?'hi':'en'}}catch{}setState({uid:'',profile:EMPTY,photoUrl:'',preferences,loaded:true});return;}
 try{
 const result=await readCustomerProfile(uid);
 let preferences:CustomerPreferences={theme:'light',language:'en'},preferencesError='';
 try{
  const prefs=await withTimeout(supabase.from('studioflow_customer_preferences').select('theme,language,notifications_enabled').eq('customer_id',uid).maybeSingle(),15000,'Loading your preferences');
  if(prefs.error)throw prefs.error;
  preferences=prefs.data||preferences;
 }catch(e){preferencesError=message(e);}
 if(id!==ticket.current||current.current!==uid)return;
 setError(result.photoError||preferencesError);
 const identityConflict=result.identityConflict||Number(result.profile.phone_identity_conflict_count||0)>0;
 setState({uid,...result,identityConflict,preferences,loaded:true,failed:false});
 }catch(e){if(id===ticket.current&&current.current===uid){setError(message(e));{const authRequired=isMissingSessionError(e);setState(s=>s.uid===uid?{...s,loaded:true,failed:true,authRequired,identityConflict:false}:{uid,profile:EMPTY,photoUrl:'',preferences:{theme:'light',language:'en'},loaded:true,failed:true,authRequired,identityConflict:false})}}}},[uid]);
 useEffect(()=>{void reload();return()=>{ticket.current++}},[reload,revision]);
 useEffect(()=>{if(!uid)return;const visible=()=>{if(!document.hidden)void reload()};window.addEventListener('focus',visible);window.addEventListener('nexora-customer-profile-updated',visible);const timer=setInterval(visible,25*60*1000);document.addEventListener('visibilitychange',visible);return()=>{clearInterval(timer);window.removeEventListener('focus',visible);window.removeEventListener('nexora-customer-profile-updated',visible);document.removeEventListener('visibilitychange',visible)}},[uid,reload]);
 async function saveProfile(full_name:string,phone:string){if(!uid)throw new Error('Sign in to edit your profile.');setBusy(true);setError('');try{const {error}=await supabase.rpc('studioflow_android_save_profile',{p_name:full_name.trim(),p_phone:phone.trim()});if(error)throw error;if(current.current===uid)setState(s=>s.uid===uid?{...s,profile:{...s.profile,full_name:full_name.trim(),phone:phone.trim()}}:s);}finally{setBusy(false)}}
 async function saveDetails(full_name:string,phone:string,whatsapp:string,birthDate:string){
  if(!uid)throw new Error('Sign in to edit your profile.');
  setBusy(true);setError('');
  try{
   const nonContactRpc='studioflow_customer_update_non_contact_details';
   const nonContact=await supabase.rpc(nonContactRpc,{
    p_name:full_name.trim(),p_birth_date:birthDate
   });
   if(isMissingCustomerProfileSaveRpc(nonContact.error,nonContactRpc)){
    throw new Error('Profile editing is temporarily unavailable because the database update is pending. No changes were saved. You can still view your profile and bookings.');
   }
   if(nonContact.error)throw nonContact.error;
   if(current.current!==uid)throw new Error('Your account changed. Please sign in again before saving contact details.');
   const contactRpc='studioflow_customer_update_contact_details';
   const contact=await supabase.rpc(contactRpc,{
    p_phone:phone.trim(),p_whatsapp:whatsapp
   });
   if(contact.error){
    await reload();
    if(isMissingCustomerProfileSaveRpc(contact.error,contactRpc)){
     throw new Error('Your name and date of birth were saved. Phone and WhatsApp editing is temporarily unavailable because the database update is pending. Your contact details were not changed.');
    }
    throw new Error('Your name and date of birth were saved. The phone/WhatsApp change was not saved: '+message(contact.error));
   }
   if(current.current===uid){await reload();window.dispatchEvent(new Event('nexora-customer-profile-updated'));}
  }finally{setBusy(false)}
 }
 async function uploadPhoto(file:File){if(!uid)throw new Error('Sign in to upload a photo.');setBusy(true);setError('');try{const blob=await prepareAvatar(file);if(current.current!==uid)throw new Error('Your account changed. Please try again.');await uploadCustomerAvatar(uid,blob);if(current.current===uid){await reload();window.dispatchEvent(new Event('nexora-customer-profile-updated'));}}finally{setBusy(false)}}
 async function savePreferences(preferences:CustomerPreferences){setBusy(true);try{if(uid){const {error}=await supabase.from('studioflow_customer_preferences').upsert({customer_id:uid,...preferences,updated_at:new Date().toISOString()},{onConflict:'customer_id'});if(error)throw error;}else{try{localStorage.setItem('nexora_customer_preferences_v1',JSON.stringify(preferences))}catch{}}if(current.current===uid)setState(s=>s.uid===uid?{...s,preferences}:s);}finally{setBusy(false)}}
 const mine=state.uid===uid?state:{uid,profile:EMPTY,photoUrl:'',preferences:{theme:'light',language:'en'} as CustomerPreferences,loaded:false};
 return {...mine,error:state.uid===uid?error:'',busy,reload,saveProfile,saveDetails,uploadPhoto,savePreferences};
}
