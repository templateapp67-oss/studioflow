import {useEffect,useRef,useState,type RefObject} from 'react';
import {useIsolatedVoiceFrame} from '../lib/useIsolatedVoiceFrame';
import {supabase} from '../lib/supabase';
import {snapshotBuilder} from '../lib/captureBuilder';
import {parseStepCompletion,type StepCompletion} from '../lib/builderFieldGuide';
import {captureBuilderDesign} from '../lib/builderVision';
import {isDesignGuideStage} from '../lib/designGuideProtocol.js';
import type {GuideStage,GuideStatus} from '../lib/websiteGuide';

const FRAME_ORIGIN='https://www.nexorasalon.online';
const ENDPOINT='/api/khushi-live-view';
function randomSession(){
  return Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
}
type Options={stage:GuideStage;status?:GuideStatus;visualRoot?:RefObject<HTMLDivElement|null>;designMedia?:readonly string[]};
/** Actual one-click Dograh call lives in isolated cross-origin document. Parent
 * uploads only approved redacted context while the user has explicitly started it. */
export function LiveDograhBuilder(props:Options){
  const {stage,visualRoot}=props;
  const allowed=Boolean(visualRoot);
  const latest=useRef(props);latest.current=props;
  const frame=useRef<HTMLIFrameElement>(null);
  const auth=useRef('');
  const authOwner=useRef('');
  const session=useRef('');
  const active=useRef(false);
  const voiceReady=useRef(false);
  const retryVoice=useRef<()=>void>(()=>{});
  const revision=useRef(0);
  const last=useRef('');
  const inFlight=useRef<AbortController|null>(null);
  const lastWriteAt=useRef(0);
  const lastStage=useRef<GuideStage|null>(null);
  const [available,setAvailable]=useState(false);
  const isolated=useIsolatedVoiceFrame(frame,allowed&&available);
  const [notice,setNotice]=useState('Loading Khushi');
  const [calling,setCalling]=useState(false);
  const [pos,setPos]=useState<{left:number;top:number}|null>(null);
  const position=useRef<{left:number;top:number}|null>(null);
  const focused=useRef<HTMLElement|null>(null);
  const tickRef=useRef<()=>void>(()=>{});
  const sendSession=()=>{if(isolated.isReady())frame.current?.contentWindow?.postMessage({type:'khushi-session',session:session.current},FRAME_ORIGIN);};
  const stop=(failed=false)=>{
    const old=session.current;const wasActive=active.current;
    active.current=false;setCalling(false);inFlight.current?.abort();inFlight.current=null;
    if(wasActive&&old&&auth.current)void fetch(ENDPOINT,{method:'POST',cache:'no-store',keepalive:true,headers:{'content-type':'application/json',Authorization:'Bearer '+auth.current},body:JSON.stringify({session:old,close:true})}).catch(()=>{});
    session.current=randomSession();revision.current=0;last.current='';lastWriteAt.current=0;lastStage.current=null;focused.current=null;
    frame.current?.contentWindow?.postMessage({type:'khushi-end',failed},FRAME_ORIGIN);
    sendSession();
  };
  const stopRef=useRef(stop);stopRef.current=stop;
  useEffect(()=>{
    if(!allowed)return;
    let cancelled=false;
    let ready=false;
    let authEvents=0;
    let generation=0;
    let failures=0;
    let timer:ReturnType<typeof setTimeout>|undefined;
    let pending:AbortController|undefined;
    const cancelCheck=()=>{
      generation++;
      if(timer!==undefined)clearTimeout(timer);
      timer=undefined;
      pending?.abort();pending=undefined;
    };
    const schedule=(delay=0)=>{
      if(cancelled||ready||!auth.current||pending||timer!==undefined)return;
      timer=setTimeout(()=>{timer=undefined;void check();},delay);
    };
    const check=async()=>{
      if(cancelled||ready||!auth.current||pending)return;
      const token=auth.current;
      const owner=authOwner.current;
      const currentGeneration=generation;
      const controller=new AbortController();pending=controller;
      try{
        const r=await fetch(ENDPOINT+'/status',{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)]),headers:{Authorization:'Bearer '+token}});
        const data=await r.json();
        if(cancelled||generation!==currentGeneration||auth.current!==token||authOwner.current!==owner)return;
        if(r.ok&&data.available===true){
          session.current=randomSession();ready=true;voiceReady.current=true;failures=0;setAvailable(true);setNotice('');
        }else{
          setNotice('Khushi voice not available yet. Tap to retry.');
        }
      }catch{
        if(!cancelled&&generation===currentGeneration)setNotice('Khushi voice temporarily unavailable. Tap to retry.');
      }finally{
        if(pending===controller){
          pending=undefined;
          if(!cancelled&&!ready&&generation===currentGeneration&&failures<3){
            schedule([1000,3000,8000][failures++]);
          }
        }
      }
    };
    const syncAuth=(data:{access_token:string;user:{id:string}}|null)=>{
      if(cancelled)return;
      const nextOwner=data?.user.id||'';
      const nextToken=data?.access_token||'';
      const ownerChanged=authOwner.current!==nextOwner;
      const tokenChanged=auth.current!==nextToken;
      // Revoke with the previous owner's token before discarding it.
      if(!data||(authOwner.current&&ownerChanged))stopRef.current();
      if(ownerChanged||!nextToken){
        ready=false;voiceReady.current=false;setAvailable(false);
      }
      if(ownerChanged||(!ready&&tokenChanged)){cancelCheck();failures=0;}
      auth.current=nextToken;authOwner.current=nextOwner;
      if(!nextToken||!nextOwner){
        cancelCheck();setNotice('Sign in to use Khushi.');return;
      }
      if(!ready){setNotice('Loading Khushi');schedule();}
    };
    const readSession=()=>{
      const observedEvents=authEvents;
      void supabase.auth.getSession().then(({data})=>{
        if(!cancelled&&authEvents===observedEvents)syncAuth(data.session);
      }).catch(()=>{
        if(!cancelled&&authEvents===observedEvents&&!auth.current)setNotice('Khushi voice temporarily unavailable. Tap to retry.');
      });
    };
    const subscription=supabase.auth.onAuthStateChange((_event,data)=>{
      authEvents++;
      // Schedule the network check outside the Supabase auth callback.
      syncAuth(data);
    });
    retryVoice.current=()=>{
      if(cancelled||ready)return;
      cancelCheck();failures=0;setNotice('Loading Khushi');
      if(auth.current&&authOwner.current)schedule();else readSession();
    };
    readSession();
    return()=>{
      cancelled=true;cancelCheck();voiceReady.current=false;retryVoice.current=()=>{};
      subscription.data.subscription.unsubscribe();stopRef.current();setAvailable(false);
    };
  },[allowed]);
  useEffect(()=>{
    if(!available||!allowed)return;
    const onMessage=(e:MessageEvent)=>{
      if(e.origin!==FRAME_ORIGIN||e.source!==frame.current?.contentWindow||!e.data)return;
      if(e.data==='nexora-voice-frame-ready'){sendSession();return;}
      const type=e.data.type;
      if(type==='khushi-ready'){sendSession();return;}
      if(type==='khushi-unavailable'){
        const notices:Record<string,string>={view:'Builder screen connection failed. Tap Khushi to retry.',microphone:'Microphone unavailable. Allow access and tap Khushi to retry.',playback:'Audio playback unavailable. Check browser sound and tap Khushi to retry.',noAudio:'Voice connected but no incoming audio. Tap Khushi to retry.',timeout:'Voice connection timed out. Tap Khushi to retry.',provider:'Voice connection failed. Tap Khushi to retry.',loading:'Voice service could not load. Tap Khushi to retry.'};
        setNotice(typeof e.data.reason==='string'&&Object.prototype.hasOwnProperty.call(notices,e.data.reason)?notices[e.data.reason]:'Voice temporarily unavailable');return;
      }
      if(type==='khushi-start'){
        if(!voiceReady.current||!session.current||!auth.current||document.visibilityState!=='visible'){stopRef.current();return;}
        active.current=true;setCalling(true);setNotice('');tickRef.current();return;
      }
      if(type==='khushi-stop'){if(active.current)stopRef.current();return;}
      if(type==='khushi-drag'&&Number.isFinite(e.data.dx)&&Number.isFinite(e.data.dy)&&Math.abs(e.data.dx)<600&&Math.abs(e.data.dy)<600){
        const rect=frame.current?.getBoundingClientRect();if(!rect)return;
        const base=position.current||{left:rect.left,top:rect.top};
        const p={left:Math.max(4,Math.min(window.innerWidth-64,base.left+e.data.dx)),top:Math.max(4,Math.min(window.innerHeight-64,base.top+e.data.dy))};
        position.current=p;setPos(p);
      }
    };
    const visibility=()=>{if(document.visibilityState!=='visible'&&active.current)stopRef.current();};
    const pagehide=()=>{if(active.current)stopRef.current();};
    const clampPosition=()=>{
      const p=position.current;if(!p)return;
      const next={left:Math.max(4,Math.min(window.innerWidth-64,p.left)),top:Math.max(4,Math.min(window.innerHeight-64,p.top))};
      position.current=next;setPos(next);
    };
    window.addEventListener('message',onMessage);document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',pagehide);window.addEventListener('resize',clampPosition);
    return()=>{window.removeEventListener('message',onMessage);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',pagehide);window.removeEventListener('resize',clampPosition);};
  },[allowed,available]);
  useEffect(()=>{
    if(!allowed||!available)return;
    let scheduled:ReturnType<typeof setTimeout>|undefined;
    let viewEpoch=0;
    const root=visualRoot?.current;
    const upload=async()=>{
      if(!active.current||document.visibilityState!=='visible')return;
      const current=latest.current;
      const delay=lastStage.current===current.stage?1800-(Date.now()-lastWriteAt.current):0;
      // Do not drop a field edit or scroll simply because the last update
      // is still in flight or inside the write throttle.
      if(inFlight.current||delay>0){
        if(scheduled)clearTimeout(scheduled);
        scheduled=setTimeout(()=>void upload(),Math.max(350,delay));
        return;
      }
      const node=current.visualRoot?.current;
      if(!node){stopRef.current();return;}
      const id=session.current;const controller=new AbortController();inFlight.current=controller;
      try{
        const restricted=current.stage==='booking'||current.stage==='payment'||current.stage==='workspace';
        const capture=()=>{
          const snap=restricted?null:snapshotBuilder(node,focused.current);
          const visual=JSON.stringify(snap?.layout??[]);
          const context=JSON.stringify(snap?.layout.length?snap.context:{section:0,fields:[],focus:0});
          const view:{stage:GuideStage;visual:string;context:string;designFrame?:string;completion?:StepCompletion}={stage:current.stage,visual,context};
          // Off-screen completion is a model-derived allowlisted status only; no off-screen UI capture.
          if(!restricted&&node.dataset.khushiCompletion){
            const completion=parseStepCompletion(JSON.parse(node.dataset.khushiCompletion));
            if(completion)view.completion={...completion,busy:completion.busy||latest.current.status==='busy'||latest.current.status==='blocked'};
          }
          return {snap,view};
        };
        const initial=capture();
        const epoch=viewEpoch;
        const {snap}=initial;
        let view=initial.view;
        const stillCurrent=()=>!controller.signal.aborted&&active.current&&id===session.current&&latest.current.stage===current.stage&&document.visibilityState==='visible';
        const publish=async(candidate:typeof view)=>{
          if(controller.signal.aborted||!active.current||id!==session.current||latest.current.stage!==current.stage||document.visibilityState!=='visible')return false;
          const serialized=JSON.stringify(candidate);
          if(serialized!==last.current){last.current=serialized;revision.current++;}
          const body=JSON.stringify({session:id,revision:revision.current,view:candidate});
          // A lost response or transient gateway failure must not immediately end
          // a voice conversation. The same session/revision/body is idempotent.
          // Never retry a rejected or unauthorized view, and never retry after consent ends.
          for(let attempt=0;attempt<2;attempt++){
            if(!stillCurrent())return false;
            let response:Response;
            try{
              response=await fetch(ENDPOINT,{method:'POST',cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(6000)]),headers:{'content-type':'application/json',Authorization:'Bearer '+auth.current},body});
            }catch(error){
              if(!stillCurrent())return false;
              if(attempt===1)throw error;
              continue;
            }
            if(!stillCurrent())return false;
            if(response.ok){lastWriteAt.current=Date.now();lastStage.current=current.stage;return true;}
            if(attempt===0&&[408,502,503,504].includes(response.status))continue;
            throw new Error('live view rejected');
          }
          return false;
        };
        // Replace the old stage immediately, before asynchronous image rendering.
        const stageChanged=lastStage.current!==current.stage;
        if(stageChanged && !(await publish(view)))return;
        if(snap&&isDesignGuideStage(current.stage)){
          const design=await captureBuilderDesign(node,snap,current.designMedia||[],controller.signal);
          if(controller.signal.aborted||!active.current||id!==session.current||latest.current.stage!==current.stage||document.visibilityState!=='visible')return;
          // Image loading can overlap a field edit, image replacement, inner scroll
          // or a Save status change. Never pair old pixels with new field facts.
          const fresh=capture();
          if(epoch!==viewEpoch||JSON.stringify(fresh.view)!==JSON.stringify(initial.view)){
            view=fresh.view;
            if(stageChanged&&JSON.stringify(view)===JSON.stringify(initial.view))return;
          }else if(design){
            view={...fresh.view,designFrame:design.jpeg};
          }else if(stageChanged)return;
        }else if(stageChanged)return;
        if(controller.signal.aborted||!active.current||id!==session.current||latest.current.stage!==current.stage||document.visibilityState!=='visible')return;
        await publish(view);
      }catch{if(!controller.signal.aborted&&id===session.current){setNotice('Live view unavailable. Tap Khushi to retry.');stopRef.current(true);}}
      finally{if(inFlight.current===controller)inFlight.current=null;}
    };
    const schedule=()=>{viewEpoch++;if(!active.current)return;if(scheduled)clearTimeout(scheduled);scheduled=setTimeout(()=>void upload(),350);};
    tickRef.current=()=>void upload();
    const focus=(e:Event)=>{if(e.target instanceof HTMLElement)focused.current=e.target;schedule();};
    const observer=new MutationObserver(schedule);if(root)observer.observe(root,{subtree:true,childList:true,attributes:true});
    root?.addEventListener('focusin',focus);root?.addEventListener('input',schedule);root?.addEventListener('change',schedule);root?.addEventListener('click',schedule);
    window.addEventListener('scroll',schedule,true);window.addEventListener('resize',schedule);
    const heartbeat=setInterval(()=>void upload(),5000);
    if(active.current)void upload();
    return()=>{observer.disconnect();root?.removeEventListener('focusin',focus);root?.removeEventListener('input',schedule);root?.removeEventListener('change',schedule);root?.removeEventListener('click',schedule);window.removeEventListener('scroll',schedule,true);window.removeEventListener('resize',schedule);clearInterval(heartbeat);if(scheduled)clearTimeout(scheduled);inFlight.current?.abort();inFlight.current=null;};
  },[stage,visualRoot,allowed,available]);
  if(!allowed)return null;
  const placement=pos?{left:pos.left,top:pos.top}:{right:'max(12px, env(safe-area-inset-right))',bottom:'max(16px, env(safe-area-inset-bottom))'};
  return <section data-testid="khushi-dograh-live" aria-label="Khushi" data-voice-state={calling?'active':'idle'} className="fixed z-50" style={placement}>
    {available&&<iframe key={isolated.attempt} ref={frame} title="Talk to Khushi — one click shares only approved NEXORA Builder view and starts voice" src={FRAME_ORIGIN+'/_nexora/builder-voice-frame'} sandbox="allow-scripts allow-same-origin" allow={'microphone '+FRAME_ORIGIN+' https://app.dograh.com; autoplay '+FRAME_ORIGIN+' https://app.dograh.com'} referrerPolicy="origin" className="block h-16 w-16 border-0 bg-transparent" style={{display:'block',width:64,height:64,border:0,boxSizing:'border-box',borderRadius:'50%',opacity:isolated.status==='ready'?1:0,pointerEvents:isolated.status==='ready'?'auto':'none'}} tabIndex={isolated.status==='ready'?0:-1} aria-hidden={isolated.status!=='ready'} onLoad={isolated.onLoad}/>}
    {(!available||isolated.status!=='ready')&&<button type="button" onClick={()=>{if(available){if(active.current)stopRef.current();isolated.retry();}else retryVoice.current();}} title={available?'Khushi voice loading or unavailable. Tap to retry.':notice} aria-label="Retry Khushi voice" className="h-16 w-16 rounded-full bg-slate-600 text-white" style={{position:available?'absolute':'relative',inset:0,width:64,height:64}}><span aria-hidden="true">🤖</span></button>}
    {notice&&<span className="sr-only" role="status">{notice}</span>}
  </section>;
}

