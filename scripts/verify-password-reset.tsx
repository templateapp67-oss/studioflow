import React from 'react';
import { act, create } from 'react-test-renderer';
import assert from 'node:assert/strict';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const storage = new Map();
(globalThis as any).localStorage = { getItem: (k:string) => storage.get(k) ?? null, setItem: (k:string,v:string) => storage.set(k,v), removeItem: (k:string) => storage.delete(k) };
(globalThis as any).sessionStorage = localStorage;
let fakeNow = 1_000_000;
Date.now = () => fakeNow;
let nextTimerId = 0;
const intervalCallbacks = new Map<number, () => void>();
(globalThis as any).window = {
  setTimeout,
  clearTimeout,
  setInterval: (callback: () => void) => { const id = ++nextTimerId; intervalCallbacks.set(id, callback); return id; },
  clearInterval: (id: number) => { intervalCallbacks.delete(id); },
};
let navigated = '';
(globalThis as any).location = { origin: 'https://salon.example', href: 'https://salon.example/login', pathname: '/login', search: '', hash: '', assign: (url:string) => { navigated = url; } };
(globalThis as any).history = { replaceState: () => {} };
const { AuthPage } = await import('../src/components/AuthPage');
const { supabase } = await import('../src/lib/supabase');
let resetRequest:any, resetCalls=0, updates=0, signouts=0;
let resetFailure:any = {code:'over_email_send_rate_limit',status:429};
supabase.auth.resetPasswordForEmail = async (email,options) => { resetRequest={email,options}; resetCalls++; return {data:{},error:resetFailure}; };
supabase.auth.updateUser = (async () => { updates++; return {data:{user:{}},error:null}; }) as any;
supabase.auth.signOut = async () => { signouts++; return {error:null}; };
let view:any;
await act(async()=> { view=create(<AuthPage customerMode returnSlug="my-salon"/>); });
const textOf=(node:any):string=>typeof node==='string'?node:Array.isArray(node)?node.map(textOf).join(''):node&&Array.isArray(node.children)?node.children.map(textOf).join(''):node?.props&&Object.prototype.hasOwnProperty.call(node.props,'children')?textOf(node.props.children):'';
const button=(text:string)=>view.root.findAllByType('button').find((b:any)=>textOf(b).trim()===text);
const submitButton=()=>view.root.findByProps({'data-testid':'auth-submit'});
await act(async()=>button('Forgot password?').props.onClick());
assert.equal(view.root.findAllByType('input').length,1,'Forgot password asks only for email');
await act(async()=>view.root.findByType('input').props.onChange({target:{value:' client@example.com '}}));
await act(async()=>view.root.findByType('form').props.onSubmit({preventDefault(){}}));
assert.deepEqual(resetRequest,{email:'client@example.com',options:{redirectTo:'https://salon.example/?customer=1&return=my-salon&recovery=1'}});
assert.equal(submitButton().props.disabled,true,'an initial rate limit disables repeat sends during cooldown');
assert.match(textOf(submitButton()),/Try again in 60s/);
assert.match(view.root.findByProps({'data-testid':'auth-message'}).children.join(''),/requested recently/);
fakeNow+=61_000;
await act(async()=>{ for (const tick of [...intervalCallbacks.values()]) tick(); });
assert.equal(submitButton().props.disabled,false,'an initial rate-limit cooldown eventually unlocks the request');
assert.equal(textOf(submitButton()),'Send reset link');
resetFailure=null;
await act(async()=>view.root.findByType('form').props.onSubmit({preventDefault(){}}));
assert.deepEqual(resetRequest,{email:'client@example.com',options:{redirectTo:'https://salon.example/?customer=1&return=my-salon&recovery=1'}});
assert.equal(submitButton().props.disabled,true);
assert.equal(textOf(submitButton()),'Reset link requested');
assert.match(view.root.findByProps({role:'status'}).children.join(''),/If an account exists/);
const resendButton = view.root.findByProps({'data-testid':'auth-reset-resend'});
assert.equal(resetCalls,2,'the second request sends the initial reset email after cooldown');
assert.equal(resendButton.props.disabled,true,'resend stays disabled during the cooldown');
assert.match(textOf(resendButton),/Resend link in 60s/);
fakeNow += 61_000;
await act(async()=>{ for (const tick of [...intervalCallbacks.values()]) tick(); });
assert.equal(resendButton.props.disabled,false,'resend becomes available after the 60-second cooldown');
await act(async()=>resendButton.props.onClick());
assert.equal(resetCalls,3,'resend requests another password reset email');
assert.deepEqual(resetRequest,{email:'client@example.com',options:{redirectTo:'https://salon.example/?customer=1&return=my-salon&recovery=1'}});
assert.match(textOf(view.root.findByProps({role:'status'})),/new reset link has been requested/);
assert.match(textOf(view.root.findByProps({role:'status'})),/newest email link/);
assert.equal(resendButton.props.disabled,true,'a successful resend starts another cooldown');
await act(async()=>button('Back to sign in').props.onClick());
assert.ok(button('Forgot password?'));
await act(async()=>view.unmount());
await act(async()=> { view=create(<AuthPage recovery customerMode returnSlug="my-salon"/>); });
const inputs=view.root.findAllByType('input');
await act(async()=>{inputs[0].props.onChange({target:{value:'Ab!7Qx9'}});inputs[1].props.onChange({target:{value:'Ab!7Qx9'}});});
await act(async()=>view.root.findByType('form').props.onSubmit({preventDefault(){}}));
assert.equal(updates,0,'Seven-character passwords must not reach Supabase');
assert.match(view.root.findByProps({'data-testid':'auth-message'}).children.join(''),/at least 8 characters/);
await act(async()=>{inputs[0].props.onChange({target:{value:'Ab!7Qx9Z'}});inputs[1].props.onChange({target:{value:'Mismatch123!'}});});
await act(async()=>view.root.findByType('form').props.onSubmit({preventDefault(){}}));
assert.equal(updates,0,'Mismatched passwords must not reach Supabase');
await act(async()=>inputs[1].props.onChange({target:{value:'Ab!7Qx9Z'}}));
await act(async()=>view.root.findByType('form').props.onSubmit({preventDefault(){}}));
assert.equal(updates,1);assert.equal(signouts,1);assert.equal(navigated,'/?customer=1&return=my-salon&passwordUpdated=1');
await act(async()=>view.unmount());

