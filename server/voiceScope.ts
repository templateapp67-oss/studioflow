import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  isVoiceProviderEnabled,
  isVoiceSalonAllowed,
  isSarvamBrowserSdkReady,
  isVoiceSurfaceEnabled,
  type VoiceProvider,
  type VoiceSurface,
} from './voiceSessionGuard.js';

export interface VoiceTenantScope {
  version: 1;
  provider: VoiceProvider;
  surface: VoiceSurface;
  salonSlug: string;
  sessionId: string;
  issuedAt: number;
  expiresAt: number;
}

type Environment = Record<string, string | undefined>;

function signingSecret(env: Environment): string {
  return (env.NEXORA_VOICE_SESSION_SIGNING_SECRET || '').trim().replace(/^['"]|['"]$/g, '');
}

function signature(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

/** Create a signed, short-lived capability for exactly one provider + surface + salon. */
export function issueVoiceScopeToken(
  provider: VoiceProvider,
  surface: VoiceSurface,
  salonSlug: string,
  env: Environment = process.env,
  nowMs = Date.now(),
): { token: string; scope: VoiceTenantScope } | null {
  const secret = signingSecret(env);
  const normalizedSlug = salonSlug.trim().toLowerCase();
  if (secret.length < 32
    || !isVoiceProviderEnabled(provider, env)
    || !isVoiceSurfaceEnabled(surface, env)
    || !isVoiceSalonAllowed(normalizedSlug, env)
    || (provider === 'sarvam' && surface === 'website' && !isSarvamBrowserSdkReady(env))) return null;

  const issuedAt = Math.floor(nowMs / 1000);
  const scope: VoiceTenantScope = {
    version: 1,
    provider,
    surface,
    salonSlug: normalizedSlug,
    sessionId: randomUUID(),
    issuedAt,
    expiresAt: issuedAt + 600,
  };
  const payload = Buffer.from(JSON.stringify(scope), 'utf8').toString('base64url');
  return { token: payload + '.' + signature(payload, secret), scope };
}

/** Verify the capability and re-check the live default-deny gates on every tool call. */
export function verifyVoiceScopeToken(
  token: unknown,
  expectedProvider: VoiceProvider,
  expectedSurface: VoiceSurface,
  env: Environment = process.env,
  nowMs = Date.now(),
): VoiceTenantScope | null {
  if (typeof token !== 'string' || token.length > 4096) return null;
  const [payload, suppliedSignature, extra] = token.split('.');
  if (!payload || !suppliedSignature || extra !== undefined) return null;
  const secret = signingSecret(env);
  if (secret.length < 32 || !safeEqual(signature(payload, secret), suppliedSignature)) return null;

  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const scope = value as Partial<VoiceTenantScope>;
  const now = Math.floor(nowMs / 1000);
  if (scope.version !== 1
    || scope.provider !== expectedProvider
    || scope.surface !== expectedSurface
    || typeof scope.salonSlug !== 'string'
    || !isVoiceSalonAllowed(scope.salonSlug, env)
    || typeof scope.sessionId !== 'string'
    || !/^[0-9a-f-]{36}$/i.test(scope.sessionId)
    || !Number.isInteger(scope.issuedAt)
    || !Number.isInteger(scope.expiresAt)
    || (scope.issuedAt as number) > now + 30
    || (scope.expiresAt as number) <= now
    || (scope.expiresAt as number) - (scope.issuedAt as number) > 600
    || now - (scope.issuedAt as number) > 600
    || !isVoiceProviderEnabled(expectedProvider, env)
    || !isVoiceSurfaceEnabled(expectedSurface, env)
    || (expectedProvider === 'sarvam' && expectedSurface === 'website' && !isSarvamBrowserSdkReady(env))) return null;

  return scope as VoiceTenantScope;
}

export function isVoiceScopeSigningConfigured(env: Environment = process.env): boolean {
  return signingSecret(env).length >= 32;
}
