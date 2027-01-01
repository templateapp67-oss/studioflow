import React,{useEffect,useId,useRef,useState} from 'react';
import {TurnstileWidget,registrationTurnstileConfigured} from './TurnstileWidget';
import {matchingRegistrationProof,registrationBinding,sendRegistrationOtp,validRegistrationIntent,verifyRegistrationOtp,type RegistrationIntent,type RegistrationProof} from '../lib/customerRegistrationOtp';

export function RegistrationOtpField({intent,proof,onProof}:{intent:RegistrationIntent;proof:RegistrationProof|null;onProof:(proof:RegistrationProof|null)=>void}){
  // A contact/subject change remounts the inner field and discards its code.
  // The outer signup independently checks the proof binding before submission.
  return <OtpField key={registrationBinding(intent)} intent={intent} proof={proof} onProof={onProof}/>;
}
function OtpField({intent,proof,onProof}:{intent:RegistrationIntent;proof:RegistrationProof|null;onProof:(proof:RegistrationProof|null)=>void}){
  const id=useId();
  const [consent,setConsent]=useState(false);
  const [token,setToken]=useState('');
  const [challenge,setChallenge]=useState<{id:string;expiresAt:number;resendAt:number}|null>(null);
  const [code,setCode]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [now,setNow]=useState(Date.now());
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  useEffect(()=>{if(!challenge)return;const timer=window.setInterval(()=>setNow(Date.now()),1000);return()=>window.clearInterval(timer);},[challenge]);
  const binding=registrationBinding(intent);
  // Clear the parent proof too, not just this field's visual state. Otherwise
  // Continue with Google stays enabled after expiry until another parent render,
  // and changing away from a number then back can resurrect its old proof.
  useEffect(()=>{
    if(!proof)return;
    if(proof.binding!==binding||proof.expiresAt<=Date.now()){onProof(null);return;}
    const timer=setTimeout(()=>onProof(null),Math.max(0,proof.expiresAt-Date.now()));
    return()=>clearTimeout(timer);
  },[binding,proof,onProof]);
  const verified=Boolean(matchingRegistrationProof(intent,proof));
  const remaining=challenge?Math.max(0,Math.ceil((challenge.expiresAt-now)/1000)):0;
  const resendRemaining=challenge?Math.max(0,Math.ceil((challenge.resendAt-now)/1000)):0;
  const displayTime=(seconds:number)=>Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
  async function send(){
    if(busy||(challenge&&Date.now()<challenge.resendAt))return;setBusy(true);setError('');onProof(null);
    const requestedAt=Date.now();
    try{
      const result=await sendRegistrationOtp(intent,consent,token);
      if(mounted.current){const time=Date.now();setChallenge({id:result.challengeId,expiresAt:requestedAt+result.expiresIn*1000,resendAt:time+result.expiresIn*1000});setNow(time);setCode('');}
    }catch(e){if(mounted.current)setError(e instanceof Error?e.message:'Could not send code.');}
    finally{if(mounted.current){setToken('');setBusy(false);window.dispatchEvent(new Event('nexora-turnstile-reset'));}}
  }
  async function verify(){
    if(busy||!challenge||!remaining)return;setBusy(true);setError('');
    try{const result=await verifyRegistrationOtp(intent,challenge.id,code,challenge.expiresAt);if(mounted.current){onProof(result);setCode('');}}
    catch(e){if(mounted.current)setError(e instanceof Error?e.message:'Could not verify code.');}
    finally{if(mounted.current)setBusy(false);}
  }
  if(verified)return <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">WhatsApp number verified ✓</p>;
  return <section className="space-y-2 rounded-xl border border-slate-200 p-3" aria-label="WhatsApp registration verification">
    <p className="text-sm font-semibold">Verify WhatsApp number</p>
    {!registrationTurnstileConfigured&&<p role="alert" className="text-sm text-amber-800">Verification is temporarily unavailable. Please try again later.</p>}
    {!resendRemaining&&<>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} disabled={busy}/><span>I agree to receive a one-time WhatsApp code to verify this new account.</span></label>
      <TurnstileWidget action="nexora-registration" onToken={setToken}/>
      <p role="status" className="text-xs text-slate-600">{!validRegistrationIntent(intent)?(intent.kind==='email'?'Enter a valid WhatsApp number (10 digits) and email above.':'Enter a valid 10-digit WhatsApp number above.'):!consent?'Tick the consent checkbox.':!token?'Complete or refresh human verification.':!registrationTurnstileConfigured?'Verification is temporarily unavailable.':'Ready. Tap Send WhatsApp OTP.'}</p>
      <button type="button" className="secondary-action w-full justify-center disabled:opacity-60" disabled={busy||!validRegistrationIntent(intent)||!token||!consent||!registrationTurnstileConfigured} onClick={()=>void send()}>{busy?'Sending…':challenge?'Request new WhatsApp OTP':'Send WhatsApp OTP'}</button>
    </>}
    {remaining>0&&<>
      <label htmlFor={id} className="block text-sm">Six-digit WhatsApp OTP<input id={id} className="workspace-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,'').slice(0,6))} disabled={busy}/></label>
      <p className="text-xs text-slate-600">Expires in {displayTime(remaining)}</p>
      <button type="button" className="secondary-action w-full justify-center disabled:opacity-60" disabled={busy||code.length!==6} onClick={()=>void verify()}>{busy?'Verifying…':'Verify OTP'}</button>
    </>}
    {resendRemaining>0&&<button type="button" className="secondary-action w-full justify-center opacity-60" disabled>Resend OTP in {displayTime(resendRemaining)}</button>}
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
  </section>;
}
