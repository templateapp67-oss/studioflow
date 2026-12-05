import type { Request, Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { rateLimit } from './rateLimit.js';
import { isVoiceProviderEnabled, isVoiceSurfaceEnabled } from './voiceSessionGuard.js';

type RequestLike = Pick<Request, 'method' | 'url' | 'originalUrl' | 'headers' | 'body' | 'ip' | 'socket'>;
type ResponseLike = Pick<Response, 'status' | 'json' | 'setHeader'>;
const FIXTURE_LIMIT = rateLimit({ name: 'voice-phone-fixture', windowMs: 60_000, max: 12 });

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
  const provider = body?.provider === 'sarvam' ? 'sarvam' : body?.provider === 'openai' ? 'openai' : null;
  if (!provider || !isVoiceProviderEnabled(provider)
    || !/^fixture_[a-zA-Z0-9_-]{8,80}$/.test(callId)
    || (event !== 'call.started' && event !== 'call.ended')) {
    res.status(400).json({ ok: false, mode: 'test_only', code: 'invalid_fixture_event' });
    return;
  }

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    mode: 'test_only',
    provider,
    event,
    callId,
    dialed: false,
    liveCall: false,
    bookingCreated: false,
    message: 'Fixture accepted. No phone call was placed and no booking was created.',
  });
}
