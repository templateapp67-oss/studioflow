import { resolveSupabaseServiceKey } from "../_shared/supabaseServiceKey.ts";
// NEXORA Staff Attendance API
// Owner actions are authorized with a real Supabase user JWT.
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const SERVICE_ROLE_KEY = resolveSupabaseServiceKey(name => Deno.env.get(name)) || '';

const BASE_CORS = {
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
};

function allowedOrigin(origin: string) {
  if (!origin) return true;
  return origin === 'https://nexorasalon.online'
    || origin === 'https://www.nexorasalon.online'
    || /^https:\/\/[a-z0-9-]+\.nexorasalon\.online$/.test(origin)
    || origin === 'http://localhost:5173'
    || origin === 'https://studioflow-6mhh.onrender.com';
}

function corsHeaders(origin: string) {
  return allowedOrigin(origin) && origin
    ? { ...BASE_CORS, 'Access-Control-Allow-Origin': origin }
    : BASE_CORS;
}

function json(body: unknown, status = 200, origin = '') {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function cleanText(value: unknown, max = 180) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function ownerFromRequest(req: Request) {
  const header = req.headers.get('authorization') || '';
  const token = header.replace(/^Bearer\s+/i, '').trim();
  if (!token || !SUPABASE_URL || !SERVICE_ROLE_KEY) throw new Error('Salon owner sign-in is required.');
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user || data.user.is_anonymous) throw new Error('Your salon owner session has expired. Sign in again.');
  const ownerId = data.user.id;
  const { data: account, error: accountError } = await admin
    .from('studioflow_accounts').select('user_id').eq('user_id', ownerId).maybeSingle();
  if (accountError || !account) throw new Error('This signed-in account is not a salon owner workspace.');
  return ownerId;
}

async function getStaff(ownerId: string, staffKey: string) {
  const { data, error } = await admin
    .from('salon_staff_attendance_profiles')
    .select('staff_key,staff_name,staff_role,staff_code,active')
    .eq('owner_id', ownerId)
    .eq('staff_key', staffKey)
    .eq('active', true)
    .maybeSingle();
  if (error || !data) throw new Error('Active staff member not found. Refresh the attendance roster.');
  return data;
}

async function servicePunch(ownerId: string, staffKey: string, action: string, body: Record<string, unknown>) {
  const eventAt = typeof body.occurredAt === 'string' ? new Date(body.occurredAt) : new Date();
  if (Number.isNaN(eventAt.getTime())) throw new Error('Attendance time is invalid.');
  const { data, error } = await admin.rpc('salon_staff_attendance_service_punch', {
    p_owner_id: ownerId,
    p_staff_key: staffKey,
    p_action: action,
    p_method: 'manual',
    p_notes: cleanText(body.notes, 1000),
    p_lat: typeof body.latitude === 'number' ? body.latitude : null,
    p_lng: typeof body.longitude === 'number' ? body.longitude : null,
    p_accuracy_m: typeof body.accuracyM === 'number' ? body.accuracyM : null,
    p_event_at: eventAt.toISOString(),
  });
  if (error) throw new Error(error.message || 'Attendance punch could not be saved.');
  return data;
}

