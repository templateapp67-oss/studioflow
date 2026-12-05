import type { RequestHandler } from 'express';
import { safeOutboundFetch } from './httpValidation.js';
import { readBearerToken, resolveAuthConfiguration } from './supabaseAuth.js';

type PromotionFeature = 'ai-offer' | 'ai-poster';

export function requirePromotionPlan(feature: PromotionFeature): RequestHandler {
  return async (req, res, next) => {
    const token = readBearerToken(req.headers);
    const config = resolveAuthConfiguration();
    if (!token || !res.locals.authUser) {
      res.status(401).json({ error: 'Sign in as a salon owner to generate a promotion.' });
      return;
    }
    if (!config.configured) {
      res.status(503).json({ error: 'Plan access is temporarily unavailable.' });
      return;
    }

    try {
      const response = await safeOutboundFetch(`${config.url}/rest/v1/rpc/studioflow_can_generate_promotion`, {
        method: 'POST',
        headers: {
          apikey: config.publishableKey,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_feature: feature }),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error('Plan access lookup failed');
      const allowed: unknown = await response.json();
      if (allowed !== true && allowed !== false) throw new Error('Invalid plan access response');
      if (!allowed) {
        res.status(403).json({ error: 'This feature is unavailable on your current salon plan.' });
        return;
      }
    } catch {
      res.status(503).json({ error: 'Plan access is temporarily unavailable.' });
      return;
    }
    next();
  };
}
