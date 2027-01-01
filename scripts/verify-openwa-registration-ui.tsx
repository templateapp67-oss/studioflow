import React,{useState} from 'react';
import {act,create} from 'react-test-renderer';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
(globalThis as any).window={setInterval,clearInterval,dispatchEvent:()=>true};
const requests:any[]=[];
let accepted=false;
let pending=false;
let denySend=false;
let googleStarts=0;
(globalThis as any).__registrationSupabase={
  functions:{async invoke(name:string,{body}:any){assert.equal(name,'nexora-registration-otp');requests.push(body);
    if(body.action==='google-signin-check')return {data:{ok:true,next:body.email==='registered@example.test'?'signin':'signup'},error:null};
    if(body.action==='send'&&denySend)return {data:null,error:{}};
    if(body.action==='send')return {data:{ok:true,challengeId:'00000000-0000-4000-8000-000000000001',expiresIn:300},error:null};
    if(body.action==='verify')return body.otp==='123456'?{data:{ok:true,proof:'a'.repeat(64)},error:null}:{data:null,error:{}};
    if(body.action==='complete'||body.action==='register'){accepted=true;pending=false;return{data:{ok:true},error:null};}
    throw new Error('Unexpected request');
  }},
  rpc:async(name:string)=>{assert.ok(['nexora_registration_pending','nexora_owner_registration_pending'].includes(name));return{data:pending,error:null};},
  auth:{signInWithOAuth:async(values:any)=>{googleStarts++;assert.equal(values.options.queryParams.login_hint,'registered@example.test');return{data:{url:'https://accounts.example.test/fixture'},error:null};},signOut:async()=>({error:null}),signInWithPassword:async(values:any)=>({data:{session:{user:{id:'phone-user'}},user:{id:'phone-user'}},error:null,values})}
};
const {RegistrationOtpField}=await import('../src/components/RegistrationOtpField');
const {ProfileCompletionGate}=await import('../src/components/ProfileCompletionGate');
const {CustomerRegistrationGuard}=await import('../src/components/CustomerRegistrationGuard');
const {registrationMetadata,matchingRegistrationProof,registrationBinding,completeGoogleWithVerifiedEmail,completeGoogleWithVerifiedPhone,completeOwnerRegistration}=await import('../src/lib/customerRegistrationOtp');
const intent={kind:'email' as const,email:'new@example.test',phone:'+919876543210'};
let captured:any=null;
function Fixture({phone}:{phone:string}){
  const [proof,setProof]=useState<any>(null);
  return <RegistrationOtpField intent={{...intent,phone}} proof={proof} onProof={p=>{captured=p;setProof(p);}}/>;
}
let tree:any;
await act(async()=>{tree=create(<Fixture phone={intent.phone}/>);});
const button=(label:string)=>tree.root.findAllByType('button').find((b:any)=>b.children.join('')===label);
const check=()=>tree.root.findAllByType('input').find((i:any)=>i.props.type==='checkbox');
const otp=()=>tree.root.findAllByType('input').find((i:any)=>i.props.autoComplete==='one-time-code');
assert.equal(button('Send WhatsApp OTP').props.disabled,true);
await act(async()=>{check().props.onChange({target:{checked:true}});tree.root.findByProps({'data-testid':'human-fixture'}).props.onClick();});
assert.equal(button('Send WhatsApp OTP').props.disabled,false);
denySend=true;
await act(async()=>{await button('Send WhatsApp OTP').props.onClick();});
assert.equal(otp(),undefined,'No OTP challenge appeared for a refused send');
const sendError=tree.root.findByProps({role:'alert'}).children.join('');
assert.match(sendError,/Could not send WhatsApp OTP/);
assert.match(sendError,/not already linked to an account/);
assert.doesNotMatch(sendError,/check the code/i);
denySend=false;
await act(async()=>{tree.root.findByProps({'data-testid':'human-fixture'}).props.onClick();});
await act(async()=>{await button('Send WhatsApp OTP').props.onClick();});
assert.equal(requests[0].action,'send');assert.equal(requests[0].consent,true);
const resendButton=tree.root.findAllByType('button').find((b:any)=>b.children.join('').startsWith('Resend OTP in '));
assert.ok(resendButton,'The customer sees a resend countdown');
assert.equal(resendButton.props.disabled,true);
assert.equal(button('Request new WhatsApp OTP'),undefined,'No early resend control');
await act(async()=>{otp().props.onChange({target:{value:'000000'}});});
await act(async()=>{await button('Verify OTP').props.onClick();});
assert.equal(captured,null);
await act(async()=>{otp().props.onChange({target:{value:'123456'}});});
await act(async()=>{await button('Verify OTP').props.onClick();});
assert.ok(captured);
assert.equal(registrationMetadata(intent,captured).nexora_registration_proof,'a'.repeat(64));
assert.throws(()=>registrationMetadata({...intent,email:'wrong@example.test'},captured),/Verify your WhatsApp/);
assert.equal(matchingRegistrationProof(intent,{...captured,expiresAt:0}),null);
await act(async()=>{tree.update(<Fixture phone="+919876543211"/>);});
assert.equal(button('Send WhatsApp OTP').props.disabled,true);
assert.equal(captured,null,'Changing the number clears the parent proof');
await act(async()=>{tree.update(<Fixture phone={intent.phone}/>);});
assert.equal(captured,null,'Returning to a previous number never resurrects a proof');
assert.ok(!tree.root.findAllByProps({role:'status'}).some((n:any)=>n.children.join('').includes('WhatsApp number verified')));
await act(async()=>{tree.unmount();});
console.log('PASS signup OTP field consent, wrong code, verified binding, expiry, changed phone/email');

