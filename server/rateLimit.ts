import { createHash } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { DEFAULT_SUPABASE_URL } from './nexoraEnv.js';
import { claimDistributedRateLimit, hashBucketKey } from './distributedRateLimit.js';
import { safeLogger } from './safeLogger.js';

/**
 * Rate limiting for the cost-bearing Node/Vercel API routes.
 *
 * Production state lives in the shared Postgres store used by the Edge
 * Functions (`studioflow_edge_rate_limit_claim`) via the service role, so a
 * caller's budget survives serverless cold starts, multiple instances and
 * region switches. The bounded in-process store below is the local
 * development fallback only (no service key configured, or
 * STUDIOFLOW_DISABLE_DISTRIBUTED_RATE_LIMIT=1); when it engages a one-time
 * warning says so — limits are never weaker silently.
 *
 * Failure policy: when the shared store is configured but the claim fails,
 * the route answers 503 (fail closed) and the caller gets Retry-After — an
 * AI/payment endpoint must not run unlimited because the limiter blinked.
 */
export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Seconds until the current window resets. */
  resetAfterSeconds: number;
}

interface WindowEntry {
  count: number;
  resetAt: number;
}

export interface RateLimitStore {
  /** Increments the counter for `key` and reports the decision. */
  hit(key: string): RateLimitResult;
  /** Number of tracked windows, for tests and diagnostics. */
  size(): number;
}

/**
 * Creates a bounded fixed-window counter. This is the local development /
 * test fallback used when the shared Postgres store is not configured (see
 * the module header); production budgets come from `rateLimit()` instead.
 *
 * @param windowMs length of the window
 * @param max allowed requests per key per window
 * @param maxKeys hard cap on distinct windows kept in memory
 * @param now injectable clock, so tests do not wait for real time
 */
export function createRateLimitStore(
  windowMs: number,
  max: number,
  maxKeys = 10_000,
  now: () => number = Date.now,
): RateLimitStore {
  const windows = new Map<string, WindowEntry>();

  const sweep = (currentTime: number) => {
    for (const [key, entry] of windows) {
      if (entry.resetAt <= currentTime) windows.delete(key);
    }
    // Still full of live windows: drop the oldest instead of growing past the
    // cap. `>=` (not `>`) guarantees room for the entry about to be inserted.
    const capacity = Math.max(1, maxKeys);
    while (windows.size >= capacity) {
      const oldest = windows.keys().next();
      if (oldest.done) break;
      windows.delete(oldest.value);
    }
  };

  return {
    hit(key: string): RateLimitResult {
      const currentTime = now();
      const current = windows.get(key);
      if (!current || current.resetAt <= currentTime) {
        if (windows.size >= maxKeys) sweep(currentTime);
        const resetAt = currentTime + windowMs;
        windows.set(key, { count: 1, resetAt });
        return {
          allowed: true,
          limit: max,
          remaining: Math.max(0, max - 1),
          resetAfterSeconds: Math.ceil(windowMs / 1000),
        };
      }
      const resetAfterSeconds = Math.max(1, Math.ceil((current.resetAt - currentTime) / 1000));
      if (current.count >= max) {
        return { allowed: false, limit: max, remaining: 0, resetAfterSeconds };
      }
      current.count += 1;
      return {
        allowed: true,
        limit: max,
        remaining: Math.max(0, max - current.count),
        resetAfterSeconds,
      };
    },
    size: () => windows.size,
  };
}

/**
 * The caller's network identity.
 *
 * `req.ip` honours Express `trust proxy`, which `server.ts` enables only when it
 * is actually behind a proxy (`TRUST_PROXY` or a Vercel build). Reading
 * `x-forwarded-for` directly would let a caller spoof the header and reset their
 * own budget, so it is never used here.
 */
export function clientKey(req: Request): string {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export interface RateLimitOptions {
  /** Stable name, used in the key and in logs. */
  name: string;
  windowMs: number;
  max: number;
  /** Ceiling for a verified user; falls back to `max` when unauthenticated. */
  authenticatedMax?: number;
  maxKeys?: number;
  now?: () => number;
}

/** Writes the standard rate-limit headers and the 429 body. */
function respondLimited(res: Response, name: string, result: RateLimitResult): void {
  res.setHeader('RateLimit-Limit', String(result.limit));
  res.setHeader('RateLimit-Remaining', '0');
  res.setHeader('RateLimit-Reset', String(result.resetAfterSeconds));
  res.setHeader('Retry-After', String(result.resetAfterSeconds));
  res.status(429).json({
    error: `Too many ${name} requests. Please wait ${result.resetAfterSeconds}s and try again.`,
    code: 'rate_limited',
    retryAfterSeconds: result.resetAfterSeconds,
  });
}

/**
 * Express middleware wrapping one limiter.
 *
 * The key is the verified user id when `res.locals.authUser` was set by the auth
 * middleware, otherwise the caller's address. Verified users get the higher
 * ceiling so one shared IP (office, campus, mobile carrier NAT) does not starve
 * a signed-in owner. The bucket identity is hashed before it reaches Postgres.
 */
export interface SharedRateLimitOptions {
  key: string;
  windowMs: number;
  max: number;
  supabaseUrl: string;
  serviceRoleKey: string;
  fetchImpl?: typeof fetch;
}

/**
 * Atomically claims a shared Postgres counter using the service-role-only RPC
 * already used by Edge Functions. The raw user/IP identity is never persisted;
 * only a SHA-256 bucket digest reaches Postgres.
 */
export async function claimSharedRateLimit(options: SharedRateLimitOptions): Promise<RateLimitResult> {
  const bucketKey = `server:${createHash('sha256').update(options.key).digest('hex')}`;
  const endpoint = `${options.supabaseUrl.replace(/\/$/, '')}/rest/v1/rpc/studioflow_edge_rate_limit_claim`;
  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      apikey: options.serviceRoleKey,
      // Supabase's newer sb_secret_* keys are opaque API keys, not JWTs.
      // Only legacy service_role JWTs may be sent as Authorization Bearer.
      ...(/^sb_secret_/.test(options.serviceRoleKey)
        ? {}
        : { Authorization: `Bearer ${options.serviceRoleKey}` }),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      p_bucket_key: bucketKey,
      p_window_seconds: Math.max(1, Math.ceil(options.windowMs / 1000)),
      p_max_attempts: Math.max(1, Math.floor(options.max)),
    }),
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`Shared rate-limit RPC returned HTTP ${response.status}`);
  const payload = (await response.json()) as {
    allowed?: unknown;
    limit?: unknown;
    remaining?: unknown;
    retryAfterSeconds?: unknown;
  };
  if (typeof payload?.allowed !== 'boolean') throw new Error('Shared rate-limit RPC returned an invalid decision');
  const limit = Math.max(1, Math.floor(options.max));
  const retryAfterSeconds = Math.max(1, Number(payload.retryAfterSeconds) || Math.ceil(options.windowMs / 1000));
  const remaining = Math.max(0, Math.min(limit, Number(payload.remaining) || 0));
  return {
    allowed: payload.allowed,
    limit,
    remaining: payload.allowed ? remaining : 0,
    resetAfterSeconds: retryAfterSeconds,
  };
}

