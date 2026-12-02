import { claimDistributedRateLimit, hashBucketKey } from './distributedRateLimit.js';

/**
 * Per-session budget for `/api/security-center`.
 *
 * The route is already bounded per address by the `rateLimit()` middleware
 * (`server/rateLimit.ts`). That middleware cannot see the caller until the
 * Security Center handler has verified the bearer token against Supabase Auth,
 * so it cannot key on the account. This claim adds the second layer: once the
 * token is verified, one attempt is taken from the session's window in the same
 * Postgres store the rest of the app uses (`studioflow_edge_rate_limit_claim`),
 * which bounds a single valid session even when it rotates addresses.
 *
 * Why the endpoint needs a budget at all: every POST performs an outbound
 * `/auth/v1/user` verification and at least one PostgREST RPC on the
 * deployment's behalf. Without a ceiling, one session (or a stream of
 * attacker-chosen bearer strings, each costing an outbound verification) can
 * drive that traffic at whatever rate the Node process allows, which
 * amplifies against the project's own Auth and PostgREST rate limits.
 *
 * Privacy and failure policy match `distributedRateLimit.ts`: the bucket key is
 * an opaque SHA-256 digest (`security-center-user:<actor uuid>` never reaches
 * the database), an unconfigured store reports `null` so the caller keeps its
 * documented behaviour, and a configured store that fails throws — the handler
 * turns that into a fail-closed 503 rather than letting the traffic through.
 */
export const SECURITY_CENTER_USER_WINDOW_SECONDS = 60;
export const SECURITY_CENTER_USER_MAX_ATTEMPTS = 60;

export interface SecurityCenterUserBudget {
  allowed: boolean;
  retryAfterSeconds: number;
}

/**
 * Claims one attempt from the caller's per-session window.
 *
 * @returns the decision, or `null` when no shared store is configured (local
 *          development, CI): the address budget is then the only ceiling.
 * @throws  when the store IS configured but the claim failed, so the handler can
 *          fail closed.
 */
export async function claimSecurityCenterUserBudget(
  actorId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SecurityCenterUserBudget | null> {
  if (typeof actorId !== 'string' || actorId.length === 0) return null;
  const claim = await claimDistributedRateLimit(
    hashBucketKey('security-center-user', actorId),
    {
      windowSeconds: SECURITY_CENTER_USER_WINDOW_SECONDS,
      maxAttempts: SECURITY_CENTER_USER_MAX_ATTEMPTS,
    },
    fetchImpl,
  );
  if (claim === 'unconfigured') return null;
  return { allowed: claim.allowed, retryAfterSeconds: claim.retryAfterSeconds };
}
