import { createHash, randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { PUBLIC_PUBLISHABLE_KEY } from './publicProjectIdentity.js';
import { readServerEnvironment } from './nexoraEnv.js';
import { rateLimit } from './rateLimit.js';
import { safeLogger } from './safeLogger.js';
import { safeOutboundFetch } from './httpValidation.js';
import { verifyVoiceScopeToken, type VoiceTenantScope } from './voiceScope.js';
import type { VoiceProvider } from './voiceSessionGuard.js';

type JsonObject = Record<string, unknown>;
type RequestLike = Pick<Request, 'method' | 'url' | 'originalUrl' | 'headers' | 'body' | 'ip' | 'socket'>;
type ResponseLike = Pick<Response, 'status' | 'json' | 'setHeader'>;

export type ServerVoiceToolName =
  | 'get_salon_catalogue'
  | 'check_availability'
  | 'create_test_booking';

const TOOL_LIMIT = rateLimit({ name: 'voice-test-tools', windowMs: 60_000, max: 60 });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9][a-z0-9-]{1,79}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function deterministicRequestUuid(scope: VoiceTenantScope, name: ServerVoiceToolName, requestId: string | undefined, args: unknown): string {
  const source = requestId || JSON.stringify(args ?? {});
  const hex = createHash('sha256').update(scope.sessionId + ':' + name + ':' + source).digest('hex').slice(0, 32).split('');
  hex[12] = '5';
  hex[16] = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  const value = hex.join('');
  return value.slice(0, 8) + '-' + value.slice(8, 12) + '-' + value.slice(12, 16) + '-' + value.slice(16, 20) + '-' + value.slice(20);
}

function object(value: unknown): JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : null;
}

function boundedText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const result = value.trim();
  if (!result || result.length > max || /[\u0000-\u001f\u007f-\u009f]/.test(result)) return null;
  return result;
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function rejectUnknownKeys(args: JsonObject, allowed: string[]): boolean {
  return Object.keys(args).every((key) => allowed.includes(key));
}

function validateArguments(
  name: ServerVoiceToolName,
  raw: unknown,
  callId: string,
): { ok: true; body: JsonObject; action: 'catalogue' | 'availability' | 'test-booking' } | { ok: false; status: number; code: string; message: string } {
  const args = object(raw);
  if (!args) return { ok: false, status: 400, code: 'invalid_tool_arguments', message: 'A JSON object is required.' };

  if (name === 'get_salon_catalogue') {
    if (!rejectUnknownKeys(args, [])) return { ok: false, status: 400, code: 'unknown_tool_field', message: 'Catalogue tool accepts no model-supplied tenant fields.' };
    return { ok: true, action: 'catalogue', body: {} };
  }

  const common = ['serviceIds', 'date', 'stylistId', 'branchId'];
  if (!rejectUnknownKeys(args, name === 'check_availability' ? common : [...common, 'time', 'customerName', 'customerPhone', 'notes', 'customerConfirmed'])) {
    return { ok: false, status: 400, code: 'unknown_tool_field', message: 'The tool request contains unsupported fields.' };
  }

  const serviceIds = Array.isArray(args.serviceIds) ? args.serviceIds : null;
  if (!serviceIds || serviceIds.length < 1 || serviceIds.length > 10
    || serviceIds.some((id) => !boundedText(id, 120))
    || new Set(serviceIds).size !== serviceIds.length) {
    return { ok: false, status: 400, code: 'invalid_services', message: 'Select between 1 and 10 valid salon services.' };
  }
  if (!validDate(args.date)) return { ok: false, status: 400, code: 'invalid_date', message: 'A valid appointment date is required.' };

  const stylistId = args.stylistId === undefined ? 'any' : boundedText(args.stylistId, 120);
  if (!stylistId) return { ok: false, status: 400, code: 'invalid_stylist', message: 'Choose a valid stylist.' };

  const body: JsonObject = { serviceIds, date: args.date, stylistId };
  if (args.branchId !== undefined) {
    const branchId = boundedText(args.branchId, 64);
    if (!branchId || !UUID.test(branchId)) return { ok: false, status: 400, code: 'invalid_branch', message: 'Choose a valid salon branch.' };
    body.branchId = branchId;
  }

  if (name === 'check_availability') {
    return { ok: true, action: 'availability', body };
  }

  const time = args.time;
  const customerName = boundedText(args.customerName, 100);
  const customerPhone = boundedText(args.customerPhone, 32);
  const notes = args.notes === undefined || args.notes === ''
    ? ''
    : typeof args.notes === 'string' && args.notes.length <= 500
      && !/[\\u0000-\\u001f\\u007f-\\u009f]/.test(args.notes)
      ? args.notes.trim()
      : null;
  if (args.customerConfirmed !== true) {
    return { ok: false, status: 400, code: 'customer_confirmation_required', message: 'Ask the customer to confirm the test request details first.' };
  }
  if (typeof time !== 'string' || !TIME.test(time)) return { ok: false, status: 400, code: 'invalid_time', message: 'Choose a valid available time.' };
  if (!customerName || customerName.length < 2 || !customerPhone || notes === null) {
    return { ok: false, status: 400, code: 'invalid_customer_details', message: 'A valid customer name, phone and notes value are required.' };
  }
  if (!UUID.test(callId)) return { ok: false, status: 400, code: 'invalid_request_id', message: 'A valid idempotency request ID is required.' };

  return {
    ok: true,
    action: 'test-booking',
    body: {
      ...body,
      time,
      customerName,
      customerPhone,
      notes,
      requestId: callId,
      customerConfirmed: true,
    },
  };
}

