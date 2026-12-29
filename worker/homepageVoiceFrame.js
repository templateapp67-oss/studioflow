import { createHash } from 'node:crypto';

export const HOME_VOICE_FRAME_PATH = '/_nexora/voice-frame';
const PARENT = 'https://nexorasalon.online';
const HOST = 'www.nexorasalon.online';
function frameDocument(providerUrl) {
const script = `
(() => {
  const retry = document.getElementById('voice-retry');
  if (window.parent === window) { retry.textContent = 'Open NEXORA homepage'; return; }
  const provider = document.createElement('script');
  provider.id = 'dograh-widget';
  provider.src = ${JSON.stringify(providerUrl)};
  provider.async = true;
  provider.setAttribute('data-dograh-context', JSON.stringify({
    page_url: 'https://nexorasalon.online/',
    booking_checkout_scope: 'platform_information',
    booking_checkout_available: false
  }));
  const failed = () => {
    if (document.getElementById('dograh-widget-cta')) return;
    retry.disabled = false;
    retry.textContent = 'Voice unavailable · Retry';
  };
  retry.addEventListener('click', () => window.location.reload());
  provider.addEventListener('error', failed);
  const resize = expanded => window.parent.postMessage(expanded ? 'nexora-voice-expanded' : 'nexora-voice-collapsed', 'https://nexorasalon.online');
  provider.addEventListener('load', () => {
    let attempts = 0;
    const bind = () => {
      const api = window.DograhWidget;
      if (!api) { if (++attempts < 50) setTimeout(bind, 100); return; }
      if (typeof api.setContext === 'function') api.setContext({booking_checkout_scope:'platform_information',booking_checkout_available:false});
      if (typeof api.onStatusChange === 'function') api.onStatusChange(status => resize(status === 'connecting' || status === 'connected' || status === 'failed'));
      if (typeof api.onCallEnd === 'function') api.onCallEnd(() => resize(false));
      if (typeof api.onError === 'function') api.onError(() => resize(true));
    };
    bind();
  });
  document.addEventListener('click', event => {
    if (event.target instanceof Element && event.target.closest('#dograh-widget-cta')) resize(true);
  }, true);
  document.head.appendChild(provider);
  window.setTimeout(failed, 12000);
})();
`;
const hash = createHash('sha256').update(script).digest('base64');
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NEXORA voice guide</title><style>
html,body{margin:0;background:transparent;overflow:hidden;color-scheme:light}
#voice-retry{position:fixed;right:22px;bottom:20px;min-height:44px;padding:0 16px;border:0;border-radius:999px;background:#047857;color:white;font:600 13px system-ui,sans-serif}
#voice-retry:disabled{opacity:.8}
body:has(#dograh-widget-cta) #voice-retry{display:none!important}
</style></head><body><button id="voice-retry" type="button" disabled>Loading voice…</button><script>${script}</script></body></html>`;
return {html,hash};
}

/** Only this exact HTTPS document bypasses the canonical redirect. No app shell,
 * account storage, API requests, user data or parent DOM enters this frame. */
export function homepageVoiceFrame(request, readLoader) {
  const u = new URL(request.url);
  if (u.hostname !== HOST || u.pathname !== HOME_VOICE_FRAME_PATH) return null;
  if (u.protocol !== 'https:' || u.port || u.search || !['GET','HEAD'].includes(request.method)
      || request.headers.get('Sec-Fetch-Dest') !== 'iframe'
      // An iframe reloading itself (Retry) sends same-origin, not same-site.
      // frame-ancestors still restricts embedding to the exact apex origin.
      || !['same-site','same-origin'].includes(request.headers.get('Sec-Fetch-Site'))) {
    return new Response('Voice frame is available on NEXORA homepage only.', {status:404,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"}});
  }
  return Promise.resolve().then(readLoader).then(source => {
    // Resolve the original public embed URL from the deployed static loader.
    const providerUrl = source.match(/widgetScript\.src = '([^']+)'/)?.[1];
    const provider = new URL(providerUrl || 'about:blank');
    if (provider.origin !== 'https://app.dograh.com' || provider.pathname !== '/embed/dograh-widget.js'
        || !/^emb_[A-Za-z0-9_-]+$/.test(provider.searchParams.get('token') || '')
        || provider.searchParams.get('environment') !== 'production'
        || provider.searchParams.get('apiEndpoint') !== 'https://api.dograh.com'
        || [...provider.searchParams.keys()].length !== 3) throw Error('Invalid public embed configuration');
    const {html,hash} = frameDocument(provider.href);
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

