// Public map-location lookup with exact-origin CORS and bounded, server-side geocoding.
// Cache state is held only in studioflow_maps_private.locations; no public cache table is used.
import { createClient } from 'npm:@supabase/supabase-js@2.117.3';
import { browserCorsHeaders, isAllowedBrowserOrigin } from '../_shared/browserCors.ts';

const MAX_BODY_BYTES = 32768;
const CORS_ALLOW_HEADERS = 'authorization, x-client-info, apikey, content-type';
// Existing canonical public client key; not a server-side secret.
const publicKey='sb_publishable_Xck8H8PcTCCnEwkvBfiSLw_c973vJkH';

function env(name: string): string {
  return (Deno.env.get(name) || '').trim();
}

function envKeyValues(name: string): string[] {
  const raw = env(name);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) return parsed.filter((value): value is string => typeof value === 'string' && value.length > 0);
    if (parsed && typeof parsed === 'object') {
      const values = parsed as Record<string, unknown>;
      if (typeof values.default === 'string' && values.default) return [values.default];
      return Object.values(values).filter((value): value is string => typeof value === 'string' && value.length > 0);
    }
  } catch {
    // Legacy comma-separated environment values are supported below.
  }
  return raw.split(',').map((value) => value.trim()).filter(Boolean);
}

function serviceRoleKey(): string {
  return env('SUPABASE_SERVICE_ROLE_KEY') || envKeyValues('SUPABASE_SECRET_KEYS')[0] || '';
}

function allowedPublicKeys(): Set<string> {
  return new Set([
    publicKey,
    env('SUPABASE_ANON_KEY'),
    ...envKeyValues('SUPABASE_ANON_KEYS'),
    ...envKeyValues('SUPABASE_PUBLISHABLE_KEYS'),
  ].filter(Boolean));
}

function json(body: unknown, status = 200, origin: string | null = null, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...browserCorsHeaders(origin, CORS_ALLOW_HEADERS, 'POST, OPTIONS'),
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json',
      ...extra,
    },
  });
}

type BodyRead = Record<string, unknown> | null | undefined;

