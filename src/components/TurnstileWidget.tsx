import { useEffect, useRef, useState } from 'react';

/**
 * Cloudflare Turnstile widget. Renders only when VITE_TURNSTILE_SITE_KEY is
 * configured (production); without it the widget is omitted and the Edge
 * Function's fail-closed verification remains the backstop (a missing secret
 * or token there rejects the lead — see submit-landing-lead/index.ts).
 * The token is single-use: callers must read it at submit time via onToken.
 */
declare global {
  interface Window { turnstile?: { render: (el: HTMLElement, opts: Record<string, unknown>) => string; reset: (id?: string) => void; remove?: (id: string) => void; getResponse?: (id: string) => string | undefined; isExpired?: (id: string) => boolean } }
}

const SITE_KEY = (import.meta.env?.VITE_TURNSTILE_SITE_KEY as string | undefined) || '';
export const turnstileConfigured = SITE_KEY.length > 0;
// A separate registration widget must not change existing lead/booking CAPTCHA.
const REGISTRATION_SITE_KEY = (import.meta.env?.VITE_NEXORA_REGISTRATION_TURNSTILE_SITE_KEY as string | undefined) || SITE_KEY;
export const registrationTurnstileConfigured = REGISTRATION_SITE_KEY.length > 0;

export function TurnstileWidget({ onToken, action }: { onToken: (token: string) => void; action?: string }) {
  const siteKey = action === 'nexora-registration' ? REGISTRATION_SITE_KEY : SITE_KEY;
  const ref = useRef<HTMLDivElement>(null);
  const callback = useRef(onToken);
  callback.current = onToken;
  const [state,setState]=useState<'waiting'|'ready'|'expired'|'error'>('waiting');
  useEffect(()=>{
    const element=ref.current;
    if(!siteKey||!element)return;
    let live=true, widgetId:string|undefined, script:HTMLScriptElement|null=null, lastToken='', blockedToken='', canSync=true;
    let interval:number|undefined;
    const publish=(token:string,status:typeof state)=>{
      if(!live)return;
      if(token!==lastToken){lastToken=token;callback.current(token);}
      setState(status);
    };
    const sync=()=>{
      if(!live||!canSync||widgetId===undefined)return;
      try{
        const api=window.turnstile;
        if(api?.isExpired?.(widgetId)){if(lastToken)blockedToken=lastToken;canSync=false;publish('','expired');return;}
        const token=api?.getResponse?.(widgetId);
        if(token&&token!==blockedToken)publish(token,'ready');
      }catch{/* The callback is the primary path. */}
    };
    const render=()=>{
      if(!live||widgetId!==undefined||!window.turnstile)return;
      try{
        publish('','waiting');
        widgetId=window.turnstile.render(element,{
          sitekey:siteKey,...(action?{action}:{}),
          callback:(token:string)=>{if(!live||token===blockedToken)return;canSync=true;publish(token,'ready');},
          'expired-callback':()=>{if(lastToken)blockedToken=lastToken;canSync=false;publish('','expired');},
          'error-callback':()=>{if(lastToken)blockedToken=lastToken;canSync=false;publish('','error');},
          'timeout-callback':()=>{if(lastToken)blockedToken=lastToken;canSync=false;publish('','expired');},
        });
        interval=window.setInterval(sync,500);
      }catch{publish('','error');}
    };
    const reset=()=>{
      // Reset must not re-emit a consumed token while the provider is refreshing.
      if(lastToken)blockedToken=lastToken;canSync=false;publish('','waiting');
      if(widgetId===undefined){render();return;}
      try{window.turnstile?.reset(widgetId);canSync=true;}catch{publish('','error');}
    };
    window.addEventListener('nexora-turnstile-reset',reset);
    element.addEventListener('nexora-turnstile-refresh',reset);
    if(window.turnstile)render();
    else{
      script=document.querySelector<HTMLScriptElement>('script[data-turnstile]');
      if(!script){
        script=document.createElement('script');
        script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async=true;script.defer=true;script.dataset.turnstile='1';
        script.addEventListener('load',render);document.head.appendChild(script);
      }else script.addEventListener('load',render);
    }
    return()=>{
      live=false;
      if(interval!==undefined)window.clearInterval(interval);
      window.removeEventListener('nexora-turnstile-reset',reset);
      element.removeEventListener('nexora-turnstile-refresh',reset);
      script?.removeEventListener('load',render);
      if(widgetId!==undefined)try{window.turnstile?.remove?.(widgetId);}catch{/* removed by browser */}
    };
  },[action,siteKey]);
  if (!siteKey) return null;
  return <div>
    <div ref={ref} className="np-turnstile" aria-label="Human verification"/>
    {action==='nexora-registration'&&<div className="flex items-center justify-between gap-2 text-xs">
      <span role="status">{state==='ready'?'Human verification complete':state==='expired'?'Verification expired. Refresh to continue.':state==='error'?'Verification unavailable. Refresh to retry.':'Complete human verification to send OTP.'}</span>
      <button type="button" className="underline text-slate-700" onClick={()=>ref.current?.dispatchEvent(new Event('nexora-turnstile-refresh'))}>Refresh verification</button>
    </div>}
  </div>;
}
