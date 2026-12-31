import {createHash} from 'node:crypto';
import {BOOKING_VOICE_MAX,capability,parseBookingVoiceView,transitionBookingVoice} from '../server/bookingVoiceProtocol.mjs';
// Reject accidental reuse of either existing workflow's public embed identifier.
const EXISTING_EMBED_HASHES=new Set(['2e6ea2bb844a2a5acd41b97e838f9ead27e6c6777a6e1b55296d241de16a6937', '7bca3a8c9d974aa7fcb3a11ea27a33100fef395042b0f049868d4e3c15565dcd']);
const APEX='https://nexorasalon.online';
const PREFIX='/api/booking-voice/';
const HEADERS={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"};
const response=(value,status=200)=>Response.json(value,{status,headers:HEADERS});
const blocked=()=>response({ok:false,code:'unavailable'},404);
const only=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k));
export function bookingVoiceProvider(value){
 try{
  const u=new URL(value||'');
  if(u.origin!=='https://app.dograh.com'||u.pathname!=='/embed/dograh-widget.js'||u.hash||u.username||u.password||
     !/^emb_[A-Za-z0-9_-]+$/.test(u.searchParams.get('token')||'')||
     u.searchParams.get('environment')!=='production'||u.searchParams.get('apiEndpoint')!=='https://api.dograh.com'||
     [...u.searchParams.keys()].length!==3)return '';
  if(EXISTING_EMBED_HASHES.has(createHash('sha256').update(u.searchParams.get('token')).digest('hex')))return '';
  return u.href;
 }catch{return '';}
}
export function isBookingVoicePage(request){
 const u=new URL(request.url);
 return u.origin===APEX&&u.pathname==='/customer-app'&&['GET','HEAD'].includes(request.method)
  &&[...u.searchParams.keys()].every(k=>['tab','site','voice_booking','city','install','utm_source','utm_medium','utm_campaign'].includes(k))
  &&(!u.searchParams.has('tab')||['home','explore'].includes(u.searchParams.get('tab')));
}
export function allowBookingVoiceFrame(result){
 if(!result.headers.get('content-type')?.includes('text/html'))return result;
 const headers=new Headers(result.headers);
 const csp=headers.get('content-security-policy');
 const policy=headers.get('permissions-policy');
 if(!csp||!policy)return result;
 headers.set('content-security-policy',csp.replace(/(^|; )frame-src [^;]+/,(s)=>s+' https://www.nexorasalon.online'));
 headers.set('permissions-policy',policy.replace('microphone=()','microphone=(self "https://www.nexorasalon.online" "https://app.dograh.com")').replace('autoplay=(self "https://www.youtube.com" "https://player.vimeo.com")','autoplay=(self "https://www.youtube.com" "https://player.vimeo.com" "https://www.nexorasalon.online" "https://app.dograh.com")'));
 return new Response(result.body,{status:result.status,statusText:result.statusText,headers});
}
async function readBounded(req){
 if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return null;
 const n=Number(req.headers.get('content-length')||0);
 if(n>24_000||!req.body)return null;
 const reader=req.body.getReader();let bytes=0;const chunks=[];
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>24_000){await reader.cancel();return null;}chunks.push(value);}
  const joined=new Uint8Array(bytes);let at=0;for(const c of chunks){joined.set(c,at);at+=c.byteLength;}
  return JSON.parse(new TextDecoder().decode(joined));
 }catch{return null;}
}
async function call(namespace,id,operation){
 const stub=namespace.get(namespace.idFromName(id));
 const r=await stub.fetch(new Request('https://booking-voice-internal.invalid/action',{method:'POST',body:JSON.stringify(operation),headers:{'content-type':'application/json'}}));
 return r.json();
}
export async function bookingVoiceApi(request,namespace,provider){
 const u=new URL(request.url);
 if(!u.pathname.startsWith(PREFIX))return null;
 if(u.origin!==APEX||u.search||!namespace||!provider)return blocked();
 const path=u.pathname.slice(PREFIX.length);
 if(path==='status'&&request.method==='GET')return response({available:true});
 if(request.method!=='POST'||!['start','sync','close','tool'].includes(path))return blocked();
 if(path!=='tool'&&request.headers.get('origin')!==APEX)return blocked();
 const body=await readBounded(request);
 if(!body||!capability(body.session))return response({ok:false,code:'invalid_request'},400);
 const id='session:'+body.session;
 try{
  if(path==='tool'){
   if(!only(body,['session','operation','revision','option'])||!['read','select'].includes(body.operation))return response({ok:false,code:'invalid_request'},400);
   return response(await call(namespace,id,{kind:body.operation,revision:body.revision,option:body.option}));
  }
  if(!only(body,['session','owner','view'])||!capability(body.owner))return response({ok:false,code:'invalid_request'},400);
  if(path!=='close'&&!parseBookingVoiceView(body.view))return response({ok:false,code:'invalid_view'},400);
  if(path==='start'){
   const ip=request.headers.get('cf-connecting-ip')||'unknown';
   const key=createHash('sha256').update(ip).digest('hex');
   const limit=await call(namespace,'start-limit:'+key,{kind:'limit'});
   if(!limit.ok)return response({ok:false,code:'retry_later'},429);
  }
  return response(await call(namespace,id,{kind:path,owner:body.owner,view:body.view}));
 }catch{return response({ok:false,code:'unavailable'},503);}
}
// Storage is isolated from the Builder Durable Object and contains no account or payment data.
export class BookingVoiceSession {
 constructor(state){this.state=state;}
 async fetch(request){
  if(request.method!=='POST')return response({ok:false},405);
  const op=await request.json();
  const result=await this.state.storage.transaction(async tx=>{
   const now=Date.now();
   if(op.kind==='limit'){
    const old=await tx.get('limit');const current=old&&old.until>now?old:{count:0,until:now+3600_000};
    if(current.count>=20)return {ok:false};
    await tx.put('limit',{...current,count:current.count+1});await tx.setAlarm(current.until);
    return {ok:true};
   }
   const old=await tx.get('voice')||null;
   // Bound tool/poll traffic per capability; an invalid or expired ID never creates storage.
   if(old){
    const rate=await tx.get('rate');const budget=rate&&rate.until>now?rate:{count:0,until:now+60_000};
    if(budget.count>=180&&op.kind!=='close')return {ok:false,code:'retry_later'};
    await tx.put('rate',{...budget,count:budget.count+1});
   }
   const t=transitionBookingVoice(old,op,now);
   if(t.next&&t.next!==old){await tx.put('voice',t.next);await tx.setAlarm(t.next.closed?t.next.created+BOOKING_VOICE_MAX+30_000:t.next.expires);}
   return t.result;
  });
  return response(result);
 }
 async alarm(){
  await this.state.storage.transaction(async tx=>{
   const now=Date.now();const rate=await tx.get('limit');
   if(rate){if(rate.until<=now)await tx.delete('limit');else await tx.setAlarm(rate.until);return;}
   const r=await tx.get('voice');if(!r)return;
   const end=r.created+BOOKING_VOICE_MAX+30_000;
   if(now>=end){await tx.delete('voice');await tx.delete('rate');return;}
   if(r.expires<=now){await tx.put('voice',{...r,closed:true,view:null,pending:null});await tx.setAlarm(end);}
   else await tx.setAlarm(r.expires);
  });
 }
}

