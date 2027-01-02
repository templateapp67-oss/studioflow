import React, { useEffect, useRef, useState } from 'react';
import { Mic, X } from 'lucide-react';

const HOST = 'https://www.nexorasalon.online';
const FRAME = HOST + '/_nexora/booking-voice-frame';

// Voice remains informational. Nothing from the customer app, including auth,
// selected salons, service details, checkout or personal data, enters the frame.
export function bookingVoiceGuideEligible(location: Pick<Location,'origin'|'pathname'|'search'|'hash'>) {
  if (location.origin !== 'https://nexorasalon.online' || location.pathname !== '/customer-app' || location.hash) return false;
  const query = new URLSearchParams(location.search);
  const keys = [...query.keys()];
  return new Set(keys).size === keys.length && keys.every(key => key === 'tab' || key === 'voice_booking')
    && (!query.has('tab') || query.get('tab') === 'explore')
    && (!query.has('voice_booking') || query.get('voice_booking') === '1');
}

const OPEN_INTENT_KEY = 'nexora-booking-guide-open-intent';

export function BookingVoiceGuide({tab='home',hindi=false}:{tab?:'home'|'explore';hindi?:boolean}) {
  const [open,setOpen] = useState(false);
  const [expanded,setExpanded] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const target = tab === 'explore' ? '/customer-app?tab=explore' : '/customer-app';
  // A public UI reached via client navigation may still have the previous
  // document's restrictive policy. Never embed on an ineligible document.
  const policy = (document as Document & {featurePolicy?: {allowsFeature(name:string):boolean}}).featurePolicy;
  const canFrame = bookingVoiceGuideEligible(window.location) && policy?.allowsFeature('microphone') !== false;
  useEffect(() => {
    if (!canFrame) return;
    try {
      const intent = sessionStorage.getItem(OPEN_INTENT_KEY);
      if (!intent) return;
      sessionStorage.removeItem(OPEN_INTENT_KEY);
      const [path, expires] = intent.split('|');
      if (path === target && Number(expires) > Date.now()) setOpen(true);
    } catch { /* Browsers with disabled session storage can still click the guide. */ }
  },[canFrame,target]);
  function toggleGuide() {
    if (!canFrame) {
      // Keep the nav item visible on the public directory, including links
      // with unrelated query parameters, but load voice only on a clean route.
      try { sessionStorage.setItem(OPEN_INTENT_KEY, target+'|'+(Date.now()+30000)); } catch {}
      window.location.assign(target);
      return;
    }
    setExpanded(false);
    setOpen(value=>!value);
  }
  useEffect(() => {
    if (!open) return;
    const message = (event: MessageEvent) => {
      if (event.origin !== HOST || event.source !== frame.current?.contentWindow) return;
      if (event.data === 'nexora-voice-expanded') setExpanded(true);
      else if (event.data === 'nexora-voice-collapsed') setExpanded(false);
    };
    window.addEventListener('message',message);
    return () => window.removeEventListener('message',message);
  },[open]);
  return <>
    <button data-tab="voice-guide" type="button" ref={launcher}
      aria-label={open?'Close AI Booking Guide':'AI Booking Guide'} aria-expanded={open&&canFrame}
      onClick={toggleGuide} style={{color:'var(--cr-primary)',fontWeight:700,minHeight:44}}>
      <span>{open&&canFrame?<X size={21} aria-hidden="true"/>:<Mic size={21} aria-hidden="true"/>}</span>
      {hindi?'AI गाइड':'AI Guide'}
    </button>
    {open&&canFrame&&<div role="region" aria-label="AI booking guide panel" style={{position:'absolute',bottom:'calc(100% + 8px)',right:'max(8px, env(safe-area-inset-right, 0px))',zIndex:1,width:'min(360px, calc(100vw - 32px))',maxHeight:'calc(100dvh - 150px - env(safe-area-inset-bottom, 0px))',overflowY:'auto',padding:12,borderRadius:16,background:'var(--cr-surface, #fff)',color:'var(--cr-ink, #242132)',border:'1px solid var(--cr-border, #d8d0e7)',boxShadow:'0 8px 32px #0005'}}>
      <p style={{fontSize:13,margin:'0 0 6px'}}>Ask how to find a salon or book an appointment. Do not share payment or personal details.</p>
      <iframe ref={frame} title="NEXORA booking voice assistant" src={FRAME}
        sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer"
        allow="microphone https://www.nexorasalon.online https://app.dograh.com; autoplay https://www.nexorasalon.online https://app.dograh.com"
        style={{display:'block',width:'100%',height:expanded?'min(520px, 65dvh, max(84px, calc(100dvh - 218px - env(safe-area-inset-bottom, 0px))))':'84px',border:0,background:'transparent'}}/>
    </div>}
  </>;
}
