// Public Iron Ink site API: site details, availability, enquiry intake and
// booking creation. Anon-key only by design — this function must NEVER be
// given the service-role key; booking intake is throttled by a database
// trigger (see the ink_bookings rate-limit migration).
import { createClient } from 'npm:@supabase/supabase-js@2.117.3';

const MAX_BODY_BYTES = 32768;

function publicJson(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra },
  });
}

function readBoundedBody(req: Request) {
  if (Number(req.headers.get('content-length') || 0) > MAX_BODY_BYTES) return null;
  return req.text().then((raw) => {
    if (raw.length > MAX_BODY_BYTES) return null;
    try { return JSON.parse(raw) as Record<string, unknown>; } catch { return undefined; }
  });
}

Deno.serve(async (req) => {
  if (Number(req.headers.get('content-length') || 0) > MAX_BODY_BYTES) return publicJson({ error: 'Request too large' }, 413);
  const body = await readBoundedBody(req);
  if (body === null) return publicJson({ error: 'Request too large' }, 413);
  if (body === undefined) return publicJson({ error: 'Invalid JSON' }, 400);
  const action = body.action || 'site';
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!);
  try {
    if (action === 'site') {
      const { data, error } = await db.from('ink_sites').select('slug,title,theme,description,hero_image_url,phone,email,address,NULL as map_url,NULL as map_embed_url,business_hours,slot_count,slot_minutes,walk_in_fee_paise,consent_text,consent_version,allow_walk_ins').eq('slug', body.slug).maybeSingle();
      if (error) throw error;
      if (!data) return publicJson({ error: 'Site not found' }, 404);
      return publicJson(data);
    }
    if (action === 'availability') {
      const { data, error } = await db.from('ink_bookings').select('starts_at').eq('site_id', body.site_id).gte('starts_at', body.date + 'T00:00:00+05:30').lt('starts_at', body.date + 'T23:59:59+05:30').order('starts_at');
      if (error) throw error;
      return publicJson(data || []);
    }
    if (action === 'create_booking') {
      const { data, error } = await db.rpc('ink_bookings_create', { p_site: body.site_id, p_client_name: body.client_name, p_phone: body.client_phone, p_service: body.service, p_starts_at: body.starts_at, p_reference: body.reference_image_url ?? null, p_notes: body.notes ?? null });
      if (error) throw error;
      return publicJson(data);
    }
    if (action === 'enquiry') {
      const { data, error } = await db.rpc('ink_enquiries_submit', { p_site: body.site_id, p_name: body.name, p_phone: body.phone, p_design_idea: body.design_idea, p_preferred_date: body.preferred_date ?? null, p_reference_image_url: body.reference_image_url ?? null });
      if (error) throw error;
      return publicJson(data);
    }
    return publicJson({ error: 'Unknown action' }, 400);
  } catch (error: any) {
    const message = error?.message || '';
    if (/rate limit|too many requests|rate-limited/i.test(message)) return publicJson({ error: 'Too many requests. Please try again later.' }, 429, { 'Retry-After': '600' });
    if (/invalid (client name|phone|service|date|time|site|design idea|reference image)/i.test(message)) return publicJson({ error: message }, 422);
    return publicJson({ error: 'Request failed' }, 500);
  }
});
