import {useEffect,useRef,useState} from 'react';
const ORIGIN='https://www.nexorasalon.online';
const API='/api/booking-voice/';
export type BookingVoiceKind='salon'|'branch'|'add_service'|'remove_service'|'staff'|'date'|'slot'|'next'|'back';
export type BookingVoiceChoice={key:string;kind:BookingVoiceKind;label:string;selected?:boolean;price?:number;apply:()=>void};
export type BookingVoiceModel={stage:'directory'|'services'|'slots'|'review'|'private'|'loading';status:string;salon?:string;selectedServices?:string[];location?:string;choices:BookingVoiceChoice[]};
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
const clean=(value:string,max:number)=>String(value).replace(/[\u0000-\u001f\u007f-\u009f]/g,' ').trim().slice(0,max);
type State={session:string;owner:string;ids:Map<string,string>;serial:number;active:boolean;started:boolean};
const newState=():State=>({session:random(),owner:random(),ids:new Map(),serial:0,active:false,started:false});
function project(model:BookingVoiceModel,state:State){
 const options=model.choices.slice(0,100).map(choice=>{
  let id=state.ids.get(choice.key);
  if(!id){id='o'+(state.serial++).toString(36);state.ids.set(choice.key,id);}
  return {id,kind:choice.kind,label:clean(choice.label,160),...(choice.selected===undefined?{}:{selected:choice.selected}),...(typeof choice.price==='number'&&Number.isFinite(choice.price)&&choice.price>=0?{price:choice.price}:{})};
 });
 const view={stage:model.stage,status:clean(model.status,160),...(model.salon?{salon:clean(model.salon,100)}:{}),...(model.selectedServices?{selectedServices:model.selectedServices.slice(0,10).map(s=>clean(s,100)).filter(Boolean)}:{}),...(model.location?{location:clean(model.location,100)}:{}),options};
 while(view.options.length&&new TextEncoder().encode(JSON.stringify(view)).length>20_000)view.options.pop();
 return view;
}
async function post(path:string,state:State,view?:ReturnType<typeof project>,keepalive=false){
 const r=await fetch(API+path,{method:'POST',cache:'no-store',keepalive,headers:{'content-type':'application/json'},body:JSON.stringify({session:state.session,owner:state.owner,...(view?{view}:{})})});
 if(!r.ok)throw new Error('Booking voice unavailable');
 return r.json();
}
/** One dedicated character; only explicit allowlisted booking model state is
 * sent. No DOM capture, browser storage, account data, or booking/payment RPCs. */
