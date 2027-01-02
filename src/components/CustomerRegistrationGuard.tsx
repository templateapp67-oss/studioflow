import React,{useEffect,useState} from 'react';
import type {Session} from '@supabase/supabase-js';
import {supabase} from '../lib/supabase';
import {customerWhatsApp} from '../lib/customerWhatsApp';
import {completeRegistration,registrationPending,registrationUiEnabled} from '../lib/customerRegistrationOtp';
import {readGoogleOAuthIntent,clearGoogleOAuthIntent} from '../lib/googleOAuth';
import {ProfileCompletionGate} from './ProfileCompletionGate';

// On customer routes the server, not an OAuth callback flag or user metadata,
// decides whether the newly authenticated shared identity is pending. Existing
// customer sign-ins and all unrelated routes retain their old behaviour.
export function CustomerRegistrationGuard({session,children}:{session:Session|null;children:React.ReactNode}){
  if(!registrationUiEnabled||!session)return <>{children}</>;
  return <PendingCheck key={session.user.id} session={session}>{children}</PendingCheck>;
}
function PendingCheck({session,children}:{session:Session;children:React.ReactNode}){
  const [state,setState]=useState<'checking'|'pending'|'ready'|'error'>('checking');
  const [retry,setRetry]=useState(0);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;setState('checking');
    void registrationPending().then(required=>{if(active)setState(required?'pending':'ready');}).catch(()=>{if(active)setState('error');});
    return()=>{active=false;};
  },[session.user.id,retry]);
  if(state==='ready')return <>{children}</>;
  if(state==='checking')return <p role="status" className="p-6">Checking your account…</p>;
  if(state==='error')return <main className="workspace-card"><p role="alert">Could not check registration. Please try again.</p><button type="button" className="primary-action" onClick={()=>setRetry(n=>n+1)}>Retry</button><button type="button" className="secondary-action" onClick={()=>void supabase.auth.signOut({scope:'local'})}>Sign out</button></main>;
  const intent=readGoogleOAuthIntent();
  return <ProfileCompletionGate role="customer" registrationKind="account" initial={{fullName:intent?.fullName||String(session.user.user_metadata?.full_name||session.user.user_metadata?.name||''),dateOfBirth:intent?.dateOfBirth||'',whatsappNumber:intent?.whatsappNumber||''}} busy={busy} error={error} onSubmit={async(values,proof)=>{
    setBusy(true);setError('');
    try{
      await completeRegistration({kind:'account',phone:customerWhatsApp(values.whatsappNumber)||''},proof,values.fullName,values.dateOfBirth);
      // The new customer profile is already committed. Refresh and open it.
      // No Google/email/phone Auth or existing customer's profile is rewritten.
      clearGoogleOAuthIntent();setState('ready');
    }catch(e){setError(e instanceof Error?e.message:'Could not finish registration.');}
    finally{setBusy(false);}
  }} onSignOut={()=>supabase.auth.signOut({scope:'local'}).then(()=>{})}/>;
}