// A verified proof can expire without anybody typing into the parent form.
// Make the proof short-lived rather than waiting for the real 300-second TTL.
let expiredProof:any={challengeId:'00000000-0000-4000-8000-000000000001',proof:'a'.repeat(64),binding:registrationBinding(intent),expiresAt:Date.now()+1000};
function ExpiryFixture(){
  const [proof,setProof]=useState(expiredProof);
  return <><button data-testid="parent-continue" disabled={!matchingRegistrationProof(intent,proof)}>Continue</button>
    <RegistrationOtpField intent={intent} proof={proof} onProof={p=>{expiredProof=p;setProof(p);}}/></>;
}
await act(async()=>{tree=create(<ExpiryFixture/>);});
assert.equal(tree.root.findByProps({'data-testid':'parent-continue'}).props.disabled,false);
await act(async()=>{await new Promise(resolve=>setTimeout(resolve,1050));});
assert.equal(expiredProof,null);
assert.equal(tree.root.findByProps({'data-testid':'parent-continue'}).props.disabled,true);
await act(async()=>{tree.unmount();});
console.log('PASS expiring proof clears parent state and disables Continue without typing');
// Advance the UI clock without sleeping five minutes. The resend control
// stays disabled until the deadline; the DB independently guards it.
const realNow=Date.now, realInterval=window.setInterval, realClear=window.clearInterval;
let clock=realNow(), tick:(()=>void)|undefined;
try{
  Date.now=()=>clock;
  (window as any).setInterval=(callback:()=>void)=>{tick=callback;return 1;};
  (window as any).clearInterval=()=>{};
  await act(async()=>{tree=create(<Fixture phone={intent.phone}/>);});
  await act(async()=>{check().props.onChange({target:{checked:true}});tree.root.findByProps({'data-testid':'human-fixture'}).props.onClick();});
  const send=button('Send WhatsApp OTP').props.onClick;
  await act(async()=>{await send();});
  const count=requests.length;
  clock+=299000;
  await act(async()=>{tick?.();});
  assert.equal(button('Resend OTP in 0:01').props.disabled,true);
  assert.equal(button('Request new WhatsApp OTP'),undefined);
  assert.equal(requests.length,count);
  clock+=1000;
  await act(async()=>{tick?.();});
  assert.ok(button('Request new WhatsApp OTP'));
  assert.equal(requests.length,count,'Timer expiry never sends automatically');
  await act(async()=>{tree.unmount();});
}finally{
  Date.now=realNow;window.setInterval=realInterval;window.clearInterval=realClear;
}
console.log('PASS UI shows fixed 5-minute resend countdown; no automatic or early resend');
const stored=new Map<string,string>();
(globalThis as any).sessionStorage={getItem:(k:string)=>stored.get(k)??null,setItem:(k:string,v:string)=>stored.set(k,v),removeItem:(k:string)=>stored.delete(k)};
const {saveGoogleOAuthIntent,readGoogleOAuthIntent,clearGoogleOAuthIntent}=await import('../src/lib/googleOAuth');
const savedProof={challengeId:'00000000-0000-4000-8000-000000000001',proof:'a'.repeat(64),binding:registrationBinding(intent),expiresAt:Date.now()+60000};
saveGoogleOAuthIntent({role:'customer',mode:'signup',fullName:'Test Customer',salonName:'',dateOfBirth:'1995-01-01',whatsappNumber:intent.phone,referralCode:'',welcomeWhatsApp:false,registrationProof:savedProof});
assert.deepEqual(readGoogleOAuthIntent()?.registrationProof,savedProof);
const before=requests.length;
await assert.rejects(completeGoogleWithVerifiedEmail({...intent,email:'wrong@example.test'},savedProof,'Test Customer','1995-01-01'),/same|Select/);
assert.equal(requests.length,before);
await completeGoogleWithVerifiedEmail(intent,readGoogleOAuthIntent()?.registrationProof,'Test Customer','1995-01-01');
assert.equal(requests.length,before+1);assert.equal(requests.at(-1)?.action,'complete');assert.equal(requests.at(-1)?.preverifiedEmail,true);
clearGoogleOAuthIntent();assert.equal(readGoogleOAuthIntent(),null);
console.log('PASS preverified Google proof survives redirect, rejects mismatched email and completes without another OTP');
const phoneIntent={kind:'phone' as const,phone:intent.phone};
const phoneProof={...savedProof,binding:registrationBinding(phoneIntent)};
const previous=requests.length;
await completeGoogleWithVerifiedPhone(phoneIntent,phoneProof,'Test Customer','1995-01-01');
assert.equal(requests.at(-1)?.preverifiedPhone,true);assert.equal(requests.length,previous+1);
console.log('PASS Google signup reuses phone proof without any email or SMS confirmation');
await completeOwnerRegistration(intent,savedProof,'Test Owner');
assert.equal(requests.at(-1)?.owner,true);
assert.equal(requests.at(-1)?.preverifiedEmail,true);
assert.equal(requests.at(-1)?.birthDate,undefined);
await assert.rejects(completeOwnerRegistration({...intent,email:'different@example.test'},savedProof,'Test Owner'));
console.log('PASS owner Google completion reuses matching email proof without DOB');


