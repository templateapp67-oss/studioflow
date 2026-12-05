import type { Request, Response } from 'express';
import { rateLimit } from './rateLimit.js';
import { isSarvamBrowserSdkReady, isVoiceProviderEnabled, isVoiceSalonAllowed, isVoiceSurfaceEnabled } from './voiceSessionGuard.js';
import { isVoiceScopeSigningConfigured } from './voiceScope.js';

type RequestLike = Pick<Request, 'method' | 'url' | 'originalUrl' | 'headers' | 'ip' | 'socket'>;
type ResponseLike = Pick<Response, 'status' | 'json' | 'setHeader'>;
const CONFIG_LIMIT = rateLimit({ name: 'voice-public-config', windowMs: 60_000, max: 40 });

export async function voiceConfigHandler(req: RequestLike, res: ResponseLike): Promise<void> {
  if (String(req.method || 'GET').toUpperCase() !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ enabled: false, mode: 'test_only', error: 'GET required.' });
    return;
  }
  let allowed = false;
  await CONFIG_LIMIT(req as Request, res as Response, () => { allowed = true; });
  if (!allowed) return;

  const url = new URL(req.originalUrl || req.url || '/', 'http://studioflow.local');
  const slug = (url.searchParams.get('slug') || '').trim().toLowerCase();
  const enabled = isVoiceSurfaceEnabled('website')
    && isVoiceSalonAllowed(slug);
  const providers = enabled && isVoiceScopeSigningConfigured()
    ? (['openai', 'sarvam'] as const).filter((provider) => isVoiceProviderEnabled(provider)
      && (provider !== 'sarvam' || isSarvamBrowserSdkReady()))
    : [];

  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.status(200).json({
    enabled: providers.length > 0,
    mode: 'test_only',
    surface: 'website',
    providers,
    notice: 'TEST voice assistant only. No real appointment or payment can be created.',
  });
}
