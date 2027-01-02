import React, { useEffect, useRef, useState } from 'react';
import { Mic, X } from 'lucide-react';
import { activePublicBookingRoute,captureBookingView } from '../lib/bookingVoiceView';

const HOST = 'https://www.nexorasalon.online';
const FRAME = HOST + '/_nexora/booking-voice-frame';

// Voice is informational only. The isolated provider receives a short-lived
// read capability for fixed public UI labels, not account or booking data.
export function bookingVoiceGuideEligible(location: Pick<Location,'origin'|'pathname'|'search'|'hash'>) {
  if (location.origin !== 'https://nexorasalon.online' || location.pathname !== '/customer-app' || location.hash) return false;
  const query = new URLSearchParams(location.search);
  const keys = [...query.keys()];
  return new Set(keys).size === keys.length && keys.every(key => key === 'tab' || key === 'voice_booking')
    && (!query.has('tab') || query.get('tab') === 'explore')
    && (!query.has('voice_booking') || query.get('voice_booking') === '1');
}

const OPEN_INTENT_KEY = 'nexora-booking-guide-open-intent';
const randomCapability=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
const sendClose=(session:string,writer:string)=>void fetch('/api/booking-voice/close',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({session,writer}),credentials:'omit',cache:'no-store',keepalive:true}).catch(()=>{});

export function BookingVoiceGuide({tab='home',hindi=false}:{tab?:'home'|'explore';hindi?:boolean}) {
  const [open,setOpen] = useState(false);
  const [expanded,setExpanded] = useState(false);
  const [viewStatus,setViewStatus] = useState<'connecting'|'ready'|'failed'>('connecting');
  const bridge = useRef<{session:string;ready:boolean}|null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const target = tab === 'explore' ? '/customer-app?tab=explore' : '/customer-app';
  // A public UI reached via client navigation may still have the previous
  // document's restrictive policy. Never embed on an ineligible document.
  const policy = (document as Document & {featurePolicy?: {allowsFeature(name:string):boolean}}).featurePolicy;
  const canFrame = (bookingVoiceGuideEligible(window.location)||(open&&activePublicBookingRoute(window.location,tab))) && policy?.allowsFeature('microphone') !== false;
  const sendSession=()=>{const current=bridge.current;if(current?.ready)frame.current?.contentWindow?.postMessage({type:'nexora-booking-session',session:current.session,tab},HOST);};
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
    setViewStatus('connecting');
    setOpen(value=>!value);
  }
  useEffect(() => {
    if (!open||!canFrame) return;
    const message = (event: MessageEvent) => {
      if (event.origin !== HOST || event.source !== frame.current?.contentWindow) return;
      if (event.data === 'nexora-voice-expanded') setExpanded(true);
      else if (event.data === 'nexora-voice-collapsed') setExpanded(false);
      else if(event.data==='nexora-booking-ready')sendSession();
    };
    window.addEventListener('message',message);
    return () => window.removeEventListener('message',message);
  },[open,canFrame,tab]);
  useEffect(()=>{
    if(!open||!canFrame)return;
    const session=randomCapability(),writer=randomCapability();
    const state={session,ready:false};bridge.current=state;
    setViewStatus('connecting');
    let stopped=false,busy=false,revision=0,last='',lastWritten=0;
    const close=()=>{if(stopped)return;stopped=true;bridge.current=null;sendClose(session,writer);};
    const tick=async()=>{
      if(stopped||busy)return;
      const view=captureBookingView(document,tab);
      if(!view){if(state.ready){close();setOpen(false);setExpanded(false);}else setViewStatus('failed');return;}
      const encoded=JSON.stringify(view),now=Date.now();
      if(encoded===last&&now-lastWritten<6000)return;
      busy=true;
      try{
        const response=await fetch('/api/booking-voice/view',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',cache:'no-store',body:JSON.stringify({session,writer,revision:++revision,view}),signal:AbortSignal.timeout(4000)});
        if(!response.ok||!(await response.json()).ok)throw Error('Booking safe view unavailable');
        if(stopped)return;
        last=encoded;lastWritten=Date.now();state.ready=true;setViewStatus('ready');sendSession();
      }catch{if(!stopped){if(state.ready){close();setOpen(false);setExpanded(false);}else setViewStatus('failed');}}
      finally{busy=false;}
    };
    void tick();const timer=window.setInterval(()=>void tick(),2000);
    const onHidden=()=>{if(document.visibilityState!=='visible'){close();setOpen(false);setExpanded(false);}};
    window.addEventListener('pagehide',close);document.addEventListener('visibilitychange',onHidden);
    return()=>{clearInterval(timer);window.removeEventListener('pagehide',close);document.removeEventListener('visibilitychange',onHidden);close();};
  },[open,canFrame,tab]);
  return <>
    <button data-tab="voice-guide" type="button" ref={launcher}
      aria-label={open?'Close AI Booking Guide':'AI Booking Guide'} aria-expanded={open&&canFrame}
      onClick={toggleGuide} style={{color:'var(--cr-primary)',fontWeight:700,minHeight:44}}>
      <span>{open&&canFrame?<X size={21} aria-hidden="true"/>:<Mic size={21} aria-hidden="true"/>}</span>
      {hindi?'AI गाइड':'AI Guide'}
    </button>
    {open&&canFrame&&<div role="region" aria-label="AI booking guide panel" style={{position:'absolute',bottom:'calc(100% + 8px)',right:'max(8px, env(safe-area-inset-right, 0px))',zIndex:1,width:'min(360px, calc(100vw - 32px))',maxHeight:'calc(100dvh - 150px - env(safe-area-inset-bottom, 0px))',overflowY:'auto',padding:12,borderRadius:16,background:'var(--cr-surface, #fff)',color:'var(--cr-ink, #242132)',border:'1px solid var(--cr-border, #d8d0e7)',boxShadow:'0 8px 32px #0005'}}>
      <p style={{fontSize:13,margin:'0 0 6px'}}>Khushi can read visible public booking controls while this guide is open. No private fields, payment or account data are shared.</p>
      {viewStatus!=='ready'&&<p role="status" style={{fontSize:12,margin:'0 0 6px'}}>{viewStatus==='failed'?'Safe booking view unavailable · retrying':'Connecting safe booking view…'}</p>}
      <iframe ref={frame} onLoad={sendSession} title="NEXORA booking voice assistant" src={FRAME}
        sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer"
        allow="microphone https://www.nexorasalon.online https://app.dograh.com; autoplay https://www.nexorasalon.online https://app.dograh.com"
        style={{display:'block',width:'100%',height:expanded?'min(520px, 65dvh, max(84px, calc(100dvh - 218px - env(safe-area-inset-bottom, 0px))))':'84px',border:0,background:'transparent'}}/>
    </div>}
  </>;
}