function safeCatalogue(data: JsonObject): JsonObject {
  const salon = object(data.salon) || {};
  const services = Array.isArray(data.services) ? data.services.slice(0, 100) : [];
  const specialists = Array.isArray(data.specialists) ? data.specialists.slice(0, 100) : [];
  const branches = Array.isArray(data.branches) ? data.branches.slice(0, 50) : [];
  return {
    ok: true,
    mode: 'test_only',
    calendarReserved: false,
    paymentCreated: false,
    salon: { name: salon.name ?? null, city: salon.city ?? null },
    services,
    specialists,
    branches,
    notice: 'Catalogue lookup only. No appointment was created.',
  };
}

function safeAvailability(data: JsonObject): JsonObject {
  return {
    ok: true,
    mode: 'test_only',
    calendarReserved: false,
    paymentCreated: false,
    salon: typeof data.salon === 'string' ? data.salon : null,
    date: typeof data.date === 'string' ? data.date : null,
    durationMinutes: data.durationMinutes ?? null,
    totalPriceINR: data.totalPriceINR ?? null,
    slots: Array.isArray(data.slots) ? data.slots.slice(0, 200) : [],
    notice: 'Availability was read from StudioFlow. No time was reserved.',
  };
}

function safeTestBooking(data: JsonObject): JsonObject {
  const booking = object(data.testBooking) || {};
  const payload = object(booking.payload) || {};
  return {
    ok: true,
    mode: 'test_only',
    idempotentRetry: data.idempotentRetry === true,
    testBookingId: typeof booking.id === 'string' ? booking.id : null,
    serviceName: typeof payload.serviceName === 'string' ? payload.serviceName : null,
    date: typeof payload.date === 'string' ? payload.date : null,
    time: typeof payload.time === 'string' ? payload.time : null,
    calendarReserved: false,
    paymentCreated: false,
    customerMessage: 'This is a TEST request only. No real appointment was booked, no calendar slot was reserved and no payment was created.',
  };
}

/**
 * The slug is derived exclusively from the signed session capability. Any
 * model/provider-supplied slug is rejected or ignored; it is never trusted.
 */