// A registration whose Auth email hook fails transiently must still expose a
// recovery path for the pending signup, rather than trapping the customer in
// the registration form with an unhelpful delivery error.
let signUpArgs:any, signUpCalls=0, signUpResendArgs:any;
(supabase as any).rpc = async (name: string) => {
  assert.equal(name, 'studioflow_owner_signup_name_availability');
  return { data: { full_name_taken: false, salon_name_taken: false }, error: null };
};
supabase.auth.signUp = async (args) => {
  signUpArgs=args;
  signUpCalls++;
  return {data:{user:null,session:null},error:{message:'Unexpected status code returned from hook: 503',status:503}} as any;
};
supabase.auth.resend = async (args) => {
  signUpResendArgs=args;
  return {data:{},error:null};
};
(globalThis as any).location.pathname='/sign-up';
(globalThis as any).location.href='https://salon.example/sign-up';
await act(async()=> { view=create(<AuthPage initialMode="signup"/>); });
await act(async()=>view.root.findByProps({'data-testid':'auth-full-name'}).props.onChange({target:{value:'Test Customer'}}));
await act(async()=>view.root.findByProps({'data-testid':'auth-salon-name'}).props.onChange({target:{value:'Test Salon'}}));
await act(async()=>view.root.findByProps({'data-testid':'auth-email'}).props.onChange({target:{value:'new-customer@example.com'}}));
await act(async()=>view.root.findByProps({'data-testid':'auth-password'}).props.onChange({target:{value:'CustomerPass123!'}}));
await act(async()=>view.root.findByType('form').props.onSubmit({preventDefault(){}}));
assert.equal(signUpCalls,1,'registration is attempted once');
assert.equal(signUpArgs.email,'new-customer@example.com');
assert.ok(view.root.findByProps({'data-testid':'auth-email-otp'}),'a transient signup email failure opens the verification recovery screen');
assert.match(view.root.findByProps({role:'status'}).children.join(''),/registration may be saved/);
assert.match(view.root.findByProps({role:'status'}).children.join(''),/Inbox, Spam and Promotions/);
const signupResendButton=view.root.findAllByType('button').find((b:any)=>b.children.join('').startsWith('Resend in '));
assert.ok(signupResendButton);
assert.equal(signupResendButton.props.disabled,true,'signup resend observes the 60-second cooldown after a failed send');
fakeNow+=61_000;
await act(async()=>{ for (const tick of [...intervalCallbacks.values()]) tick(); });
const signupResendReady=view.root.findAllByType('button').find((b:any)=>b.children.join('')==='Resend verification code');
assert.ok(signupResendReady);
await act(async()=>signupResendReady.props.onClick());
assert.deepEqual(signUpResendArgs,{
  type:'signup',
  email:'new-customer@example.com',
  options:{emailRedirectTo:'https://salon.example/'},
});
assert.match(view.root.findByProps({role:'status'}).children.join(''),/new verification code has been requested/);
assert.match(view.root.findByProps({role:'status'}).children.join(''),/newest code/);
await act(async()=>view.unmount());
console.log('PASS: password reset + resend, signup hook-failure recovery, signup OTP resend/cooldown, customer redirect and password update handoff. Supabase/Auth/Resend calls mocked; provider delivery is covered by the separate signed-hook test.');
