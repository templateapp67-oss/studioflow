import {createHash} from 'node:crypto';
import {bookingVoiceProvider} from './bookingVoiceSession.js';
const HOST='www.nexorasalon.online';
const PARENT='https://nexorasalon.online';
export const BOOKING_VOICE_FRAME_PATH='/_nexora/booking-voice-frame';
function bookingFrameDocument(providerUrl) {
  const script = "\n(() => {\n  const button=document.getElementById('booking-voice-character');\n  const host='https://nexorasalon.online';\n  if(window.parent===window)return;\n  let api=null, session='', active=false, online=false, drag=null, moved=false, attempt=0, connectionTimer;\n  const send=(type,extra={})=>window.parent.postMessage({type,...extra},host);\n  const state=(value)=>{\n    button.dataset.state=value;\n    button.setAttribute('aria-pressed',String(value==='active'||value==='connecting'));\n    button.title=value==='failed'?'Voice unavailable. Tap to retry.':value==='active'?'End Khushi call':'Talk to Khushi · customer booking view only';\n  };\n  const finish=(failed=false, stopProvider=true)=>{\n    if(!active)return;\n    active=false;attempt++;clearTimeout(connectionTimer);session='';button.disabled=true;\n    if(stopProvider){try{Promise.resolve(api?.end()).catch(()=>{});}catch{}}\n    state(failed?'failed':'idle');send('booking-voice-stop');\n    if(failed)send('booking-voice-unavailable');\n  };\n  const end=()=>finish();\n  window.addEventListener('message', e=>{\n    if(e.origin!==host||e.source!==window.parent||!e.data)return;\n    if(e.data.type==='booking-voice-session' && /^[a-f0-9]{64}$/.test(e.data.session) && !active){\n      session=e.data.session;button.disabled=!online&&button.dataset.state!=='failed';\n    }\n    if(e.data.type==='booking-voice-end')end();\n  });\n  button.addEventListener('pointerdown',e=>{if(e.button!==0)return;drag={x:e.screenX,y:e.screenY};moved=false;button.setPointerCapture(e.pointerId);});\n  button.addEventListener('pointermove',e=>{\n    if(!drag)return;\n    const dx=e.screenX-drag.x,dy=e.screenY-drag.y;\n    if(Math.hypot(dx,dy)>4)moved=true;\n    if(moved){send('booking-voice-drag',{dx,dy});drag={x:e.screenX,y:e.screenY};}\n  });\n  button.addEventListener('pointerup',()=>{drag=null;});\n  button.addEventListener('pointercancel',()=>{drag=null;moved=true;});\n  button.addEventListener('click',()=>{\n    if(moved){moved=false;return;}\n    if(active){end();return;}\n    if(!online){window.location.reload();return;}\n    if(!session)return;\n    try{\n      // setContext is intentionally called before start, not mid-call.\n      api.setContext({booking_checkout_scope:'customer_booking',booking_checkout_available:true,booking_session:session});\n      active=true;const id=++attempt;state('connecting');send('booking-voice-start');\n      connectionTimer=setTimeout(()=>{if(active&&id===attempt)finish(true);},20000);\n      // Start must stay in the trusted click handler for microphone permission.\n      Promise.resolve(api.start()).catch(()=>{if(active&&id===attempt)finish(true);});\n    }catch{if(active)finish(true);else{state('failed');send('booking-voice-unavailable');}}\n  });\n  const provider=document.createElement('script');\n  provider.id='dograh-widget';\n  provider.src=__PROVIDER_URL__;\n  provider.async=true;\n  const providerUnavailable=()=>{online=false;state('failed');button.disabled=false;send('booking-voice-unavailable');};\n  provider.addEventListener('error',providerUnavailable);\n  provider.addEventListener('load',()=>{\n    let tries=0;\n    const bind=()=>{\n      const w=window.DograhWidget;\n      if(!w||typeof w.start!=='function'||typeof w.end!=='function'||typeof w.setContext!=='function'||typeof w.onStatusChange!=='function'){\n        if(++tries<100)setTimeout(bind,100);else providerUnavailable();return;\n      }\n      api=w;online=true;state('idle');button.disabled=!session;\n      api.onStatusChange(status=>{\n        if(status==='connected'&&active){clearTimeout(connectionTimer);state('active');}\n        else if(status==='connecting'&&active)state('connecting');\n        else if(status==='failed')finish(true,false);\n        else if(status==='idle')finish(false,false);\n      });\n      if(typeof api.onCallEnd==='function')api.onCallEnd(()=>finish(false,false));\n      if(typeof api.onError==='function')api.onError(()=>finish(true));\n      send('booking-voice-ready');\n    };bind();\n  });\n  document.head.appendChild(provider);\n  window.addEventListener('pagehide',end);\n})();\n".replace('__PROVIDER_URL__', JSON.stringify(providerUrl));
  const hash = createHash('sha256').update(script).digest('base64');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Khushi</title><style>
  html,body{margin:0;background:transparent;overflow:hidden;width:100%;height:100%}
  body>*:not(#booking-voice-character){display:none!important}
  #booking-voice-character{position:absolute;inset:3px;display:grid;place-items:center;border:2px solid #ddd6fe;border-radius:50%;background:#4338ca;color:white;padding:0;cursor:pointer;touch-action:none;box-shadow:0 2px 7px #0005}
  #booking-voice-character[data-state=active]{background:#057a55;border-color:#86efac}
  #booking-voice-character[data-state=connecting]{background:#7c3aed}
  #booking-voice-character[data-state=failed]{background:#6b7280}
  #booking-voice-character:disabled{opacity:.65;cursor:wait}
  #booking-voice-character:focus-visible{outline:2px solid #f59e0b;outline-offset:-3px}
  .face{position:relative;display:block;width:36px;height:32px;background:white;border-radius:45%;box-shadow:inset 0 -2px 4px #ddd}
  .face::before,.face::after{content:'';position:absolute;top:9px;width:5px;height:7px;background:#312e81;border-radius:50%}
  .face::before{left:8px}.face::after{right:8px}
  .mouth{position:absolute;bottom:6px;left:13px;width:10px;height:4px;border-radius:50%;background:#4338ca}
  #booking-voice-character[data-state=active] .mouth,#booking-voice-character[data-state=connecting] .mouth{animation:talk 1s infinite alternate}
  @keyframes talk{to{height:10px;transform:translateY(2px)}}
  @media(prefers-reduced-motion:reduce){.mouth{animation:none!important}}
  </style></head><body><button id="booking-voice-character" type="button" aria-label="Talk to Khushi, start or end voice and safe booking guidance" aria-pressed="false" title="Loading booking assistant" disabled><span class="face" aria-hidden="true"><span class="mouth"></span></span></button><script>${script}</script></body></html>`;
  return {html,hash};
}


export function bookingVoiceFrame(request,providerUrl){
 const u=new URL(request.url);
 if(u.pathname!==BOOKING_VOICE_FRAME_PATH)return null;
 const deny=(status)=>new Response('Booking voice unavailable',{status,headers:{'Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"}});
 if(u.hostname!==HOST||u.protocol!=='https:'||u.port||u.search||!['GET','HEAD'].includes(request.method)||
  request.headers.get('Sec-Fetch-Dest')!=='iframe'||!['same-site','same-origin'].includes(request.headers.get('Sec-Fetch-Site')))return deny(404);
 const provider=bookingVoiceProvider(providerUrl);
 if(!provider)return deny(503);
 const {html,hash}=bookingFrameDocument(provider);
 return new Response(request.method==='HEAD'?null:html,{headers:{
  'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow',
  'Permissions-Policy':'microphone=(self "https://app.dograh.com"), autoplay=(self "https://app.dograh.com"), camera=(), geolocation=(), display-capture=(), payment=()',
  'Content-Security-Policy':["default-src 'none'","base-uri 'none'","form-action 'none'","object-src 'none'",`frame-ancestors ${PARENT}`,`script-src 'sha256-${hash}' https://app.dograh.com`,"script-src-attr 'none'","style-src 'unsafe-inline'","img-src data: blob:","media-src blob: data:","connect-src https://api.dograh.com wss://api.dograh.com","frame-src https://app.dograh.com","worker-src blob:"].join('; ')
 }});
}