// null = too large; undefined = malformed/missing JSON; object = accepted body.
async function readBoundedBody(req: Request): Promise<BodyRead> {
  const declaredLength = Number(req.headers.get('content-length') || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) return null;
  if (!req.body) return undefined;

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return undefined;
  } finally {
    try { reader.releaseLock(); } catch { /* stream may already be closed */ }
  }

  try {
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
    return parsed as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

function clientAddress(req: Request): string {
  return (
    req.headers.get('cf-connecting-ip')?.trim()
    || req.headers.get('x-real-ip')?.trim()
    || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim()
  );
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function rateLimitBucket(ip: string, salt: string): Promise<string> {
  return 'map-locations-ip:' + await sha256Hex(salt + ':' + ip);
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin');
  if (!isAllowedBrowserOrigin(origin)) return json({ error: 'Origin not allowed' }, 403, origin);
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: browserCorsHeaders(origin, CORS_ALLOW_HEADERS, 'POST, OPTIONS'),
    });
  }
  if (req.method !== 'POST') {
    return json({ error: 'POST required' }, 405, origin, { Allow: 'POST, OPTIONS' });
  }

  const requestKey = req.headers.get('apikey') || '';
  if (!requestKey || !allowedPublicKeys().has(requestKey)) {
    return json({ error: 'Unauthorized' }, 401, origin);
  }

  const body = await readBoundedBody(req);
  if (body === null) return json({ error: 'Request too large' }, 413, origin);
  if (body === undefined) return json({ error: 'Invalid JSON' }, 400, origin);

  const kind = body.kind;
  const key = body.key;
  if ((kind !== 'salon' && kind !== 'template')
      || typeof key !== 'string'
      || !/^[a-z0-9_-]{2,100}$/.test(key)) {
    return json({ error: 'Invalid map source' }, 400, origin);
  }

  try {
  const supabaseUrl = env('SUPABASE_URL');
  const serviceKey = serviceRoleKey();
  if (!supabaseUrl || !serviceKey) {
    return json({ error: 'Map lookup is not configured' }, 503, origin);
  }

  const db = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Explicit salt takes priority. The server-only service-role secret is the
  // fallback so this endpoint remains rate-limited without a separate salt secret.
  const salt = env('MAP_LOCATION_RATE_LIMIT_SALT') || serviceKey;
  const ip = clientAddress(req);
  if (ip) {
    const bucket = await rateLimitBucket(ip, salt);
    const { data: limit, error: limitError } = await db.rpc('studioflow_edge_rate_limit_claim', {
      p_bucket_key: bucket,
      p_window_seconds: 60,
      p_max_attempts: 10,
    });
    if (limitError || !limit || typeof limit.allowed !== 'boolean') {
      return json({ error: 'Rate limiting is unavailable' }, 503, origin);
    }
    if (!limit.allowed) {
      const retrySeconds = Math.max(1, Math.min(600, Number(limit.retryAfterSeconds) || 60));
      return json(
        { error: 'Too many requests' },
        429,
        origin,
        { 'Retry-After': String(retrySeconds), 'Access-Control-Expose-Headers': 'Retry-After' },
      );
    }
  }

    // The deployed RPC derives the address from the published salon/template row
    // and claims a short-lived row in studioflow_maps_private.locations.
    const { data: claim, error: claimError } = await db.rpc('studioflow_map_claim', {
      p_kind: kind,
      p_key: key,
    });
    if (claimError) throw claimError;
    if (!claim || typeof claim.status !== 'string') throw new Error('Invalid map claim response');
    if (claim.status !== 'lookup') {
      // Never expose internal claim tokens, queries, or unrecognised statuses.
      if (claim.status === 'ready') {
        const { latitude, longitude, displayName, accuracy } = claim;
        if (typeof latitude !== 'number' || typeof longitude !== 'number'
          || !Number.isFinite(latitude) || !Number.isFinite(longitude)
          || Math.abs(latitude) > 85 || Math.abs(longitude) > 180) {
          return json({ error: 'Map location lookup is temporarily unavailable.' }, 503, origin);
        }
        return json({ status: 'ready', latitude, longitude,
          ...(typeof displayName === 'string' ? { displayName: displayName.slice(0, 1000) } : {}),
          ...(typeof accuracy === 'string' ? { accuracy } : {}) }, 200, origin);
      }
      if (claim.status === 'busy') return json({ status: 'busy', retryAfterMs: claim.retryAfterMs || 1500 }, 200, origin);
      if (claim.status === 'missing' || claim.status === 'unavailable') return json({ status: claim.status }, 200, origin);
      return json({ error: 'Map location lookup is temporarily unavailable.' }, 503, origin);
    }

    const query = typeof claim.query === 'string' ? claim.query.trim() : '';
    const token = typeof claim.token === 'string' ? claim.token : '';
    if (!query || query.length > 500 || !token) throw new Error('Invalid map lookup claim');

    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.search = new URLSearchParams({
      format: 'jsonv2',
      limit: '1',
      countrycodes: 'in',
      q: query,
    }).toString();

    const response = await fetch(url, {
      headers: {
        'User-Agent': 'StudioFlowMaps/1.0 (https://nexorasalon.online)',
        'Accept-Language': 'en',
        'Referer': 'https://nexorasalon.online/',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      // Let the short pending claim expire naturally; transient provider failures
      // must not poison the 24-hour unavailable cache.
      return json({ error: 'Address lookup temporarily unavailable' }, 503, origin);
    }

    const hits = await response.json();
    if (!Array.isArray(hits)) return json({ error: 'Address lookup temporarily unavailable' }, 503, origin);
    const item = hits[0];
    const latitude = typeof item?.lat === 'string' && item.lat.trim() ? Number(item.lat) : Number.NaN;
    const longitude = typeof item?.lon === 'string' && item.lon.trim() ? Number(item.lon) : Number.NaN;
    const validCoordinates = Number.isFinite(latitude) && Number.isFinite(longitude)
      && Math.abs(latitude) <= 85 && Math.abs(longitude) <= 180;

    const { data: saved, error: saveError } = await db.rpc('studioflow_map_complete', {
      p_kind: kind,
      p_key: key,
      p_token: token,
      p_lat: validCoordinates ? latitude : null,
      p_lon: validCoordinates ? longitude : null,
      p_display: validCoordinates && typeof item.display_name === 'string' ? item.display_name.slice(0, 1000) : '',
    });
    if (saveError) throw saveError;
    if (saved !== true) return json({ status: 'busy', retryAfterMs: 1500 }, 200, origin);

    if (!validCoordinates) return json({ status: 'unavailable' }, 200, origin);
    return json({
      status: 'ready',
      latitude,
      longitude,
      displayName: typeof item.display_name === 'string' ? item.display_name.slice(0, 1000) : '',
      accuracy: claim.accuracy,
    }, 200, origin);
  } catch {
    // Do not expose PostgREST, database, provider or key material to browsers.
    return json({ error: 'Map location lookup is temporarily unavailable.' }, 503, origin);
  }
});