async function ownerAction(ownerId: string, body: Record<string, unknown>) {
  const action = cleanText(body.action, 60);
  const staffKey = cleanText(body.staffKey, 120);

  if (action === 'manualPunch') {
    await getStaff(ownerId, staffKey);
    const punchAction = cleanText(body.punchAction, 30);
    return { result: await servicePunch(ownerId, staffKey, punchAction, body) };
  }

  if (action === 'manualStatus') {
    await getStaff(ownerId, staffKey);
    const attendanceDate = cleanText(body.attendanceDate, 10);
    const status = cleanText(body.status, 30);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(attendanceDate)) throw new Error('Choose a valid attendance date.');
    const { data, error } = await admin.rpc('salon_staff_attendance_service_mark_status', {
      p_owner_id: ownerId, p_staff_key: staffKey, p_attendance_date: attendanceDate,
      p_status: status, p_notes: cleanText(body.notes, 1000),
    });
    if (error) throw new Error(error.message || 'Attendance status could not be saved.');
    return { result: data };
  }

  if (action === 'resolveOpenShift') {
    const attendanceDate = cleanText(body.attendanceDate, 10);
    const checkOutAt = cleanText(body.checkOutAt, 40);
    const notes = cleanText(body.notes, 1000);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(attendanceDate)) throw new Error('Choose the original attendance date.');
    if (!notes || notes.length < 3) throw new Error('Enter a reason for correcting this attendance record.');
    const { data: staff, error: staffError } = await admin.from('salon_staff_attendance_profiles')
      .select('staff_key,staff_name')
      .eq('owner_id', ownerId).eq('staff_key', staffKey).maybeSingle();
    if (staffError || !staff) throw new Error('Staff attendance profile not found.');
    const closeDate = new Date(checkOutAt);
    if (!checkOutAt || Number.isNaN(closeDate.getTime())) throw new Error('Choose a valid check-out date and time.');
    const { data, error } = await admin.rpc('salon_staff_attendance_service_resolve_open_shift', {
      p_owner_id: ownerId,
      p_staff_key: staffKey,
      p_attendance_date: attendanceDate,
      p_check_out: closeDate.toISOString(),
      p_notes: notes,
    });
    if (error) throw new Error(error.message || 'The unfinished shift could not be resolved.');
    return { result: data, staffName: staff.staff_name };
  }

  if (action === 'deactivateStaff') {
    const staff = await getStaff(ownerId, staffKey);
    const { data: openShift, error: openShiftError } = await admin
      .from('salon_staff_attendance_records')
      .select('id')
      .eq('owner_id', ownerId)
      .eq('staff_key', staffKey)
      .not('check_in', 'is', null)
      .is('check_out', null)
      .limit(1)
      .maybeSingle();
    if (openShiftError) throw new Error('Could not verify the staff member’s open shift.');
    if (openShift) throw new Error('Complete this staff member’s check-out before deactivating the profile.');

    const { data: deactivated, error: deactivateError } = await admin
      .from('salon_staff_attendance_profiles')
      .update({ active: false, manually_deactivated_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('owner_id', ownerId)
      .eq('staff_key', staffKey)
      .eq('active', true)
      .select('staff_key')
      .maybeSingle();
    if (deactivateError || !deactivated) throw new Error('Staff profile could not be deactivated.');

    const { error: auditError } = await admin.from('salon_staff_attendance_events').insert({
      owner_id: ownerId,
      staff_key: staffKey,
      event_type: 'staff_deactivated',
      method: 'system',
      actor_id: ownerId,
      notes: 'Staff attendance profile deactivated by salon owner',
    });
    if (auditError) {
      await admin.from('salon_staff_attendance_profiles')
        .update({ active: true, manually_deactivated_at: null, updated_at: new Date().toISOString() })
        .eq('owner_id', ownerId).eq('staff_key', staffKey);
      throw new Error('Deactivation was rolled back because its audit event could not be saved.');
    }
    return { deactivated: true, staffName: staff.staff_name };
  }

  if (action === 'reactivateStaff') {
    const { data: staff, error: staffError } = await admin.from('salon_staff_attendance_profiles')
      .select('staff_key,staff_name,active')
      .eq('owner_id', ownerId)
      .eq('staff_key', staffKey)
      .eq('active', false)
      .not('manually_deactivated_at', 'is', null)
      .maybeSingle();
    if (staffError || !staff) throw new Error('Inactive staff profile not found.');
    const { data: reactivated, error: reactivateError } = await admin
      .from('salon_staff_attendance_profiles')
      .update({ active: true, manually_deactivated_at: null, updated_at: new Date().toISOString() })
      .eq('owner_id', ownerId)
      .eq('staff_key', staffKey)
      .eq('active', false)
      .select('staff_key')
      .maybeSingle();
    if (reactivateError || !reactivated) throw new Error('Staff profile could not be reactivated.');

    const { error: auditError } = await admin.from('salon_staff_attendance_events').insert({
      owner_id: ownerId,
      staff_key: staffKey,
      event_type: 'staff_reactivated',
      method: 'system',
      actor_id: ownerId,
      notes: 'Staff attendance profile reactivated by salon owner',
    });
    if (auditError) {
      await admin.from('salon_staff_attendance_profiles')
        .update({ active: false, manually_deactivated_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq('owner_id', ownerId).eq('staff_key', staffKey);
      throw new Error('Reactivation was rolled back because its audit event could not be saved.');
    }
    return { reactivated: true, staffName: staff.staff_name };
  }


  throw new Error('Unknown staff attendance action.');
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin') || '';
  if (req.method === 'OPTIONS') return new Response(null, { status: allowedOrigin(origin) ? 204 : 403, headers: corsHeaders(origin) });
  if (origin && !allowedOrigin(origin)) return json({ error: 'Origin not allowed.' }, 403, origin);
  if (req.method !== 'POST') return json({ error: 'POST required.' }, 405, origin);
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) return json({ error: 'Attendance service is not configured.' }, 503, origin);

  try {
    const raw = await req.text();
    if (!raw || raw.length > 24000) return json({ error: 'Request body is missing or too large.' }, 400, origin);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw) as Record<string, unknown>; }
    catch { return json({ error: 'Request body must be valid JSON.' }, 400, origin); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Request body must be a JSON object.' }, 400, origin);


    const ownerId = await ownerFromRequest(req);
    const result = await ownerAction(ownerId, body);
    return json(result, 200, origin);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Attendance request failed.';
    const lower = message.toLowerCase();
    const status = lower.includes('rate limit') ? 429
      : lower.includes('not a salon owner workspace') || lower.includes('owner access required') || lower.includes('origin is not allowed') ? 403
      : lower.includes('sign-in is required') || lower.includes('session has expired') ? 401
      : 400;
    return json({ error: message }, status, origin);
  }
});