export async function executeScopedVoiceTool(input: {
  scope: VoiceTenantScope;
  name: ServerVoiceToolName;
  arguments: unknown;
  requestId?: string;
}): Promise<{ status: number; body: JsonObject }> {
  const requestId = deterministicRequestUuid(input.scope, input.name, input.requestId, input.arguments);
  const validated = validateArguments(input.name, input.arguments, requestId);
  if (validated.ok === false) {
    return { status: validated.status, body: { ok: false, mode: 'test_only', code: validated.code, error: validated.message } };
  }

  const env = readServerEnvironment(process.env, false);
  const edgeKey = (process.env.NEXORA_TAWK_BOOKING_API_KEY || '').trim();
  if (!env.supabaseUrl || edgeKey.length < 32) {
    return { status: 503, body: { ok: false, mode: 'test_only', code: 'test_booking_not_configured', error: 'The isolated TEST booking service is not configured.' } };
  }

  const url = new URL('/functions/v1/studioflow-whatsapp-booking/' + validated.action, env.supabaseUrl);
  try {
    const upstream = await safeOutboundFetch(url, {
      method: 'POST',
      headers: {
        apikey: PUBLIC_PUBLISHABLE_KEY,
        Authorization: 'Bearer ' + edgeKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ ...validated.body, slug: input.scope.salonSlug }),
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
    });

    const data = object(await upstream.json().catch(() => null));
    if (upstream.status >= 300 && upstream.status < 400) {
      return { status: 502, body: { ok: false, mode: 'test_only', code: 'test_booking_redirect', error: 'The isolated TEST service returned an unexpected redirect.' } };
    }
    if (!upstream.ok || data?.ok !== true) {
      return {
        status: upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502,
        body: {
          ok: false,
          mode: 'test_only',
          code: typeof data?.code === 'string' ? data.code : 'test_booking_failed',
          error: typeof data?.error === 'string' ? data.error.slice(0, 200) : 'The TEST tool could not complete this request.',
        },
      };
    }

    if (validated.action === 'catalogue') return { status: 200, body: safeCatalogue(data) };
    if (validated.action === 'availability') return { status: 200, body: safeAvailability(data) };
    return { status: upstream.status, body: safeTestBooking(data) };
  } catch (error) {
    safeLogger.warn('[voice-tools] isolated TEST request failed', error instanceof Error ? error.name : 'unknown');
    return { status: 502, body: { ok: false, mode: 'test_only', code: 'test_booking_upstream_unavailable', error: 'The TEST booking service is temporarily unavailable. Please use the normal text booking flow.' } };
  }
}

async function applyLimit(req: RequestLike, res: ResponseLike): Promise<boolean> {
  let allowed = false;
  await TOOL_LIMIT(req as Request, res as Response, () => { allowed = true; });
  return allowed;
}

/** Browser/OpenAI tool bridge. Only a signed OpenAI website scope is accepted. */
export async function openAiVoiceToolHandler(req: RequestLike, res: ResponseLike): Promise<void> {
  if (String(req.method || '').toUpperCase() !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ ok: false, mode: 'test_only', code: 'method_not_allowed' });
    return;
  }
  if (!(await applyLimit(req, res))) return;
  const body = object(req.body);
  const scope = verifyVoiceScopeToken(body?.scopeToken, 'openai', 'website');
  if (!scope) {
    res.status(401).json({ ok: false, mode: 'test_only', code: 'invalid_voice_scope', error: 'The TEST voice session has expired. Start a new session.' });
    return;
  }

  const name = body?.name;
  if (name !== 'get_salon_catalogue' && name !== 'check_availability' && name !== 'create_test_booking') {
    res.status(409).json({ ok: false, mode: 'test_only', code: 'live_action_disabled', error: 'This voice action is not available in TEST mode.' });
    return;
  }

  const result = await executeScopedVoiceTool({
    scope,
    name,
    arguments: body?.arguments,
    requestId: typeof body?.requestId === 'string' ? body.requestId : undefined,
  });
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.status(result.status).json(result.body);
}

/** Shared provider route for Sarvam server-to-server HTTP API tools. */
export async function executeSarvamVoiceTool(
  scopeToken: unknown,
  name: string,
  args: unknown,
  requestId?: string,
): Promise<{ status: number; body: JsonObject }> {
  const scope = verifyVoiceScopeToken(scopeToken, 'sarvam', 'website');
  if (!scope) {
    return { status: 401, body: { ok: false, mode: 'test_only', code: 'invalid_voice_scope', error: 'This Sarvam TEST session is expired or not authorized for this salon.' } };
  }
  if (name !== 'get_salon_catalogue' && name !== 'check_availability' && name !== 'create_test_booking') {
    return { status: 409, body: { ok: false, mode: 'test_only', code: 'live_action_disabled', error: 'This voice action is not available in TEST mode.' } };
  }
  return executeScopedVoiceTool({ scope, name, arguments: args, requestId });
}

/** Sarvam tool auth + request throttle. The request payload must include its per-session signed scope. */
export async function applyVoiceToolLimit(req: RequestLike, res: ResponseLike): Promise<boolean> {
  return applyLimit(req, res);
}
