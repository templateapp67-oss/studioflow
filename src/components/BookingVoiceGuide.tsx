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

export function BookingVoiceGuide() {
  const [open,setOpen] = useState(false);
  const [expanded,setExpanded] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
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
  if (!bookingVoiceGuideEligible(window.location)) return null;
  return <section aria-label="AI booking guide" style={{margin:'12px 0'}}>
    <button className="cr-primary" type="button" ref={launcher} aria-expanded={open}
      onClick={() => {setExpanded(false);setOpen(value=>!value)}}
      style={{display:'inline-flex',alignItems:'center',gap:8,minHeight:44,padding:'10px 16px',borderRadius:12}}>
      {open ? <X size={18} aria-hidden="true"/> : <Mic size={18} aria-hidden="true"/>}
      {open ? 'Close AI Booking Guide' : 'AI Booking Guide'}
    </button>
    {open && <div style={{maxWidth:360,marginTop:8}}>
      <p style={{fontSize:13,margin:'0 0 6px'}}>Ask how to find a salon or book an appointment. Do not share payment or personal details.</p>
      <iframe ref={frame} title="NEXORA booking voice assistant" src={FRAME}
        sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer"
        allow="microphone https://www.nexorasalon.online https://app.dograh.com; autoplay https://www.nexorasalon.online https://app.dograh.com"
        style={{display:'block',width:'100%',height:expanded?'min(520px,65dvh)':'84px',border:0,background:'transparent'}}/>
    </div>}
  </section>;
}