const values={fullName:'Test Customer',dateOfBirth:'1995-01-01',whatsappNumber:'9876543210'};
let submissions=0;
await act(async()=>{tree=create(<ProfileCompletionGate role="customer" registrationKind="google" initial={values} onSubmit={()=>{submissions++;}}/>);});
const submit=()=>tree.root.findByType('form').props.onSubmit({preventDefault(){}});
await act(async()=>{await submit();});assert.equal(submissions,0);
await act(async()=>{check().props.onChange({target:{checked:true}});tree.root.findByProps({'data-testid':'human-fixture'}).props.onClick();});
await act(async()=>{await button('Send WhatsApp OTP').props.onClick();});
await act(async()=>{otp().props.onChange({target:{value:'123456'}});});
await act(async()=>{await button('Verify OTP').props.onClick();});
await act(async()=>{await submit();});assert.equal(submissions,1);
await act(async()=>{tree.unmount();});
console.log('PASS Google profile form cannot submit before WhatsApp verification');
const session={user:{id:'fixture-user',user_metadata:{full_name:'Existing Customer'}}} as any;
await act(async()=>{tree=create(<CustomerRegistrationGuard session={session}><div data-testid="existing-route">Existing customer</div></CustomerRegistrationGuard>);});
assert.ok(tree.root.findByProps({'data-testid':'existing-route'}));assert.equal(tree.root.findAllByProps({'aria-label':'WhatsApp registration verification'}).length,0);
await act(async()=>{tree.unmount();});
pending=true;
await act(async()=>{tree=create(<CustomerRegistrationGuard session={session}><div data-testid="existing-route">Customer</div></CustomerRegistrationGuard>);});
assert.equal(tree.root.findAllByProps({'data-testid':'existing-route'}).length,0);
assert.ok(tree.root.findByProps({'aria-label':'WhatsApp registration verification'}));
await act(async()=>{tree.unmount();});
console.log('PASS existing sessions pass through, pending server status blocks customer route');