export function BookingVoiceCharacter({enabled,getModel}:{enabled:boolean;getModel:()=>BookingVoiceModel}){
 const frame=useRef<HTMLIFrameElement>(null);
 const current=useRef<State|null>(null);
 const model=useRef(getModel);model.current=getModel;
 const [available,setAvailable]=useState(false);
 const [calling,setCalling]=useState(false);
 const [notice,setNotice]=useState('');
 const [pos,setPos]=useState<{left:number;top:number}|null>(null);
 const position=useRef<{left:number;top:number}|null>(null);
 const inFlight=useRef(false);
 const send=(message:object)=>frame.current?.contentWindow?.postMessage(message,ORIGIN);
 const setup=()=>{current.current=newState();send({type:'booking-voice-session',session:current.current.session});};
 const stop=()=>{
  const old=current.current;
  if(old){old.active=false;if(old.started)void post('close',old,undefined,true).catch(()=>{});}
  setCalling(false);send({type:'booking-voice-end'});setup();
 };
 const stopRef=useRef(stop);stopRef.current=stop;
 useEffect(()=>{
  if(!enabled||location.origin!=='https://nexorasalon.online')return;
  let disposed=false;
  setup();
  void fetch(API+'status',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(r=>{if(!disposed)setAvailable(r?.available===true);}).catch(()=>{});
  return()=>{disposed=true;stopRef.current();setAvailable(false);};
 },[enabled]);
 useEffect(()=>{
  if(!enabled||!available)return;
  const sync=async()=>{
   const state=current.current;
   if(!state?.active||!state.started||inFlight.current)return;
   if(document.visibilityState!=='visible'){stopRef.current();return;}
   const m=model.current();if(m.stage==='private'){stopRef.current();return;}
   const view=project(m,state);const snapshot=JSON.stringify(view);inFlight.current=true;
   try{
    const result=await post('sync',state,view);
    if(!state.active||current.current!==state)return;
    if(!result.ok){setNotice('Booking voice session ended');stopRef.current();return;}
    const latest=model.current();
    if(result.action?.revision===result.revision&&latest.stage!=='private'&&JSON.stringify(project(latest,state))===snapshot){
     const choice=latest.choices.find(c=>state.ids.get(c.key)===result.action.option);
     // Effects are restricted to one currently offered selection. No submit/confirm/pay action exists.
     if(choice)choice.apply();
    }
   }catch{if(state.active&&current.current===state){setNotice('Booking voice temporarily unavailable');stopRef.current();}}
   finally{inFlight.current=false;}
  };
  const listener=(e:MessageEvent)=>{
   if(e.origin!==ORIGIN||e.source!==frame.current?.contentWindow||!e.data)return;
   const type=e.data.type;
   if(type==='booking-voice-ready'){if(current.current)send({type:'booking-voice-session',session:current.current.session});return;}
   if(type==='booking-voice-unavailable'){setNotice('Booking voice temporarily unavailable');return;}
   if(type==='booking-voice-stop'){if(current.current?.active)stopRef.current();return;}
   if(type==='booking-voice-start'){
    const state=current.current;
    const snapshot=model.current();
    if(!state||state.active||snapshot.stage==='private'||document.visibilityState!=='visible'){stopRef.current();return;}
    state.active=true;setCalling(true);setNotice('');
    void post('start',state,project(snapshot,state)).then(result=>{
     state.started=result.ok===true;
     if(!state.active||current.current!==state){if(state.started)void post('close',state,undefined,true).catch(()=>{});return;}
     if(!state.started){setNotice('Booking voice unavailable');stopRef.current();}
    }).catch(()=>{if(state.active&&current.current===state){setNotice('Booking voice unavailable');stopRef.current();}});
    return;
   }
   if(type==='booking-voice-drag'&&Number.isFinite(e.data.dx)&&Number.isFinite(e.data.dy)&&Math.abs(e.data.dx)<600&&Math.abs(e.data.dy)<600){
    const r=frame.current?.getBoundingClientRect();if(!r)return;
    const base=position.current||{left:r.left,top:r.top};
    const next={left:Math.max(4,Math.min(window.innerWidth-64,base.left+e.data.dx)),top:Math.max(4,Math.min(window.innerHeight-64,base.top+e.data.dy))};
    position.current=next;setPos(next);
   }
  };
  const visibility=()=>{if(document.visibilityState!=='visible'&&current.current?.active)stopRef.current();};
  const hide=()=>{if(current.current?.active)stopRef.current();};
  const resize=()=>{const p=position.current;if(p){const next={left:Math.max(4,Math.min(window.innerWidth-64,p.left)),top:Math.max(4,Math.min(window.innerHeight-64,p.top))};position.current=next;setPos(next);}};
  window.addEventListener('message',listener);document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',hide);window.addEventListener('resize',resize);
  const interval=setInterval(()=>void sync(),1500);
  return()=>{clearInterval(interval);window.removeEventListener('message',listener);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',hide);window.removeEventListener('resize',resize);};
 },[available,enabled]);
 if(!enabled||!available)return null;
 return <section data-testid="booking-voice-character" data-voice-state={calling?'active':'idle'} aria-label="Khushi booking assistant" style={{position:'fixed',zIndex:2147482000,...(pos||{right:12,bottom:84})}}>
 <iframe ref={frame} title="Talk to Khushi — one click shares current booking choices and starts voice" src={ORIGIN+'/_nexora/booking-voice-frame'} sandbox="allow-scripts allow-same-origin" allow={'microphone '+ORIGIN+' https://app.dograh.com; autoplay '+ORIGIN+' https://app.dograh.com'} referrerPolicy="no-referrer" style={{border:0,width:64,height:64,display:'block',background:'transparent'}} onLoad={()=>{if(current.current)send({type:'booking-voice-session',session:current.current.session})}}/>
 {notice&&<span className="sr-only" role="status">{notice}</span>}
 </section>;
}

