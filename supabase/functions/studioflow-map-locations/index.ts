// Public map lookup: only server-approved salon/template sources. No client-supplied address is sent upstream.
import { createClient } from 'npm:@supabase/supabase-js@2.117.3';
import { browserCorsHeaders, isAllowedBrowserOrigin } from '../_shared/browserCors.ts';

const CORS_ALLOW_HEADERS = 'authorization, x-client-info, apikey, content-type';
const IP_SALT = Deno.env.get('MAP_LOCATION_RATE_LIMIT_SALT') || '';
const MAX_BODY_BYTES = 32768;
const publicKey='sb_publishable_Xck8H8PcTCCnEwkvBfiSLw_c973vJkH';

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function bucket(ip: string) {
  if (!IP_SALT) return null;
  return 'map-locations-ip:' + (await sha256Hex(IP_SALT + ':' + ip));
}

function json(body: unknown, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify(body), { status, headers: { ...browserCorsHeaders(origin, CORS_ALLOW_HEADERS), 'Cache-Control': 'no-store', 'Content-Type': 'application/json' } });
}

function readBody(req: Request) {
  if (Number(req.headers.get('content-length') || 0) > MAX_BODY_BYTES) return null;
  return req.text().then((raw) => {
    if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return null;
    try { return JSON.parse(raw) as Record<string, unknown>; } catch { return undefined; }
  });
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (!isAllowedBrowserOrigin(origin)) return json({ error: 'Origin not allowed' }, 403, origin);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: browserCorsHeaders(origin, CORS_ALLOW_HEADERS) });
  if (req.method !== 'POST') return json({ error: 'POST required' }, 405, origin);
  const apiKey = req.headers.get('apikey') || '';
  const allowed = [publicKey, Deno.env.get('SUPABASE_ANON_KEY'), ...(Deno.env.get('SUPABASE_ANON_KEYS') || '').split(',')].filter(Boolean).map((s) => s!.trim());
  if (!apiKey || !allowed.includes(apiKey)) return json({ error: 'Unauthorized' }, 401, origin);
  try {
    const body = await readBody(req);
    if (body === null) return json({ error: 'Request too large' }, 413, origin);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Invalid JSON' }, 400, origin);
    const { kind, key } = body;
    if ((kind !== 'salon' && kind !== 'template') || typeof key !== 'string' || !/^[a-z0-9_-]{2,100}$/.test(key)) return json({ error: 'Invalid map source' }, 400, origin);
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
    const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || '';
    const ipBucket = await bucket(ip);
    if (ip) {
      if (!ipBucket) return json({ error: 'Rate limiting is not configured' }, 503, origin);
      const { data: claimed, error } = await db.rpc('studioflow_edge_rate_limit_claim', { p_bucket: ipBucket, p_limit: 10, p_window_seconds: 60 });
      if (error || !claimed) return json({ error: 'Too many requests' }, error ? 503 : 429, origin);
    }
    const { data: claim, error } = await db.rpc('studioflow_map_claim', { p_kind: kind, p_key: key });
    if (error || !claim || typeof claim !== 'object') return json({ error: 'Map location lookup is temporarily unavailable.' }, 503, origin);
    if (claim.status !== 'lookup') {
      if (!['ready', 'busy', 'missing', 'unavailable'].includes(claim.status)) return json({ error: 'Map lookup temporarily unavailable.' }, 503, origin);
      // Never return a claim token or server-side query.
      return json(claim.status === 'ready' ? { status: 'ready', latitude: claim.latitude, longitude: claim.longitude, displayName: claim.displayName, accuracy: claim.accuracy } : { status: claim.status, ...(claim.status === 'busy' ? { retryAfterMs: claim.retryAfterMs || 1500 } : {}) }, 200, origin);
    }
    if (typeof claim.query !== 'string' || !claim.query.trim() || typeof claim.token !== 'string') return json({ error: 'Map lookup temporarily unavailable.' }, 503, origin);
    let item: Record<string, unknown> | undefined;
    try {
      const url = new URL('https://nominatim.openstreetmap.org/search');
      url.search = new URLSearchParams({ format: 'jsonv2', limit: '1', countrycodes: 'in', q: claim.query }).toString();
      const response = await fetch(url, { headers: { 'User-Agent': 'StudioFlowMaps/1.0 (https://nexorasalon.online)', 'Accept-Language': 'en', 'Referer': 'https://nexorasalon.online/' }, redirect: 'error', signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error('Geocoder temporarily unavailable');
      const hits = await response.json();
      if (!Array.isArray(hits)) throw new Error('Invalid geocoder response');
      item = hits[0];
    } catch {
      return json({ error: 'Address lookup temporarily unavailable. Retry shortly.' }, 503, origin);
    }
    const lat = typeof item?.lat === 'string' && item.lat.trim() ? Number(item.lat) : NaN;
    const lon = typeof item?.lon === 'string' && item.lon.trim() ? Number(item.lon) : NaN;
    const valid = Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 85 && Math.abs(lon) <= 180;
    const displayName = valid && typeof item?.display_name === 'string' ? item.display_name.slice(0, 1000) : '';
    const { data: saved, error: saveError } = await db.rpc('studioflow_map_complete', { p_kind: kind, p_key: key, p_token: claim.token, p_lat: valid ? lat : null, p_lon: valid ? lon : null, p_display: displayName });
    if (saveError) return json({ error: 'Map location lookup is temporarily unavailable.' }, 503, origin);
    if (!saved) return json({ status: 'busy', retryAfterMs: 1500 }, 200, origin);
    return json(valid ? { status: 'ready', latitude: lat, longitude: lon, displayName, accuracy: claim.accuracy } : { status: 'unavailable' }, 200, origin);
  } catch {
    return json({ error: 'Map location lookup is temporarily unavailable.' }, 503, origin);
  }
});
