const PRIVATE_ROOT_QUERY_KEYS = [
  'app',
  'customer',
  'customer_ref',
  'owner',
  'admin',
  'staff',
  'passwordupdated',
  'error_code',
  'auth_code',
  'state',
  'session',
  'reset',
  'panel',
  'create',
  'module',
  'invite',
  'recovery',
  'auth',
  'token',
  'khushivoice',
];

const DOGRAH_PUBLIC_QUERY_KEYS = new Set([
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
  'gclid', 'fbclid', 'ref', 'source', 'campaign',
]);

function validSlug(value) {
  const slug = String(value || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/.test(slug) ? slug : '';
}

/**
 * Only the same-origin public root app/storefront documents can be framed.
 * All authenticated, account, invite, recovery and administration variants
 * stay unframeable, even when a public selector is also present.
 */
export function isFrameableRootRequest(rawUrl, method = 'GET') {
  if (!['GET', 'HEAD'].includes(String(method).toUpperCase())) return false;

  let url;
  try {
    url = rawUrl instanceof URL
      ? new URL(rawUrl.toString())
      : new URL(String(rawUrl || '/'), 'https://nexorasalon.online');
  } catch {
    return false;
  }

  if (url.pathname !== '/') return false;
  if ([...url.searchParams.keys()].some((key) => PRIVATE_ROOT_QUERY_KEYS.includes(key.toLowerCase()))) return false;

  const requestedSlug =
    url.searchParams.get('site') ||
    url.searchParams.get('s') ||
    url.searchParams.get('subdomain') ||
    '';
  return Boolean(validSlug(requestedSlug));
}

// The vendor script is allowed only on the public marketing home document.
// Dograh is enabled only on the canonical public homepage. Permit only known
// marketing attribution parameters; private/app/auth query keys stay blocked.
export function isDograhLandingRequest(rawUrl, hostname, method = 'GET', allowPublicTenant = false) {
  if (String(hostname).toLowerCase() !== 'nexorasalon.online') return false;
  if (!['GET', 'HEAD'].includes(String(method).toUpperCase())) return false;
  try {
    const url = rawUrl instanceof URL
      ? new URL(rawUrl.toString())
      : new URL(String(rawUrl || '/'), 'https://nexorasalon.online');
    const privateKeys = new Set(PRIVATE_ROOT_QUERY_KEYS);
    const publicMarketingPaths = new Set(['/', '/pricing', '/salon-os', '/about', '/salon-onboarding', '/salon-growth', '/partner-rewards', '/growth-partner-rewards', '/privacy']);
    const isPublicRoot = publicMarketingPaths.has(url.pathname.replace(/\/+$/, '') || '/');
    const isPublicTenant = allowPublicTenant && (url.pathname !== '/' || ['site', 's', 'subdomain'].some((key) => url.searchParams.has(key)));
    const hasOnlySafeQuery = [...url.searchParams.keys()].every((key) =>
      DOGRAH_PUBLIC_QUERY_KEYS.has(key.toLowerCase())
      || (isPublicTenant && ['path', 'site', 's', 'subdomain'].includes(key.toLowerCase()))
    );
    return url.origin === 'https://nexorasalon.online'
      && (isPublicRoot || isPublicTenant)
      && ![...url.searchParams.keys()].some((key) => privateKeys.has(key.toLowerCase()))
      && hasOnlySafeQuery;
  } catch {
    return false;
  }
}

/** Explicit first-party builder voice entry. No third-party delegation, tenant,
 * auth callback, customer route or ordinary private page is eligible. */
export function isKhushiBuilderVoiceRequest(rawUrl, hostname, method = 'GET') {
  if (!['GET','HEAD'].includes(String(method).toUpperCase())) return false;
  if (!['nexorasalon.online','localhost','127.0.0.1'].includes(String(hostname).toLowerCase())) return false;
  try {
    const url = rawUrl instanceof URL ? rawUrl : new URL(String(rawUrl||'/'), 'https://nexorasalon.online');
    return url.pathname==='/' && !url.hash && url.searchParams.get('khushiVoice')==='1'
      && [...url.searchParams.keys()].length===1;
  } catch { return false; }
}
/** Only the canonical app shell can delegate microphone to the isolated
 * Builder frame. No provider script or direct microphone privilege is granted. */
export function isBuilderVoiceFrameRequest(rawUrl,hostname,method='GET') {
  if(String(hostname).toLowerCase()!=='nexorasalon.online'||!['GET','HEAD'].includes(String(method).toUpperCase()))return false;
  try {
    const url=rawUrl instanceof URL?rawUrl:new URL(String(rawUrl||'/'),'https://nexorasalon.online');
    if(!['/','/login','/sign-in','/sign-up'].includes(url.pathname))return false;
    const deny=new Set(['site','s','subdomain','app','customer','customer_ref','admin','staff','invite','recovery','reset','auth_code','state','session','token','error_code','passwordupdated']);
    return ![...url.searchParams.keys()].some(k=>deny.has(k.toLowerCase()));
  }catch{return false;}
}
/** Public customer discovery only; never delegate microphone on account, checkout or tenant URLs. */
export function isBookingVoiceFrameRequest(rawUrl,hostname,method='GET') {
  if(String(hostname).toLowerCase()!=='nexorasalon.online'||!['GET','HEAD'].includes(String(method).toUpperCase()))return false;
  try {
    const url=rawUrl instanceof URL?rawUrl:new URL(String(rawUrl||'/'),'https://nexorasalon.online');
    if(url.pathname!=='/customer-app'||url.hash)return false;
    const keys=[...url.searchParams.keys()];
    if(new Set(keys).size!==keys.length||keys.some(k=>!['tab','voice_booking'].includes(k)))return false;
    return (!url.searchParams.has('tab')||url.searchParams.get('tab')==='explore')
      &&(!url.searchParams.has('voice_booking')||url.searchParams.get('voice_booking')==='1');
  }catch{return false;}
}
/** Permissions-Policy stays deny-by-default; delegation only to real embeds. */
export const PERMISSIONS_POLICY = [
  'accelerometer=()',
  'autoplay=(self "https://www.youtube.com" "https://player.vimeo.com")',
  'camera=()',
  'encrypted-media=(self "https://www.youtube.com" "https://player.vimeo.com")',
  'fullscreen=(self "https://www.youtube.com" "https://www.youtube-nocookie.com" "https://player.vimeo.com")',
  'geolocation=()',
  'gyroscope=()',
  'magnetometer=()',
  'microphone=()',
  'midi=()',
  'payment=(self "https://api.razorpay.com" "https://checkout.razorpay.com")',
  'picture-in-picture=(self "https://www.youtube.com" "https://player.vimeo.com")',
  'usb=()',
  'xr-spatial-tracking=()',
].join(', ');

export const HSTS_VALUE = 'max-age=63072000; includeSubDomains; preload';

/** Build the single enforced CSP. Same-origin framing is opt-in per request. */
export function contentSecurityPolicy(options = {}) {
  const allowSameOriginFraming = options.allowSameOriginFraming === true;
  const allowOpenAIRealtime = options.allowOpenAIRealtime === true;
  const allowSarvamRealtime = options.allowSarvamRealtime === true;
  const allowDograhWidget = options.allowDograhWidget === true;
  const allowHomepageVoiceFrame = allowDograhWidget && options.allowHomepageVoiceFrame === true;
  const allowBuilderVoiceFrame = options.allowBuilderVoiceFrame === true || options.allowBookingVoiceFrame === true;
  const allowOfflineSupabasePreview = options.allowOfflineSupabasePreview === true;
  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    allowSameOriginFraming ? "frame-ancestors 'self'" : "frame-ancestors 'none'",
    "form-action 'self' https://*.supabase.co https://*.razorpay.com",
    `script-src 'self' https://challenges.cloudflare.com https://checkout.razorpay.com https://unpkg.com/leaflet@1.9.4/dist/ https://connect.facebook.net https://www.clarity.ms https://*.clarity.ms https://c.bing.com https://embed.tawk.to https://cdn.jsdelivr.net/emojione/2.2.7/lib/js/emojione.min.js`,
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com/leaflet@1.9.4/dist/ https://embed.tawk.to/_s/v4/app/",
    "style-src-attr 'unsafe-inline'",
    "font-src 'self' data: https://fonts.gstatic.com https://unpkg.com/leaflet@1.9.4/dist/ https://embed.tawk.to/_s/v4/assets/fonts/",
    "img-src 'self' data: blob: https://*.supabase.co https://*.clarity.ms https://c.bing.com https://images.unsplash.com https://raw.githubusercontent.com https://*.pexels.com https://img.youtube.com https://i.ytimg.com https://*.fbcdn.net https://*.cdninstagram.com https://*.instagram.com https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://unpkg.com/leaflet@1.9.4/dist/ https://www.google.com https://maps.google.com https://*.tawk.to https://cdn.jsdelivr.net/emojione/assets/png/ https://tawk.link",
    "media-src 'self' data: blob: https://*.supabase.co https://*.fbcdn.net https://*.cdninstagram.com https://*.googlevideo.com https://www.youtube.com https://youtube.com https://player.vimeo.com https://*.vimeocdn.com",
    "frame-src 'self' https://challenges.cloudflare.com https://*.razorpay.com https://www.youtube.com https://www.youtube-nocookie.com https://www.facebook.com https://web.facebook.com https://staticxx.facebook.com https://www.instagram.com https://player.vimeo.com https://www.google.com https://maps.google.com https://www.openstreetmap.org https://*.tawk.to",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
  ];
  const scriptSrcIndex = directives.findIndex((directive) => directive.startsWith('script-src '));
  if (allowDograhWidget && scriptSrcIndex >= 0) directives[scriptSrcIndex] += ' https://app.dograh.com';
  const connectSrc = [
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.razorpay.com https://*.clarity.ms https://c.bing.com https://nominatim.openstreetmap.org https://images.unsplash.com https://raw.githubusercontent.com https://*.pexels.com https://img.youtube.com https://i.ytimg.com https://*.fbcdn.net https://*.cdninstagram.com https://www.clarity.ms https://*.clarity.ms https://*.tawk.to wss://*.tawk.to",
  ];
  if (allowOpenAIRealtime) connectSrc.push('https://api.openai.com');
  if (allowSarvamRealtime) connectSrc.push('wss://apps.sarvam.ai');
  if (allowDograhWidget) connectSrc.push('https://api.dograh.com', 'wss://api.dograh.com');
  // This reserved fixture host is used only by isolated browser previews. It is
  // omitted from the default and production policies.
  if (allowOfflineSupabasePreview) connectSrc.push('https://studioflow-preview.invalid');
  const frameSrcIndex = directives.findIndex((directive) => directive.startsWith('frame-src '));
  if (frameSrcIndex >= 0 && allowDograhWidget) directives[frameSrcIndex] += ' https://app.dograh.com';
  if (frameSrcIndex >= 0 && (allowHomepageVoiceFrame || allowBuilderVoiceFrame)) directives[frameSrcIndex] += ' https://www.nexorasalon.online';
  if (frameSrcIndex >= 0) directives.splice(frameSrcIndex, 0, connectSrc.join(' '));
  else directives.push(connectSrc.join(' '));
  if (options.upgradeInsecureRequests) directives.push('upgrade-insecure-requests');
  return directives.join('; ');
}

