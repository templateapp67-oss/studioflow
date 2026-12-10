import type { Request, Response } from 'express';
import { rateLimit } from './rateLimit.js';
import { safeLogger } from './safeLogger.js';
import { safeOutboundFetch } from './httpValidation.js';
import { isVoiceProviderEnabled, isVoiceSalonAllowed, isVoiceSurfaceEnabled } from './voiceSessionGuard.js';
import { issueVoiceScopeToken } from './voiceScope.js';

type RequestLike = Pick<Request, 'method' | 'url' | 'originalUrl' | 'headers' | 'body' | 'ip' | 'socket'>;
type ResponseLike = Pick<Response, 'status' | 'json' | 'setHeader'>;

const OPENAI_REALTIME_BASE = 'https://api.openai.com/v1/realtime/client_secrets';
const OPENAI_SESSION_LIMIT = rateLimit({ name: 'openai-realtime-session', windowMs: 60_000, max: 8 });
const SAFE_SLUG = /^[a-z0-9][a-z0-9-]{1,79}$/;

async function applyLimit(req: RequestLike, res: ResponseLike): Promise<boolean> {
  let allowed = false;
  await OPENAI_SESSION_LIMIT(req as Request, res as Response, () => { allowed = true; });
  return allowed;
}

function sendError(res: ResponseLike, status: number, code: string, message: string) {
  return res.status(status).json({ ok: false, mode: 'test_only', code, error: message });
}

/**
 * Creates a short-lived browser credential only. The long-lived OpenAI API key
 * remains on the server. No provider credential is configured by default.
 */
export async function openAiRealtimeSessionHandler(req: RequestLike, res: ResponseLike): Promise<void> {
  if (String(req.method || '').toUpperCase() !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendError(res, 405, 'method_not_allowed', 'POST required.');
    return;
  }
  if (!isVoiceProviderEnabled('openai') || !isVoiceSurfaceEnabled('website')) {
    sendError(res, 404, 'voice_feature_disabled', 'The OpenAI website voice assistant is disabled.');
    return;
  }
  if (!(await applyLimit(req, res))) return;

  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? req.body as Record<string, unknown>
    : null;
  const slug = typeof body?.slug === 'string' ? body.slug.trim().toLowerCase() : '';
  if (!SAFE_SLUG.test(slug) || !isVoiceSalonAllowed(slug)) {
    sendError(res, 400, 'invalid_salon_slug', 'A valid published salon slug is required.');
    return;
  }

  const capability = issueVoiceScopeToken('openai', 'website', slug);
  if (!capability) {
    sendError(res, 503, 'voice_scope_not_configured', 'A TEST-only salon scope could not be issued. Use the normal booking flow.');
    return;
  }

  const edgeToolKey = (process.env.NEXORA_TAWK_BOOKING_API_KEY || '').trim();
  const supabaseUrl = (process.env.SUPABASE_URL || '').trim();
  if (edgeToolKey.length < 32 || !supabaseUrl) {
    sendError(res, 503, 'test_booking_not_configured', 'The isolated TEST booking tool is not configured, so no paid voice session was started.');
    return;
  }

  const apiKey = (process.env.OPENAI_API_KEY || '').trim();
  if (apiKey.length < 24) {
    sendError(res, 503, 'openai_not_configured', 'OpenAI Realtime is not configured for this TEST environment.');
    return;
  }

  const model = (process.env.OPENAI_REALTIME_MODEL || 'gpt-realtime-2.1').trim();
  const payload = {
    expires_after: { anchor: 'created_at', seconds: 600 },
    session: {
      type: 'realtime',
      model,
      instructions: [
        'You are the NEXORA SalonOS TEST voice assistant.',
        'Clearly disclose that this is a test experience.',
        'You may explain salon services and availability only when supplied by verified tools.',
        'Never claim an appointment is confirmed; test requests do not reserve a calendar slot or create payment.',
        'If a tool is unavailable, offer the normal website booking flow.',
      ].join(' '),
      audio: {
        input: { turn_detection: { type: 'server_vad' } },
        output: { voice: 'marin' },
      },
      max_output_tokens: 512,
      tools: [
        {
          type: 'function',
          name: 'get_salon_catalogue',
          description: 'Read this signed-in TEST salon session\'s published services, specialists and branches. No salon slug or owner ID is required.',
          parameters: { type: 'object', properties: {}, additionalProperties: false },
        },
        {
          type: 'function',
          name: 'check_availability',
          description: 'Read current availability for services on a date. This never reserves a slot.',
          parameters: {
            type: 'object',
            properties: {
              serviceIds: { type: 'array', items: { type: 'string', maxLength: 120 }, minItems: 1, maxItems: 10 },
              date: { type: 'string', description: 'YYYY-MM-DD' },
              stylistId: { type: 'string', maxLength: 120 },
              branchId: { type: 'string', maxLength: 64 },
            },
            required: ['serviceIds', 'date'],
            additionalProperties: false,
          },
        },
        {
          type: 'function',
          name: 'create_test_booking',
          description: 'After the customer explicitly confirms every detail, create a TEST request only. This is not an appointment and does not reserve a calendar slot or take payment.',
          parameters: {
            type: 'object',
            properties: {
              serviceIds: { type: 'array', items: { type: 'string', maxLength: 120 }, minItems: 1, maxItems: 10 },
              date: { type: 'string', description: 'YYYY-MM-DD' },
              time: { type: 'string', description: 'HH:mm' },
              stylistId: { type: 'string', maxLength: 120 },
              branchId: { type: 'string', maxLength: 64 },
              customerName: { type: 'string', minLength: 2, maxLength: 100 },
              customerPhone: { type: 'string', minLength: 10, maxLength: 32 },
              notes: { type: 'string', maxLength: 500 },
              customerConfirmed: { type: 'boolean' },
            },
            required: ['serviceIds', 'date', 'time', 'stylistId', 'customerName', 'customerPhone', 'customerConfirmed'],
            additionalProperties: false,
          },
        },
      ],
      tool_choice: 'auto',
    },
  };

  try {
    const upstream = await safeOutboundFetch(OPENAI_REALTIME_BASE, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      redirect: 'manual',
      signal: AbortSignal.timeout(12_000),
    });
    const data = await upstream.json().catch(() => null) as Record<string, unknown> | null;
    if (upstream.status >= 300 && upstream.status < 400) {
      return void sendError(res, 502, 'openai_unexpected_redirect', 'OpenAI returned an unexpected redirect.');
    }
    if (!upstream.ok || !data || typeof data.value !== 'string' || typeof data.expires_at !== 'number') {
      safeLogger.warn('[voice] OpenAI client-secret request failed', upstream.status);
      return void sendError(res, upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502,
        'openai_session_unavailable', 'A TEST voice session could not be started. Please use the text booking flow.');
    }

    const session = data.session && typeof data.session === 'object'
      ? data.session as Record<string, unknown>
      : {};
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).json({
      ok: true,
      mode: 'test_only',
      provider: 'openai',
      clientSecret: data.value,
      expiresAt: data.expires_at,
      sessionId: typeof session.id === 'string' ? session.id : capability.scope.sessionId,
      scopeToken: capability.token,
      message: 'TEST session only. No real appointment or payment can be created.',
    });
  } catch (error) {
    safeLogger.warn('[voice] OpenAI Realtime request failed', error instanceof Error ? error.name : 'unknown');
    sendError(res, 502, 'openai_upstream_unavailable', 'Voice service is temporarily unavailable. Please use the text booking flow.');
  }
}
