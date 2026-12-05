import type { Request, Response } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { rateLimit } from './rateLimit.js';
import { isVoiceProviderEnabled, isVoiceSurfaceEnabled } from './voiceSessionGuard.js';

type RequestLike = Pick<Request, 'method' | 'url' | 'originalUrl' | 'headers' | 'body' | 'ip' | 'socket'>;
type ResponseLike = Pick<Response, 'status' | 'json' | 'setHeader'>;
const FIXTURE_LIMIT = rateLimit({ name: 'voice-phone-fixture', windowMs: 60_000, max: 12 });
const FIXTURE_IDEMPOTENCY_TTL_MS = 10 * 60_000;
const FIXTURE_IDEMPOTENCY_MAX = 2_000;
const fixtureEvents = new Map<string, { fingerprint: string; expiresAt: number }>();

function pruneFixtureEvents(now = Date.now()): void {
  for (const [key, item] of fixtureEvents) {
    if (item.expiresAt <= now) fixtureEvents.delete(key);
  }
  while (fixtureEvents.size > FIXTURE_IDEMPOTENCY_MAX) {
    const oldest = fixtureEvents.keys().next().value;
    if (oldest === undefined) break;
    fixtureEvents.delete(oldest);
  }
}

export function resetVoicePhoneFixtureIdempotencyForTests(): void {
  fixtureEvents.clear();
}

function matchesSecret(expected: string, supplied: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length >= 32 && a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Fixture-only inbound phone webhook parser. It never contacts a SIP provider,
 * creates a call, or accepts non-fixture call identifiers.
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

  const now = Date.now();
  pruneFixtureEvents(now);
  const idempotencyKey = provider + ':' + callId + ':' + eventId;
  const fingerprint = createHash('sha256')
    .update(JSON.stringify({ provider, callId, event }))
    .digest('hex');
  const previous = fixtureEvents.get(idempotencyKey);
  if (previous && previous.fingerprint !== fingerprint) {
    res.status(409).json({
      ok: false,
      mode: 'test_only',
      code: 'fixture_event_id_reused',
      error: 'This fixture event ID was already used for different event data.',
    });
    return;
  }
  if (!previous) {
    fixtureEvents.set(idempotencyKey, {
      fingerprint,
      expiresAt: now + FIXTURE_IDEMPOTENCY_TTL_MS,
    });
    pruneFixtureEvents(now);
  }

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    mode: 'test_only',
    provider,
    event,
    callId,
    eventId,
    duplicate: Boolean(previous),
    dialed: false,
    liveCall: false,
    bookingCreated: false,
    message: 'Fixture accepted. No phone call was placed and no booking was created.',
  });
}
