import {useEffect,useRef,useState,type RefObject} from 'react';

const FRAME_ORIGIN='https://www.nexorasalon.online';
/** Never present a browser error document as a voice control. An iframe load
 * event alone also fires for blocked documents, so require an isolated reply. */
export function useIsolatedVoiceFrame(frame:RefObject<HTMLIFrameElement|null>,enabled:boolean){
  const [status,setStatus]=useState<'loading'|'ready'|'failed'>('loading');
  const [attempt,setAttempt]=useState(0);
  const confirmed=useRef(false);
  const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const clear=()=>{if(timer.current!==undefined)clearTimeout(timer.current);timer.current=undefined;};
  const wait=()=>{clear();confirmed.current=false;setStatus('loading');timer.current=setTimeout(()=>setStatus('failed'),8000);};
  const onLoad=()=>{wait();frame.current?.contentWindow?.postMessage('nexora-voice-frame-ping',FRAME_ORIGIN);};
  useEffect(()=>{
    if(!enabled){clear();confirmed.current=false;setStatus('loading');return;}
    const message=(event:MessageEvent)=>{
      if(event.origin!==FRAME_ORIGIN||event.source!==frame.current?.contentWindow||event.data!=='nexora-voice-frame-ready')return;
      clear();confirmed.current=true;setStatus('ready');
    };
    window.addEventListener('message',message);
    wait();
    frame.current?.contentWindow?.postMessage('nexora-voice-frame-ping',FRAME_ORIGIN);
    return()=>{clear();confirmed.current=false;window.removeEventListener('message',message);};
  },[enabled,attempt]);
  const retry=()=>{wait();setAttempt(value=>value+1);};
  return {status,attempt,retry,onLoad,isReady:()=>confirmed.current};
}
