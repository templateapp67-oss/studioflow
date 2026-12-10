import type { Request, Response } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { safeOutboundFetch } from './httpValidation.js';
import { resolveServiceRoleConfiguration } from './distributedRateLimit.js';
import { rateLimit } from './rateLimit.js';
import { isVoiceProviderEnabled, isVoiceSurfaceEnabled } from './voiceSessionGuard.js';

type RequestLike = Pick<Request, 'method' | 'url' | 'originalUrl' | 'headers' | 'body' | 'ip' | 'socket'>;
type ResponseLike = Pick<Response, 'status' | 'json' | 'setHeader'>;
const FIXTURE_LIMIT = rateLimit({ name: 'voice-phone-fixture', windowMs: 60_000, max: 12 });
const FIXTURE_IDEMPOTENCY_TTL_SECONDS = 10 * 60;
const HASH = /^[0-9a-f]{64}$/;

type FixtureClaimStatus = 'created' | 'duplicate' | 'conflict';

async function claimSharedFixtureEvent(input: {
  provider: 'openai' | 'sarvam';
  callId: string;
  eventId: string;
  event: 'call.started' | 'call.ended';
}): Promise<FixtureClaimStatus> {
  const config = resolveServiceRoleConfiguration();
  // Unlike the general request rate limiter, fixture idempotency must never
  // degrade to a per-process Map. If shared storage is absent, fail closed.
  if (!config.configured || config.serviceKey.length < 32) {
    throw new Error('shared_fixture_store_unconfigured');
  }

  const keyHash = createHash('sha256')
    .update('studioflow-voice-phone-fixture:' + input.provider + ':' + input.callId + ':' + input.eventId)
    .digest('hex');
  const fingerprint = createHash('sha256')
    .update(JSON.stringify({
      provider: input.provider,
      callId: input.callId,
      eventId: input.eventId,
      event: input.event,
    }))
    .digest('hex');
  if (!HASH.test(keyHash) || !HASH.test(fingerprint)) {
    throw new Error('invalid_fixture_idempotency_hash');
  }

  const url = new URL('/rest/v1/rpc/studioflow_voice_phone_fixture_claim', config.url);
  const response = await safeOutboundFetch(url, {
    method: 'POST',
    headers: {
      apikey: config.serviceKey,
      Authorization: 'Bearer ' + config.serviceKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      p_key_hash: keyHash,
      p_fingerprint: fingerprint,
      p_ttl_seconds: FIXTURE_IDEMPOTENCY_TTL_SECONDS,
    }),
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error('shared_fixture_store_unavailable');

  const data = await response.json().catch(() => null) as { status?: unknown } | null;
  if (data?.status === 'created' || data?.status === 'duplicate' || data?.status === 'conflict') {
    return data.status;
  }
  throw new Error('shared_fixture_store_invalid_response');
}

function matchesSecret(expected: string, supplied: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length >= 32 && a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Fixture-only inbound phone webhook parser. It never contacts a SIP provider,
 * creates a call, or accepts non-fixture call identifiers.
 *
 * Event identity and fingerprint are stored as hashes in Supabase Postgres.
 * The route refuses to acknowledge a fixture when the shared store is absent,
 * so duplicate protection remains correct across Render instances/cold starts.
 */
export async function voicePhoneFixtureHandler(req: RequestLike, res: ResponseLike): Promise<void> {
  if (String(req.method || '').toUpperCase() !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ ok: false, mode: 'test_only', code: 'method_not_allowed' });
    return;
  }
  if (!isVoiceSurfaceEnabled('phone')
    || (!isVoiceProviderEnabled('openai') && !isVoiceProviderEnabled('sarvam'))) {
    res.status(404).json({ ok: false, mode: 'test_only', code: 'voice_phone_disabled' });
    return;
  }
  let allowed = false;
  await FIXTURE_LIMIT(req as Request, res as Response, () => { allowed = true; });
  if (!allowed) return;

  const expected = (process.env.NEXORA_VOICE_PHONE_FIXTURE_TOKEN || '').trim();
  const raw = req.headers['x-nexora-voice-test-token'];
  const supplied = Array.isArray(raw) ? raw[0] : raw;
  if (!expected || typeof supplied !== 'string' || !matchesSecret(expected, supplied)) {
    res.status(404).json({ ok: false, mode: 'test_only', code: 'fixture_not_found' });
    return;
  }

  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? req.body as Record<string, unknown>
    : null;
  const callId = typeof body?.callId === 'string' ? body.callId : '';
  const event = body?.event;
  const eventId = typeof body?.eventId === 'string' ? body.eventId : '';
  const provider = body?.provider === 'sarvam' ? 'sarvam' : body?.provider === 'openai' ? 'openai' : null;
  if (!provider || !isVoiceProviderEnabled(provider)
    || !/^fixture_[a-zA-Z0-9_-]{8,80}$/.test(callId)
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(eventId)
    || (event !== 'call.started' && event !== 'call.ended')) {
    res.status(400).json({ ok: false, mode: 'test_only', code: 'invalid_fixture_event' });
    return;
  }

  let claim: FixtureClaimStatus;
  try {
    claim = await claimSharedFixtureEvent({
      provider,
      callId,
      eventId,
      event,
    });
  } catch {
    res.setHeader('Retry-After', '30');
    res.status(503).json({
      ok: false,
      mode: 'test_only',
      code: 'fixture_idempotency_unavailable',
      error: 'The shared TEST fixture ledger is unavailable. No event was acknowledged; retry later.',
    });
    return;
  }

  if (claim === 'conflict') {
    res.status(409).json({
      ok: false,
      mode: 'test_only',
      code: 'fixture_event_id_reused',
      error: 'This fixture event ID was already used with different event data.',
    });
    return;
  }

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    mode: 'test_only',
    provider,
    event,
    callId,
    eventId,
    duplicate: claim === 'duplicate',
    dialed: false,
    liveCall: false,
    bookingCreated: false,
    message: 'Fixture accepted. No phone call was placed and no booking was created.',
  });
}
