import React,{useState} from 'react';
import {act,create} from 'react-test-renderer';
import assert from 'node:assert/strict';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
(globalThis as any).window={setInterval,clearInterval,dispatchEvent:()=>true};
const requests:any[]=[];
let accepted=false;
let pending=false;
(globalThis as any).__registrationSupabase={
  functions:{async invoke(name:string,{body}:any){assert.equal(name,'nexora-registration-otp');requests.push(body);
    if(body.action==='send')return {data:{ok:true,challengeId:'00000000-0000-4000-8000-000000000001',expiresIn:300},error:null};
    if(body.action==='verify')return body.otp==='123456'?{data:{ok:true,proof:'a'.repeat(64)},error:null}:{data:null,error:{}};
    if(body.action==='complete'){accepted=true;pending=false;return{data:{ok:true},error:null};}
    throw new Error('Unexpected request');
  }},
  rpc:async(name:string)=>{assert.equal(name,'nexora_registration_pending');return{data:pending,error:null};},
  auth:{signOut:async()=>({error:null})}
};
const {RegistrationOtpField}=await import('../src/components/RegistrationOtpField');
const {ProfileCompletionGate}=await import('../src/components/ProfileCompletionGate');
const {CustomerRegistrationGuard}=await import('../src/components/CustomerRegistrationGuard');
const {registrationMetadata,matchingRegistrationProof,registrationBinding}=await import('../src/lib/customerRegistrationOtp');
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
await act(async()=>{await button('Send WhatsApp OTP').props.onClick();});
assert.equal(requests[0].action,'send');assert.equal(requests[0].consent,true);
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
assert.throws(()=>registrationMetadata({...intent,phone:'+919876543211'},captured),/Verify your WhatsApp/);
await act(async()=>{tree.unmount();});
console.log('PASS signup OTP field consent, wrong code, verified binding, expiry, changed phone/email');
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
