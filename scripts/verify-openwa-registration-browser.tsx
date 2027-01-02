import React from 'react';
import {createRoot} from 'react-dom/client';
import {AuthPage} from '../src/components/AuthPage';
import {ProfileCompletionGate} from '../src/components/ProfileCompletionGate';
import {customerWhatsApp} from '../src/lib/customerWhatsApp';
import {completeRegistration} from '../src/lib/customerRegistrationOtp';
import {supabase} from '../src/lib/supabase';
import '../src/index.css';

const events={signups:[] as any[],requests:[] as any[],completed:0,google:0};
(window as any).__registrationFixture=events;
const noSession=()=>({data:{session:null},error:null});
(supabase.auth as any).getSession=async()=>noSession();
(supabase.auth as any).onAuthStateChange=()=>({data:{subscription:{unsubscribe(){}}}});
(supabase.auth as any).signUp=async(payload:any)=>{
  events.signups.push(payload.options?.data);
  return {data:{user:{id:'fixture-user',identities:[{}]},session:null},error:null};
};
(supabase.auth as any).signInWithPassword=async(payload:any)=>{
  sessionStorage.setItem('fixture-registration-result',JSON.stringify({phone:payload.phone,signup:events.signups.at(-1),requests:events.requests.map(r=>r.action)}));
  return {data:{user:{id:'fixture-user',user_metadata:{role:'customer'}},session:{user:{id:'fixture-user',user_metadata:{role:'customer'}}}},error:null};
};
(supabase.auth as any).signInWithOAuth=async()=>{events.google++;return {data:{provider:'google',url:'https://accounts.google.com/o/oauth2/v2/auth'},error:null};};
(supabase as any).rpc=async()=>({data:true,error:null});
Object.defineProperty(supabase,'functions',{value:{invoke:async(name:string,{body}:any)=>{
  if(name!=='nexora-registration-otp')return {data:null,error:new Error('Unexpected fixture function')};
  events.requests.push(body);
  if(body.action==='google-signin-check')return{data:{ok:true,next:body.email==='registered@example.test'?'signin':'signup'},error:null};
  if(body.action==='send')return{data:{ok:true,challengeId:'00000000-0000-4000-8000-000000000123',expiresIn:300},error:null};
  if(body.action==='verify')return body.otp==='123456'?{data:{ok:true,proof:'a'.repeat(64)},error:null}:{data:null,error:{message:'wrong code'}};
  if(body.action==='register'){events.signups.push({phone:body.phone,proof:body.proof,kind:body.kind,hasEmail:body.email!==undefined});return{data:{ok:true},error:null};}
  if(body.action==='complete'){events.completed++;return{data:{ok:true},error:null};}
  throw new Error('Unexpected fixture action');
}}});
// Test fixture only: no real Turnstile challenge or third-party calls.
(window as any).turnstile={render(_el:any,opts:any){if(opts.action==='nexora-registration'){if(opts.sitekey!=='fixture-registration-site-key')throw Error('Wrong registration site key');opts.callback('local-test-human-token');}return 'fixture-widget';},reset(){}};
const root=createRoot(document.getElementById('root')!);
if(new URLSearchParams(location.search).has('profile')){
  root.render(<ProfileCompletionGate role="customer" registrationKind="google" initial={{fullName:'Test Customer',dateOfBirth:'1995-01-01',whatsappNumber:'9876543210'}} onSubmit={async(values,proof)=>{
    await completeRegistration({kind:'google',phone:customerWhatsApp(values.whatsappNumber)||''},proof,values.fullName,values.dateOfBirth);
    root.render(<p>Registration complete</p>);
  }}/>);
}else if(sessionStorage.getItem('fixture-registration-result'))root.render(<p>Registration complete</p>);
else root.render(<AuthPage customerMode={!new URLSearchParams(location.search).has("ownerFixture")} initialMode="signup" compact/>);
