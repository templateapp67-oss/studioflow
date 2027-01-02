import { createHash } from 'node:crypto';

export const HOME_VOICE_FRAME_PATH = '/_nexora/voice-frame';
export const BOOKING_VOICE_FRAME_PATH = '/_nexora/booking-voice-frame';
export const BUILDER_VOICE_FRAME_PATH = '/_nexora/builder-voice-frame';
const PARENT = 'https://nexorasalon.online';
const HOST = 'www.nexorasalon.online';
// Public embed identifier for Builder-only workflow 17203; never reuse the homepage workflow.
const BUILDER_PROVIDER_URL = 'https://app.dograh.com/embed/dograh-widget.js?token=emb_i-qEKudjrA_mUMGrpc0rp4y6gv9WgrjoHs43cqChK3c&environment=production&apiEndpoint=https://api.dograh.com';
// Public embed identifier for the dedicated Customer Booking workflow 17270.
const BOOKING_PROVIDER_URL = 'https://app.dograh.com/embed/dograh-widget.js?token=emb_EHdyBc99V0uwpRO-xot7LWjfnoXEvH9NWHrbKk7v1TA&environment=production&apiEndpoint=https://api.dograh.com';
function frameDocument(providerUrl) {
const script = `
(() => {
  const retry = document.getElementById('voice-retry');
  if (window.parent === window) { retry.textContent = 'Open NEXORA homepage'; return; }
  const ready = () => window.parent.postMessage('nexora-voice-frame-ready','https://nexorasalon.online');
  window.addEventListener('message',event=>{
    if(event.origin==='https://nexorasalon.online'&&event.source===window.parent&&event.data==='nexora-voice-frame-ping')ready();
  });
  ready();
  const provider = document.createElement('script');
  provider.id = 'dograh-widget';
  provider.src = ${JSON.stringify(providerUrl)};
  provider.async = true;
  const launchContext = {page_url:'https://nexorasalon.online/',booking_checkout_scope:'platform_information',booking_checkout_available:false};
  let started = false;
  const launch = () => {
    if (started) return;
    started=true;
    provider.setAttribute('data-dograh-context',JSON.stringify(launchContext));
    document.head.appendChild(provider);
    window.setTimeout(failed,12000);
  };
  let callActive = false;
  const usableLauncher = () => {
    const button = document.getElementById('dograh-widget-cta');
    if (!button || !window.DograhWidget) return false;
    const rect = button.getBoundingClientRect();
    const style = window.getComputedStyle(button);
    return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
  };
  const syncLauncher = () => {
    const hide = callActive || usableLauncher();
    if (retry.hidden !== hide) retry.hidden = hide;
  };
  const failed = () => {
    syncLauncher();
    if (retry.hidden) return;
    retry.disabled = false;
    retry.textContent = 'Voice unavailable · Retry';
  };
  // A vendor may insert a zero-size/hidden CTA before it is usable.
  // Keep the fallback visible until a real interactive launcher is ready.
  if (typeof MutationObserver === 'function') {
    const observer = new MutationObserver(syncLauncher);
    observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class','style','hidden']});
    window.addEventListener('pagehide',()=>observer.disconnect(),{once:true});
  }
  retry.addEventListener('click', () => window.location.reload());
  provider.addEventListener('error', failed);
  const resize = expanded => window.parent.postMessage(expanded ? 'nexora-voice-expanded' : 'nexora-voice-collapsed', 'https://nexorasalon.online');
  provider.addEventListener('load', () => {
    let attempts = 0;
    const bind = () => {
      const api = window.DograhWidget;
      if (!api) { if (++attempts < 50) setTimeout(bind, 100); return; }
      syncLauncher();
      if (typeof api.setContext === 'function') api.setContext(launchContext);
      if (typeof api.onStatusChange === 'function') api.onStatusChange(status => {
        callActive = status === 'connecting' || status === 'connected';
        syncLauncher();
        resize(callActive || status === 'failed');
      });
      if (typeof api.onCallEnd === 'function') api.onCallEnd(() => {callActive=false;syncLauncher();resize(false);});
      if (typeof api.onError === 'function') api.onError(() => {callActive=false;syncLauncher();resize(true);});
      // Closing the booking panel or leaving the page must not keep a call open.
      window.addEventListener('pagehide',()=>{
        if (callActive && typeof api.end === 'function') {
          callActive=false;
          try { Promise.resolve(api.end()).catch(()=>{}); } catch {}
        }
      },{once:true});
    };
    bind();
  });
  document.addEventListener('click', event => {
    if (event.target instanceof Element && event.target.closest('#dograh-widget-cta')) resize(true);
  }, true);
  launch();
})();
`;
const hash = createHash('sha256').update(script).digest('base64');
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NEXORA voice guide</title><style>
html,body{margin:0;background:transparent;overflow:hidden;color-scheme:light}
#voice-retry{position:fixed;right:22px;bottom:20px;min-height:44px;padding:0 16px;border:0;border-radius:999px;background:#047857;color:white;font:600 13px system-ui,sans-serif}
#voice-retry:disabled{opacity:.8}
#voice-retry[hidden]{display:none!important}
</style></head><body><button id="voice-retry" type="button" disabled>Loading voice…</button><script>${script}</script></body></html>`;
return {html,hash};
}

function builderFrameDocument(providerUrl, booking = false) {
  const script = "\n(() => {\n  const button=document.getElementById('khushi-character');\n  const host='https://nexorasalon.online';\n  const booking=__BOOKING__;\n  let launchContext=null;\n  if(window.parent===window)return;\n  let api=null, session='', active=false, online=false, drag=null, moved=false, attempt=0, connectionTimer, providerTimer, audioTimer;\n  const send=(type,extra={})=>window.parent.postMessage({type,...extra},host);\n  const failureLabels={view:booking?'Safe booking view unavailable':'Builder screen connection failed',microphone:'Microphone unavailable',playback:'Audio playback unavailable',noAudio:'No incoming voice audio',provider:'Voice connection failed',timeout:'Voice connection timed out',loading:'Voice service could not load'};\n  const errorReason=error=>{\n    // Dograh wraps getUserMedia failures in a plain Error with safe human copy.\n    const message=typeof error?.message==='string'?error.message:'';\n    return ['NotAllowedError','NotFoundError','NotReadableError','SecurityError','PermissionDeniedError','DevicesNotFoundError','TrackStartError'].includes(error?.name)||\n      /^(?:Microphone permission denied\\.|No microphone found\\.|Microphone is already in use by another application\\.|Could not acquire media\\b)/i.test(message)?'microphone':'provider';\n  };\n  const state=(value,reason='provider')=>{\n    button.dataset.state=value;\n    button.setAttribute('aria-pressed',String(value==='active'||value==='connecting'));\n    if(value==='failed')button.dataset.failure=reason;else delete button.dataset.failure;\n    if(value!=='active')delete button.dataset.audioPlaying;\n    button.title=value==='failed'?(failureLabels[reason]||failureLabels.provider)+'. Tap to retry.':value==='active'?'End Khushi call':value==='connecting'?'Connecting Khushi voice…':(booking?'Talk to Khushi · public booking guidance only':'Talk to Khushi · approved NEXORA Builder view only');\n  };\n  const finish=(failed=false, stopProvider=true, reason='provider')=>{\n    if(!active)return;\n    active=false;attempt++;clearTimeout(connectionTimer);clearTimeout(audioTimer);if(!booking){session='';button.disabled=true;}else button.disabled=false;\n    if(stopProvider){try{Promise.resolve(api?.end()).catch(()=>{});}catch{}}\n    state(failed?'failed':'idle',reason);send('khushi-stop');\n    if(failed)send('khushi-unavailable',{reason});\n  };\n  const end=()=>finish();\n  // Monitor only the provider-owned playback element, never microphone data or\n  // audio samples. A connected transport alone is not evidence of playback.\n  const remoteAudio=()=>document.getElementById('dograh-widget-audio');\n  let playbackElement=null, playbackStream=null, attempts=0, pending=false, missingTicks=0;\n  const hasRemoteTrack=audio=>Boolean(audio?.srcObject&&\n    typeof audio.srcObject.getAudioTracks==='function'&&\n    audio.srcObject.getAudioTracks().some(track=>track.readyState==='live'&&track.enabled!==false&&!track.muted));\n  const canPlay=audio=>hasRemoteTrack(audio)&&!audio.paused&&!audio.muted&&audio.volume>0&&audio.readyState>=2;\n  const ensurePlayback=()=>{\n    if(!active||button.dataset.state!=='active')return;\n    const audio=remoteAudio();\n    if(audio!==playbackElement||audio?.srcObject!==playbackStream){\n      playbackElement=audio;playbackStream=audio?.srcObject;attempts=0;pending=false;\n      // Headless Builder has no mute/volume control. Recover provider playback\n      // defaults for the explicitly started call, not any page-wide media.\n      if(audio){audio.muted=false;if(audio.volume===0)audio.volume=1;}\n    }\n    if(canPlay(audio)){button.dataset.audioPlaying='true';attempts=0;missingTicks=0;return;}\n    delete button.dataset.audioPlaying;\n    if(!hasRemoteTrack(audio)||pending||attempts>=3||typeof audio.play!=='function')return;\n    if(audio.muted)audio.muted=false;\n    if(audio.volume===0)audio.volume=1;\n    if(canPlay(audio)){button.dataset.audioPlaying='true';attempts=0;missingTicks=0;return;}\n    const id=attempt,stream=playbackStream;\n    attempts++;pending=true;\n    Promise.resolve().then(()=>{\n      if(active&&id===attempt&&audio===remoteAudio()&&stream===audio.srcObject&&audio.paused)return audio.play();\n    }).catch(error=>{\n      if(active&&id===attempt&&audio===remoteAudio()&&stream===audio.srcObject&&error?.name==='NotAllowedError')finish(true,true,'playback');\n    }).finally(()=>{\n      if(active&&id===attempt&&audio===playbackElement&&stream===playbackStream)pending=false;\n    });\n  };\n  const monitorAudio=()=>{\n    clearTimeout(audioTimer);\n    if(!active||button.dataset.state!=='active')return;\n    ensurePlayback();\n    if(!button.dataset.audioPlaying&&++missingTicks>=24){\n      const audio=remoteAudio();finish(true,true,hasRemoteTrack(audio)&&audio.readyState>=2?'playback':'noAudio');return;\n    }\n    audioTimer=setTimeout(monitorAudio,500);\n  };\n  for(const eventName of ['loadedmetadata','playing','pause','volumechange','emptied']){\n    document.addEventListener(eventName,event=>{if(event.target===remoteAudio())ensurePlayback();},true);\n  }\n  const ready=()=>window.parent.postMessage('nexora-voice-frame-ready',host);\n  window.addEventListener('message', e=>{\n    if(e.origin!==host||e.source!==window.parent||!e.data)return;\n    if(e.data==='nexora-voice-frame-ping'){ready();return;}\n    if(booking&&e.data.type==='nexora-booking-session'&&!launchContext&&/^[a-f0-9]{64}$/.test(e.data.session)&&(e.data.tab==='home'||e.data.tab==='explore')){\n      const data=e.data;session=data.session;\n      launchContext={page_url:data.tab==='explore'?'https://nexorasalon.online/customer-app?tab=explore':'https://nexorasalon.online/customer-app',booking_checkout_scope:'booking_directory',booking_checkout_available:false,booking_session:data.session};\n      loadProvider();\n    }\n    if(!booking&&e.data.type==='khushi-session' && /^[a-f0-9]{64}$/.test(e.data.session) && !active){\n      session=e.data.session;button.disabled=!online&&button.dataset.state!=='failed';\n    }\n    if(e.data.type==='khushi-end')finish(e.data.failed===true,true,'view');\n  });\n  ready();\n  button.addEventListener('pointerdown',e=>{if(e.button!==0)return;drag={x:e.screenX,y:e.screenY};moved=false;button.setPointerCapture(e.pointerId);});\n  button.addEventListener('pointermove',e=>{\n    if(!drag)return;\n    const dx=e.screenX-drag.x,dy=e.screenY-drag.y;\n    if(Math.hypot(dx,dy)>4)moved=true;\n    if(moved){send('khushi-drag',{dx,dy});drag={x:e.screenX,y:e.screenY};}\n  });\n  button.addEventListener('pointerup',()=>{drag=null;});\n  button.addEventListener('pointercancel',()=>{drag=null;moved=true;});\n  button.addEventListener('click',()=>{\n    if(moved){moved=false;return;}\n    if(active){end();return;}\n    if(!online){window.location.reload();return;}\n    if(!session)return;\n    try{\n      // setContext is intentionally called before start, not mid-call.\n      api.setContext(booking?launchContext:{booking_checkout_scope:'builder_live',booking_checkout_available:false,builder_session:session});\n      active=true;const id=++attempt;playbackElement=null;playbackStream=null;attempts=0;pending=false;missingTicks=0;state('connecting');send('khushi-start');\n      connectionTimer=setTimeout(()=>{if(active&&id===attempt)finish(true,true,'timeout');},20000);\n      // Start must stay in the trusted click handler for microphone permission.\n      Promise.resolve(api.start()).catch(error=>{if(active&&id===attempt)finish(true,true,errorReason(error));});\n    }catch(error){const reason=errorReason(error);if(active)finish(true,true,reason);else{state('failed',reason);send('khushi-unavailable',{reason});}}\n  });\n  const provider=document.createElement('script');\n  provider.id='dograh-widget';\n  provider.src=__PROVIDER_URL__;\n  provider.async=true;\n  const providerUnavailable=()=>{clearTimeout(providerTimer);if(online)return;state('failed','loading');button.disabled=false;send('khushi-unavailable',{reason:'loading'});};\n  provider.addEventListener('error',providerUnavailable);\n  provider.addEventListener('load',()=>{\n    clearTimeout(providerTimer);\n    let tries=0;\n    const bind=()=>{\n      const w=window.DograhWidget;\n      if(!w||typeof w.start!=='function'||typeof w.end!=='function'||typeof w.setContext!=='function'||typeof w.onStatusChange!=='function'){\n        if(++tries<100)setTimeout(bind,100);else providerUnavailable();return;\n      }\n      api=w;online=true;state('idle');button.disabled=!session;\n      api.onStatusChange((status,_text,subtext)=>{\n        if(status==='connected'&&active){clearTimeout(connectionTimer);state('active');monitorAudio();}\n        else if(status==='connecting'&&active)state('connecting');\n        else if(status==='failed')finish(true,true,errorReason({message:subtext}));\n        else if(status==='idle')finish(false,false);\n      });\n      if(typeof api.onCallEnd==='function')api.onCallEnd(()=>finish(false,false));\n      if(typeof api.onError==='function')api.onError(error=>{if(active)finish(true,true,errorReason(error));else if(button.dataset.state==='failed'&&button.dataset.failure==='provider'&&errorReason(error)==='microphone'){state('failed','microphone');send('khushi-unavailable',{reason:'microphone'});}});\n      send('khushi-ready');\n    };bind();\n  });\n  const loadProvider=()=>{\n    if(booking)provider.setAttribute('data-dograh-context',JSON.stringify(launchContext));\n    clearTimeout(providerTimer);providerTimer=setTimeout(providerUnavailable,15000);\n    document.head.appendChild(provider);\n  };\n  if(booking){\n    window.parent.postMessage('nexora-booking-ready',host);\n    providerTimer=setTimeout(()=>{if(!launchContext){state('failed','view');button.disabled=false;}},12000);\n  }else loadProvider();\n  window.addEventListener('pagehide',()=>{clearTimeout(providerTimer);end();});\n})();\n".replace('__PROVIDER_URL__', JSON.stringify(providerUrl)).replace('__BOOKING__', JSON.stringify(booking));
  const hash = createHash('sha256').update(script).digest('base64');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Khushi</title><style>
  html,body{margin:0;background:transparent;overflow:hidden;width:100%;height:100%}
  body>*:not(#khushi-character){display:none!important}
  #khushi-character{position:absolute;inset:3px;display:grid;place-items:center;border:2px solid #ddd6fe;border-radius:50%;background:#4338ca;color:white;padding:0;cursor:pointer;touch-action:none;box-shadow:0 2px 7px #0005}
  #khushi-character[data-state=active]{background:#057a55;border-color:#86efac}
  #khushi-character[data-state=connecting]{background:#7c3aed}
  #khushi-character[data-state=failed]{background:#6b7280}
  #khushi-character:disabled{opacity:.65;cursor:wait}
  #khushi-character:focus-visible{outline:2px solid #f59e0b;outline-offset:-3px}
  .face{position:relative;display:block;width:36px;height:32px;background:white;border-radius:45%;box-shadow:inset 0 -2px 4px #ddd}
  .face::before,.face::after{content:'';position:absolute;top:9px;width:5px;height:7px;background:#312e81;border-radius:50%}
  .face::before{left:8px}.face::after{right:8px}
  .mouth{position:absolute;bottom:6px;left:13px;width:10px;height:4px;border-radius:50%;background:#4338ca}
  #khushi-character[data-state=active][data-audio-playing=true] .mouth{animation:talk 1s infinite alternate}
  @keyframes talk{to{height:10px;transform:translateY(2px)}}
  @media(prefers-reduced-motion:reduce){.mouth{animation:none!important}}
  </style></head><body><button id="khushi-character" type="button" aria-label="${booking ? 'Talk to Khushi, start or end voice and safe public booking guidance' : 'Talk to Khushi, start or end voice and safe Builder sharing'}" aria-pressed="false" title="Loading Khushi" disabled><span class="face" aria-hidden="true"><span class="mouth"></span></span></button><script>${script}</script></body></html>`;
  return {html,hash};
}