// Direct owner workspace entry must gate before attempting its database bootstrap.
const appSource=readFileSync('src/App.tsx','utf8');
const workspaceEffect=appSource.slice(appSource.indexOf('// A new owner can arrive directly'),appSource.indexOf('const bootstrap=await bootstrapSalonAccount'));
assert.match(workspaceEffect,/registrationUiEnabled&&await registrationPending\(true\)/);
assert.match(workspaceEffect,/setGoogleProfileGate\(\{intent,values,registration:true\}\)/);
assert.match(workspaceEffect,/setGoogleOAuthStatus\('incomplete'\);\s*return;/);
pending=true;
const ownerValues={fullName:'Test Owner',salonName:'Test Salon',whatsappNumber:'9876543210'};
let ownerSubmissions=0;
await act(async()=>{tree=create(<ProfileCompletionGate role="owner" registrationKind="account" initial={ownerValues} onSubmit={async(v,proof)=>{await completeOwnerRegistration({kind:'account',phone:'+919876543210'},proof,v.fullName);ownerSubmissions++;}}/>);});
await act(async()=>{await submit();});assert.equal(ownerSubmissions,0);
await act(async()=>{check().props.onChange({target:{checked:true}});tree.root.findByProps({'data-testid':'human-fixture'}).props.onClick();});
await act(async()=>{await button('Send WhatsApp OTP').props.onClick();});
await act(async()=>{otp().props.onChange({target:{value:'123456'}});});
await act(async()=>{await button('Verify OTP').props.onClick();});
await act(async()=>{await submit();});assert.equal(ownerSubmissions,1);assert.equal(requests.at(-1)?.owner,true);assert.equal(requests.at(-1)?.birthDate,undefined);
await act(async()=>{tree.unmount();});
console.log('PASS direct owner workspace requires account-bound WhatsApp proof before bootstrap');


// Actual AuthPage sign-in routing: prove new Gmail never opens OAuth; existing
// Gmail starts OAuth only after the human-verified server lookup.
const {AuthPage}=await import('../src/components/AuthPage');
(globalThis as any).localStorage={getItem:(k:string)=>stored.get(k)??null,setItem:(k:string,v:string)=>stored.set(k,v),removeItem:(k:string)=>stored.delete(k)};
(globalThis as any).location=new URL('https://fixture.example.test/login?auth=signin');
(globalThis as any).window.setTimeout=setTimeout;
(globalThis as any).window.clearTimeout=clearTimeout;
for(const customerMode of [true,false]){
  googleStarts=0;
  await act(async()=>{tree=create(<AuthPage customerMode={customerMode} initialMode="signin"/>);});
  assert.equal(tree.root.findByProps({'data-testid':'google-signin-checked'}).props.disabled,true);
  await act(async()=>{tree.root.findByProps({'data-testid':'auth-email'}).props.onChange({target:{value:'fresh@example.test'}});});
  await act(async()=>{tree.root.findByProps({'data-testid':'human-fixture'}).props.onClick();});
  await act(async()=>{await tree.root.findByProps({'data-testid':'google-signin-checked'}).props.onClick();});
  assert.equal(googleStarts,0);
  assert.ok(tree.root.findByProps({'aria-label':'WhatsApp registration verification'}));
  assert.equal(tree.root.findAllByType('button').find((b:any)=>b.children.some((child:any)=>typeof child==='string'&&child.trim()==='Continue with Google')).props.disabled,true);
  await act(async()=>{tree.unmount();});
  await act(async()=>{tree=create(<AuthPage customerMode={customerMode} initialMode="signin"/>);});
  await act(async()=>{tree.root.findByProps({'data-testid':'auth-email'}).props.onChange({target:{value:'registered@example.test'}});});
  await act(async()=>{tree.root.findByProps({'data-testid':'human-fixture'}).props.onClick();});
  await act(async()=>{await tree.root.findByProps({'data-testid':'google-signin-checked'}).props.onClick();});
  assert.equal(googleStarts,1);
  assert.equal(readGoogleOAuthIntent()?.expectedGoogleEmail,'registered@example.test');
  assert.equal(readGoogleOAuthIntent()?.mode,'signin');
  await act(async()=>{tree.unmount();});
}
console.log('PASS customer and owner Google sign-in checks email before OAuth; fresh identity goes to OTP signup');
