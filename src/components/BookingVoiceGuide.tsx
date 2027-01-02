import React, { useEffect, useRef, useState } from 'react';
import {useIsolatedVoiceFrame} from '../lib/useIsolatedVoiceFrame';
import { createPortal } from 'react-dom';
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
  const [position,setPosition] = useState<{left:number;top:number}|null>(null);
  const character = useRef<HTMLDivElement>(null);
  const [viewStatus,setViewStatus] = useState<'connecting'|'ready'|'failed'>('connecting');
  const bridge = useRef<{session:string;ready:boolean}|null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const target = tab === 'explore' ? '/customer-app?tab=explore' : '/customer-app';
  // A public UI reached via client navigation may still have the previous
  // document's restrictive policy. Never embed on an ineligible document.
  const policy = (document as Document & {featurePolicy?: {allowsFeature(name:string):boolean}}).featurePolicy;
  const canFrame = (bookingVoiceGuideEligible(window.location)||(open&&activePublicBookingRoute(window.location,tab))) && policy?.allowsFeature('microphone') !== false;
  const isolated=useIsolatedVoiceFrame(frame,open&&canFrame);
  const sendSession=()=>{const current=bridge.current;if(current?.ready&&isolated.isReady())frame.current?.contentWindow?.postMessage({type:'nexora-booking-session',session:current.session,tab},HOST);};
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
    setViewStatus('connecting');
    setOpen(value=>!value);
  }
  useEffect(() => {
    if (!open||!canFrame) return;
    const clamp = (left:number,top:number) => {
      const navTop=launcher.current?.closest('nav')?.getBoundingClientRect().top ?? window.innerHeight;
      return {left:Math.max(4,Math.min(window.innerWidth-68,left)),top:Math.max(4,Math.min(navTop-72,window.innerHeight-68,top))};
    };
    const resize=()=>setPosition(previous=>clamp(previous?.left??window.innerWidth-76,previous?.top??((launcher.current?.closest('nav')?.getBoundingClientRect().top??window.innerHeight)-76)));
    resize();
    window.addEventListener('resize',resize);
    const message = (event: MessageEvent) => {
      if (event.origin !== HOST || event.source !== frame.current?.contentWindow) return;
      if(event.data==='nexora-booking-ready'||event.data==='nexora-voice-frame-ready')sendSession();
      else if(event.data?.type==='khushi-drag'&&Number.isFinite(event.data.dx)&&Number.isFinite(event.data.dy)){
        const rect=character.current?.getBoundingClientRect();
        if(rect)setPosition(previous=>clamp((previous?.left??rect.left)+event.data.dx,(previous?.top??rect.top)+event.data.dy));
      }
    };
    window.addEventListener('message',message);
    return () => {window.removeEventListener('message',message);window.removeEventListener('resize',resize);};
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
      if(!view){if(state.ready){close();setOpen(false);}else setViewStatus('failed');return;}
      const encoded=JSON.stringify(view),now=Date.now();
      if(encoded===last&&now-lastWritten<6000)return;
      busy=true;
      try{
        const response=await fetch('/api/booking-voice/view',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',cache:'no-store',body:JSON.stringify({session,writer,revision:++revision,view}),signal:AbortSignal.timeout(4000)});
        if(!response.ok||!(await response.json()).ok)throw Error('Booking safe view unavailable');
        if(stopped)return;
        last=encoded;lastWritten=Date.now();state.ready=true;setViewStatus('ready');sendSession();
      }catch{if(!stopped){if(state.ready){close();setOpen(false);}else setViewStatus('failed');}}
      finally{busy=false;}
    };
    void tick();const timer=window.setInterval(()=>void tick(),2000);
    const onHidden=()=>{if(document.visibilityState!=='visible'){close();setOpen(false);}};
    window.addEventListener('pagehide',close);document.addEventListener('visibilitychange',onHidden);
    return()=>{clearInterval(timer);window.removeEventListener('pagehide',close);document.removeEventListener('visibilitychange',onHidden);close();};
  },[open,canFrame,tab]);
  return <>
    <button data-tab="voice-guide" type="button" ref={launcher}
      aria-label={open?'Close AI Booking Guide':'AI Booking Guide'} aria-expanded={open&&canFrame}
      title="Khushi reads visible public booking controls only while open. No private fields, payment or account data are shared."
      aria-description="Khushi reads visible public booking controls only while open. No private fields, payment or account data are shared."
      onClick={toggleGuide} style={{color:'var(--cr-primary)',fontWeight:700,minHeight:44}}>
      <span>{open&&canFrame?<X size={21} aria-hidden="true"/>:<Mic size={21} aria-hidden="true"/>}</span>
      {hindi?'AI गाइड':'AI Guide'}
    </button>
    {open&&canFrame&&createPortal(<div ref={character} role="region" aria-label="Movable AI booking guide" style={{position:'fixed',...(position??{right:12,bottom:84}),zIndex:60,width:64,height:64}}>
      <span role="status" style={{position:'absolute',width:1,height:1,overflow:'hidden',clipPath:'inset(50%)',whiteSpace:'nowrap'}}>{viewStatus==='failed'?'Safe booking view unavailable · retrying':viewStatus==='ready'?'Safe booking view ready':'Connecting safe booking view…'}</span>
      <iframe key={isolated.attempt} ref={frame} onLoad={isolated.onLoad} title="NEXORA booking voice assistant" src={FRAME}
        sandbox="allow-scripts allow-same-origin" referrerPolicy="origin"
        allow="microphone https://www.nexorasalon.online https://app.dograh.com; autoplay https://www.nexorasalon.online https://app.dograh.com"
        style={{display:'block',width:64,height:64,border:0,background:'transparent',borderRadius:'50%',opacity:isolated.status==='ready'?1:0,pointerEvents:isolated.status==='ready'?'auto':'none'}} tabIndex={isolated.status==='ready'?0:-1} aria-hidden={isolated.status!=='ready'}/>
      {isolated.status!=='ready'&&<button type="button" aria-label="Retry Khushi booking voice" title="Khushi voice loading or unavailable. Tap to retry." onClick={isolated.retry} style={{position:'absolute',inset:0,width:64,height:64,borderRadius:'50%',border:'2px solid #ddd6fe',background:'#4338ca',color:'white',fontSize:24}}>🤖</button>}
    </div>,document.body)}
  </>;
}