let warnedLocalRateLimit = false;

/**
 * Express middleware. In Vercel production, counters are shared through the
 * existing service-role RPC; a missing credential or RPC outage fails closed
 * with 503. Non-Vercel local development retains the bounded in-memory store.
 */
export function rateLimit(options: RateLimitOptions): RequestHandler {
  const windowSeconds = Math.max(1, Math.round(options.windowMs / 1000));
  const anonymousStore = createRateLimitStore(options.windowMs, options.max, options.maxKeys, options.now);
  const userMax = Math.max(options.authenticatedMax ?? options.max, options.max);
  const userStore = createRateLimitStore(options.windowMs, userMax, options.maxKeys, options.now);
  let warnedFallback = false;

  return async (req: Request, res: Response, next: NextFunction) => {
    const user = (res.locals?.authUser ?? null) as { id?: string } | null;
    const identity = user?.id ? `user:${user.id}` : `ip:${clientKey(req)}`;
    const bucket = `${options.name}:${identity}`;
    const max = user?.id ? userMax : options.max;
    const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim().replace(/^['"]|['"]$/g, '');
    const supabaseUrl = (process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL).trim().replace(/^['"]|['"]$/g, '');
    const vercelProduction = process.env.VERCEL === '1' || process.env.VERCEL === 'true';

    const applyDecision = (result: RateLimitResult) => {
      res.setHeader('RateLimit-Limit', String(result.limit));
      res.setHeader('RateLimit-Remaining', String(result.remaining));
      res.setHeader('RateLimit-Reset', String(result.resetAfterSeconds));
      if (!result.allowed) {
        respondLimited(res, options.name, result);
        return;
      }
      next();
    };
    const limit = user?.id ? userMax : options.max;
    const identity = user?.id ? `user:${user.id}` : `ip:${clientKey(req)}`;
    let result: RateLimitResult | null = null;
    try {
      const claimed = await claimDistributedRateLimit(
        hashBucketKey(options.name, identity),
        { windowSeconds, maxAttempts: limit },
      );
      if (claimed !== 'unconfigured') {
        result = {
          allowed: claimed.allowed,
          limit,
          remaining: claimed.remaining,
          resetAfterSeconds: claimed.retryAfterSeconds,
        };
      }
    } catch {
      // Shared store configured but unavailable: fail closed, never open.
      res.setHeader('Retry-After', '30');
      res.status(503).json({
        error: 'This service is temporarily unavailable. Try again shortly.',
        code: 'rate_limit_unavailable',
        retryAfterSeconds: 30,
      });
      return;
    }
    if (!result) {
      if (!warnedFallback) {
        warnedFallback = true;
        safeLogger.warn(
          `[rate-limit] '${options.name}' is using the per-process budget because the shared ` +
            'store is not configured. Set SUPABASE_SERVICE_ROLE_KEY for a global ceiling.',
        );
      }
      const store = user?.id ? userStore : anonymousStore;
      result = store.hit(`${options.name}:${identity}`);
    }

    if (serviceRoleKey && /^https:\/\//i.test(supabaseUrl)) {
      void claimSharedRateLimit({
        key: bucket,
        windowMs: options.windowMs,
        max,
        supabaseUrl,
        serviceRoleKey,
      }).then(applyDecision).catch(() => {
        res.status(503).json({
          error: 'Rate limiting is temporarily unavailable. Please try again later.',
          code: 'rate_limit_unavailable',
        });
      });
      return;
    }

    // The deployed Vercel app must not silently downgrade to a per-instance
    // limiter: each serverless instance would otherwise have a separate quota.
    if (vercelProduction) {
      res.status(503).json({
        error: 'Shared rate limiting is not configured. Please try again later.',
        code: 'rate_limit_unavailable',
      });
      return;
    }

    if (!warnedLocalRateLimit) {
      warnedLocalRateLimit = true;
      console.warn('[rate-limit] Using bounded in-process counters outside Vercel; configure SUPABASE_SERVICE_ROLE_KEY for a shared counter.');
    }
    const store = user?.id ? userStore : anonymousStore;
    applyDecision(store.hit(bucket));
  };
}