/** Header values enforced by Express and the Vercel root middleware. */
export function securityHeaders(options = {}) {
  const allowSameOriginFraming = options.allowSameOriginFraming === true;
  // A cross-origin frame inherits permission only when the parent itself is also allowed.
  // Retain default deny everywhere except the already-scoped Builder shell.
  const allowMicrophone = options.allowMicrophone === true || options.allowDograhWidget === true;
  return {
    'Strict-Transport-Security': HSTS_VALUE,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': allowSameOriginFraming ? 'SAMEORIGIN' : 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': options.allowDograhWidget === true
      ? PERMISSIONS_POLICY.replace('microphone=()', options.allowHomepageVoiceFrame === true ? 'microphone=(self "https://app.dograh.com" "https://www.nexorasalon.online")' : 'microphone=(self "https://app.dograh.com")').replace('autoplay=(self "https://www.youtube.com" "https://player.vimeo.com")', options.allowHomepageVoiceFrame === true ? 'autoplay=(self "https://www.youtube.com" "https://player.vimeo.com" "https://www.nexorasalon.online" "https://app.dograh.com")' : 'autoplay=(self "https://www.youtube.com" "https://player.vimeo.com")')
      : (options.allowBuilderVoiceFrame === true || options.allowBookingVoiceFrame === true) ? PERMISSIONS_POLICY.replace('microphone=()', 'microphone=(self "https://www.nexorasalon.online" "https://app.dograh.com")').replace('autoplay=(self "https://www.youtube.com" "https://player.vimeo.com")', 'autoplay=(self "https://www.youtube.com" "https://player.vimeo.com" "https://www.nexorasalon.online" "https://app.dograh.com")')
      : allowMicrophone ? PERMISSIONS_POLICY.replace('microphone=()', 'microphone=(self)') : PERMISSIONS_POLICY,
    'Content-Security-Policy': contentSecurityPolicy(options),
  };
}