/** Only this exact HTTPS document bypasses the canonical redirect. No app shell,
 * account storage, API requests, user data or parent DOM enters this frame. */
export function homepageVoiceFrame(request, readLoader) {
  const u = new URL(request.url);
  const builder = u.pathname === BUILDER_VOICE_FRAME_PATH;
  const booking = u.pathname === BOOKING_VOICE_FRAME_PATH;
  if (u.hostname !== HOST || (!builder && !booking && u.pathname !== HOME_VOICE_FRAME_PATH)) return null;
  const dest=request.headers.get('Sec-Fetch-Dest');
  const site=request.headers.get('Sec-Fetch-Site');
  // Some mobile WebViews omit Fetch Metadata. Only allow missing (not explicitly
  // hostile) metadata with the exact origin-only referrer. CSP frame-ancestors
  // and the child's origin/source handshake still enforce isolation.
  const metadataAllowed=dest==='iframe'&&['same-site','same-origin'].includes(site);
  const legacyAllowed=(dest===null||site===null)
    &&(dest===null||dest==='iframe')&&(site===null||['same-site','same-origin'].includes(site))
    &&request.headers.get('Referer')===PARENT+'/';
  if (u.protocol !== 'https:' || u.port || u.search || !['GET','HEAD'].includes(request.method)
      || !(metadataAllowed||legacyAllowed)) {
    return new Response('Voice frame is available on NEXORA homepage only.', {status:404,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"}});
  }
  return Promise.resolve().then(async () => {
    // Each voice surface has its own workflow; booking waits for an approved read capability.
    const providerUrl = builder ? BUILDER_PROVIDER_URL : booking ? BOOKING_PROVIDER_URL : (await readLoader()).match(/widgetScript\.src = '([^']+)'/)?.[1];
    const provider = new URL(providerUrl || 'about:blank');
    if (provider.origin !== 'https://app.dograh.com' || provider.pathname !== '/embed/dograh-widget.js'
        || !/^emb_[A-Za-z0-9_-]+$/.test(provider.searchParams.get('token') || '')
        || provider.searchParams.get('environment') !== 'production'
        || provider.searchParams.get('apiEndpoint') !== 'https://api.dograh.com'
        || [...provider.searchParams.keys()].length !== 3) throw Error('Invalid public embed configuration');
    const {html,hash} = builder || booking ? builderFrameDocument(provider.href, booking) : frameDocument(provider.href);
    return new Response(request.method === 'HEAD' ? null : html, {headers:{
    'Content-Type':'text/html; charset=utf-8',
    'Cache-Control':'no-store',
    'Referrer-Policy':'no-referrer',
    'X-Content-Type-Options':'nosniff',
    'X-Robots-Tag':'noindex, nofollow',
    'Permissions-Policy':'microphone=(self "https://app.dograh.com"), autoplay=(self "https://app.dograh.com"), camera=(), geolocation=(), display-capture=(), payment=()',
    'Content-Security-Policy':[
      "default-src 'none'", "base-uri 'none'", "form-action 'none'", "object-src 'none'",
      `frame-ancestors ${PARENT}`, `script-src 'sha256-${hash}' https://app.dograh.com`,
      "script-src-attr 'none'", "style-src 'unsafe-inline'", "img-src data: blob:",
      "media-src blob: data:", "connect-src https://api.dograh.com wss://api.dograh.com",
      "frame-src https://app.dograh.com", "worker-src blob:",
    ].join('; ')
    }});
  }).catch(() => new Response('Voice configuration unavailable', {status:503,headers:{'Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"}}));
}


