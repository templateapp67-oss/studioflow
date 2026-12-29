// Bounded public geocoding helper. The anon role can look up any address;
// results come from a database cache, and per-IP budget is claimed through
// the shared service-role rate-limit table before any geocoder call is made.
// Browser CORS is exact-origin (see _shared/browserCors.ts): a wildcard would
// let any website spend the geocoder quota for free, so unapproved browser
// origins are refused outright. Server-to-server callers send no Origin and
// keep working (CORS is a browser control, never an access check).
import { createClient } from 'npm:@supabase/supabase-js@2.117.3';
import { browserCorsHeaders, isAllowedBrowserOrigin } from '../_shared/browserCors.ts';

const CORS_ALLOW_HEADERS = 'authorization, x-client-info, apikey, content-type';
const IP_SALT = Deno.env.get('MAP_LOCATION_RATE_LIMIT_SALT') || '';
const MAX_BODY_BYTES = 32768;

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
    if (raw.length > MAX_BODY_BYTES) return null;
    try { return JSON.parse(raw) as Record<string, unknown>; } catch { return undefined; }
  });
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (!isAllowedBrowserOrigin(origin)) return json({ error: 'Origin not allowed' }, 403, origin);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: browserCorsHeaders(origin, CORS_ALLOW_HEADERS) });
  const key = req.headers.get('apikey') || '';
  const allowed = (Deno.env.get('SUPABASE_ANON_KEYS') || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!key || !allowed.includes(key)) return json({ error: 'Unauthorized' }, 401, origin);

  const body = await readBody(req);
  if (body === null) return json({ error: 'Request too large' }, 413, origin);
  if (body === undefined) return json({ error: 'Invalid JSON' }, 400, origin);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || '';
  const ipBucket = await bucket(ip);
  if (ip) {
    if (!ipBucket) return json({ error: 'Rate limiting is not configured' }, 503, origin);
    const { data: claimed, error } = await db.rpc('studioflow_edge_rate_limit_claim', { p_bucket: ipBucket, p_limit: 10, p_window_seconds: 60 });
    if (error || !claimed) return json({ error: 'Too many requests' }, error ? 503 : 429, origin);
  }

  const payload = await db.rpc('studioflow_map_claim', { p_title: body.title || '', p_address: body.address || '' });
  const jobs = (payload.data || []) as any[];
  for (const job of jobs) try {
    const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=' + encodeURIComponent(job.address);
    const res = await fetch(url, { headers: { 'User-Agent': 'StudioFlow/1.0' }, redirect: 'error', signal: AbortSignal.timeout(10000) });
    if (res.ok) { const hits = await res.json(); const hit = hits[0]; if (hit) await db.from('studioflow_map_cache').update({ lat: hit.lat, lng: hit.lon, resolved_at: new Date().toISOString() }).eq('id', job.id); }
  } catch { /* cache miss tolerated */ }

  return json({ ok: true, jobs }, 200, origin);
});
