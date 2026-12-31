import { isSafeRelativePath } from './urlSafety';

export { isSafeRelativePath } from './urlSafety';

/**
 * Query keys that must keep loading the existing auth/application bundle after
 * the public homepage was split into a lightweight prerendered route.
 *
 * Keep this list shared by the router and the application so a Supabase
 * callback/error never lands on the marketing homepage instead of AuthPage.
 */
export const AUTH_CALLBACK_QUERY_KEYS = [
  'auth',
  'recovery',
  'invite',
  'code',
  'access_token',
  'refresh_token',
  'token_hash',
  'expires_in',
  'expires_at',
  'token_type',
  'provider_token',
  'provider_refresh_token',
  'sb_flow_id',
  'error',
  'error_description',
  'error_code',
  'passwordUpdated',
] as const;

export function hasAuthCallbackQuery(search: string): boolean {
  const query = new URLSearchParams(search || '');
  return AUTH_CALLBACK_QUERY_KEYS.some((key) => query.has(key)) || Boolean(currentCapturedAuthCallback());
}

/** Supabase implicit-grant callbacks and redirect errors arrive in the fragment. */
export const AUTH_CALLBACK_FRAGMENT_KEYS = [
  'type',
  'access_token',
  'refresh_token',
  'code',
  'token_hash',
  'expires_in',
  'expires_at',
  'token_type',
  'provider_token',
  'provider_refresh_token',
  'sb_flow_id',
  'error',
  'error_description',
  'error_code',
] as const;

export function hasAuthCallbackFragment(hash: string): boolean {
  const fragment = new URLSearchParams((hash || '').replace(/^#/, ''));
  return AUTH_CALLBACK_FRAGMENT_KEYS.some((key) => fragment.has(key)) || Boolean(currentCapturedAuthCallback());
}

export type AuthCallbackContext = {
  pathname: string;
  kind: 'implicit' | 'pkce' | 'recovery' | 'error' | 'other';
  exchange: boolean;
  recovery: boolean;
  codeExchange: boolean;
  tokenHash: boolean;
  flowId: boolean;
  errors: { error: string; error_description: string; error_code: string };
};

// This snapshot deliberately lives only in the current JavaScript realm. It is
// captured before Auth JS starts, so App can still recognize a callback after
// the SDK removes credentials. It is never written to Web Storage or a URL.
let capturedAuthCallback: AuthCallbackContext | null = null;

function authParameters(search: string, hash: string): URLSearchParams {
  const params = new URLSearchParams((hash || '').replace(/^#/, ''));
  new URLSearchParams(search || '').forEach((value, key) => params.set(key, value));
  return params;
}

function authCallbackKind(params: URLSearchParams, pathname: string): AuthCallbackContext['kind'] {
  const recovery = params.get('type') === 'recovery' || params.has('recovery');
  const hasError = ['error', 'error_description', 'error_code'].some((key) => params.has(key));
  const hasBearer = ['access_token', 'refresh_token', 'token_type', 'expires_in', 'expires_at', 'provider_token', 'provider_refresh_token'].some((key) => params.has(key));
  if (hasError) return 'error';
  if (hasBearer) return recovery ? 'recovery' : 'implicit';
  if (recovery || params.has('token_hash')) return 'recovery';
  if (params.has('code')) {
    const authPath = pathname === '/' || /^\/(?:login|sign-in|sign-up|staff\/accept)\/?$/.test(pathname);
    if (authPath || params.has('sb_flow_id')) return 'pkce';
  }
  return 'other';
}

/** Capture non-secret routing metadata before Supabase consumes the URL. */
export function captureAuthCallbackContext(search = '', hash = '', pathname = '/'): AuthCallbackContext | null {
  const rawCallback = AUTH_CALLBACK_QUERY_KEYS.some((key) => new URLSearchParams(search || '').has(key))
    || AUTH_CALLBACK_FRAGMENT_KEYS.some((key) => new URLSearchParams((hash || '').replace(/^#/, '')).has(key));
  if (!rawCallback) {
    capturedAuthCallback = null;
    return null;
  }
  const params = authParameters(search, hash);
  const kind = authCallbackKind(params, pathname);
  const hasBearerOrError = ['access_token', 'refresh_token', 'token_type', 'expires_in', 'expires_at', 'provider_token', 'provider_refresh_token', 'error', 'error_description', 'error_code']
    .some((key) => params.has(key));
  const authPath = pathname === '/' || /^\/(?:login|sign-in|sign-up|staff\/accept)\/?$/.test(pathname);
  // A code next to an unrelated bearer/error/document parameter is not enough
  // evidence to delete that code. A flow ID, or a code-only auth route, does
  // establish the callback shape without touching signed-document parameters.
  // A bare root code is ambiguous with signed-document links; explicit flow
  // correlation (or the existing non-root auth-route contract) is required.
  const codeExchange = params.has('code') && (
    params.has('sb_flow_id') || (!hasBearerOrError && authPath && pathname !== '/')
  );
  const tokenHash = params.has('token_hash') && (kind === 'recovery' || codeExchange || hasBearerOrError);
  const error = (key: 'error' | 'error_description' | 'error_code') => (params.get(key) || '').trim();
  capturedAuthCallback = {
    pathname,
    kind,
    exchange: kind === 'implicit' || kind === 'pkce',
    recovery: kind === 'recovery' || params.get('type') === 'recovery' || params.has('recovery'),
    codeExchange,
    tokenHash,
    flowId: params.has('sb_flow_id'),
    errors: { error: error('error'), error_description: error('error_description'), error_code: error('error_code') },
  };
  return capturedAuthCallback;
}

export function getCapturedAuthCallbackContext(): AuthCallbackContext | null {
  return capturedAuthCallback;
}

function currentCapturedAuthCallback(): AuthCallbackContext | null {
  if (!capturedAuthCallback) return null;
  const browserPath = typeof window !== 'undefined' && window.location?.pathname
    ? window.location.pathname
    : typeof location !== 'undefined' && location.pathname ? location.pathname : '';
  return !browserPath || browserPath === capturedAuthCallback.pathname ? capturedAuthCallback : null;
}

export function clearCapturedAuthCallbackContext(): void {
  capturedAuthCallback = null;
}

const AUTH_ERROR_KEYS = ['error', 'error_description', 'error_code'] as const;
const OAUTH_EXCHANGE_KEYS = ['code', 'access_token', 'refresh_token'] as const;

export function hasAuthErrorParams(search = '', hash = ''): boolean {
  const query = new URLSearchParams(search || '');
  const fragment = new URLSearchParams((hash || '').replace(/^#/, ''));
  const captured = currentCapturedAuthCallback();
  return AUTH_ERROR_KEYS.some((key) => query.has(key) || fragment.has(key))
    || AUTH_ERROR_KEYS.some((key) => Boolean(captured?.errors[key]));
}

/**
 * True only when the URL carries an active OAuth code/token exchange (and not a
 * password-recovery link or an OAuth error). Plain `?auth=signin|signup` mode
 * query flags return false so non-callback tabs never consume stale OAuth state.
 */
export function hasOAuthExchangeParams(search = '', hash = ''): boolean {
  if (hasAuthErrorParams(search, hash)) return false;
  const query = new URLSearchParams(search || '');
  const fragment = new URLSearchParams((hash || '').replace(/^#/, ''));
  const captured = currentCapturedAuthCallback();
  if (query.has('recovery') || fragment.get('type') === 'recovery' || captured?.recovery) return false;
  return captured?.exchange === true
    || OAUTH_EXCHANGE_KEYS.some((key) => query.has(key) || fragment.has(key));
}

export function readAuthUrlError(search = '', hash = ''): string {
  const query = new URLSearchParams(search || '');
  const fragment = new URLSearchParams((hash || '').replace(/^#/, ''));
  const captured = currentCapturedAuthCallback()?.errors;
  const description = (fragment.get('error_description') || query.get('error_description') || captured?.error_description || '').trim();
  if (description) return description;
  const code = (fragment.get('error') || query.get('error') || fragment.get('error_code') || query.get('error_code')
    || captured?.error || captured?.error_code || '').trim();
  if (!code) return '';
  if (code === 'access_denied') return 'Google sign-in was cancelled. You can try again or use email.';
  return code;
}

export function appendAuthErrorParams(targetPath: string, search = '', hash = ''): string {
  const query = new URLSearchParams(search || '');
  const fragment = new URLSearchParams((hash || '').replace(/^#/, ''));
  const captured = currentCapturedAuthCallback();
  const url = new URL(isSafeRelativePath(targetPath) ? targetPath : '/', 'https://nexora.invalid');
  for (const key of AUTH_ERROR_KEYS) {
    const value = fragment.get(key) || query.get(key) || captured?.errors[key];
    if (value && !url.searchParams.has(key)) url.searchParams.set(key, value);
  }
  return url.pathname + url.search + url.hash;
}

const TRANSIENT_CUSTOMER_AUTH_KEYS = [
  'auth',
  'code',
  'access_token',
  'refresh_token',
  'type',
  'error',
  'error_description',
  'error_code',
  'passwordUpdated',
  'recovery',
  'state',
  'sb',
  'ref',
];

export function cleanCustomerAppReturnPath(search = '', customerRef?: string | null): string {
  const params = new URLSearchParams(search || '');
  for (const key of TRANSIENT_CUSTOMER_AUTH_KEYS) params.delete(key);
  params.set('app', '1');
  if (customerRef !== undefined) {
    const normalized = (customerRef || '').trim().toUpperCase();
    if (normalized) params.set('customer_ref', normalized);
    else params.delete('customer_ref');
  }
  return `/?${params.toString()}`;
}

// Only these Supabase exchange fields are removed. In particular, `token` is
// the staff-invite credential, while `state`, `connect`, signatures and other
// document parameters are not auth-callback credentials and must survive.
const AUTH_CALLBACK_CREDENTIAL_KEYS = [
  'access_token', 'refresh_token', 'expires_in', 'expires_at', 'token_type',
  'provider_token', 'provider_refresh_token',
] as const;

/**
 * Remove credentials after Auth JS has finished its callback exchange. The
 * captured context is required so an unrelated URL containing `code` or
 * `token` is never scrubbed merely because those names occur in it.
 */
export function scrubAuthCallbackUrl(search = '', hash = '', pathname = '/'): string {
  const context = capturedAuthCallback;
  const original = `${pathname || '/'}${search || ''}${hash || ''}`;
  if (!context || context.pathname !== pathname || (context.kind === 'other' && !context.flowId)) return original;
  try {
    const url = new URL(original, 'https://nexora.invalid');
    const credentialKeys: string[] = [...AUTH_CALLBACK_CREDENTIAL_KEYS];
    if (context.flowId) credentialKeys.push('sb_flow_id');
    if (context.codeExchange) credentialKeys.push('code');
    if (context.tokenHash) credentialKeys.push('token_hash');
    for (const key of credentialKeys) url.searchParams.delete(key);
    const fragment = new URLSearchParams(url.hash.replace(/^#/, ''));
    const fragmentIsAuth = AUTH_CALLBACK_FRAGMENT_KEYS.some((key) => fragment.has(key))
      || credentialKeys.some((key) => fragment.has(key));
    if (fragmentIsAuth) {
      for (const key of credentialKeys) fragment.delete(key);
      const remaining = fragment.toString();
      url.hash = remaining ? `#${remaining}` : '';
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return original;
  }
}

/** Apply the post-exchange scrub without discarding React Router history state. */
export function applyAuthCallbackScrub(): void {
  if (typeof window === 'undefined' || !window.location || typeof window.history?.replaceState !== 'function') return;
  const browserLocation = window.location;
  const next = scrubAuthCallbackUrl(browserLocation.search, browserLocation.hash, browserLocation.pathname);
  const current = `${browserLocation.pathname}${browserLocation.search}${browserLocation.hash}`;
  if (next !== current) window.history.replaceState(window.history.state, '', next);
}

export type OAuthFlowKind = 'owner' | 'customer' | 'app' | 'invite';
export interface OAuthIntent {
  path: string;
  flow: OAuthFlowKind;
  savedAt: number;
}

const OAUTH_INTENT_KEY = 'studioflow_oauth_intent';
const OAUTH_INTENT_TTL_MS = 15 * 60 * 1000;
const OAUTH_FORWARDED_KEY = 'studioflow_oauth_callback_forwarded';
const OAUTH_FORWARDED_TTL_MS = 60 * 1000;

export function saveOAuthIntent(intent: { path: string; flow: OAuthFlowKind }): void {
  if (!isSafeRelativePath(intent.path)) return;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(OAUTH_INTENT_KEY, JSON.stringify({ ...intent, savedAt: Date.now() }));
    }
  } catch {
    // Storage may be unavailable in privacy-restricted environments.
  }
}

export function readOAuthIntent(): OAuthIntent | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(OAUTH_INTENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OAuthIntent> | null;
    if (
      !parsed ||
      !isSafeRelativePath(parsed.path) ||
      typeof parsed.savedAt !== 'number' ||
      Date.now() - parsed.savedAt > OAUTH_INTENT_TTL_MS
    ) {
      sessionStorage.removeItem(OAUTH_INTENT_KEY);
      return null;
    }
    const flow = parsed.flow === 'customer' || parsed.flow === 'app' || parsed.flow === 'invite' ? parsed.flow : 'owner';
    return { path: parsed.path, flow, savedAt: parsed.savedAt };
  } catch {
    return null;
  }
}

export function clearOAuthIntent(): void {
  try {
    if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(OAUTH_INTENT_KEY);
  } catch {
    // ignore
  }
}

/**
 * Records that root `/` just forwarded an active OAuth callback (`/?code=...`)
 * to `intent.path` in this tab so the destination mount recognizes the callback
 * even after `location.replace` drops the raw exchange query.
 */
export function markOAuthCallbackForwarded(): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(OAUTH_FORWARDED_KEY, String(Date.now()));
    }
  } catch {
    // ignore
  }
}

export function consumeOAuthCallbackForwarded(): boolean {
  try {
    if (typeof sessionStorage === 'undefined') return false;
    const raw = sessionStorage.getItem(OAUTH_FORWARDED_KEY);
    if (!raw) return false;
    sessionStorage.removeItem(OAUTH_FORWARDED_KEY);
    const savedAt = Number(raw);
    return Number.isFinite(savedAt) && Date.now() - savedAt <= OAUTH_FORWARDED_TTL_MS;
  } catch {
    return false;
  }
}

export interface PendingBookingFlowDraft {
  salonSlug: string;
  ids: string[];
  stylist: string;
  date: string;
  slot: any;
  branchId?: string;
  notes?: string;
  demo?: boolean;
  marketplace?: boolean;
  voiceAdvance?: boolean;
  savedAt: number;
}

const PENDING_BOOKING_FLOW_KEY = 'nexora_pending_booking_flow';
const PENDING_BOOKING_TTL_MS = 15 * 60 * 1000;

export function savePendingBookingFlow(draft: Omit<PendingBookingFlowDraft, 'savedAt'>): void {
  if (!draft.salonSlug) return;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(PENDING_BOOKING_FLOW_KEY, JSON.stringify({ ...draft, savedAt: Date.now() }));
    }
  } catch {
    // ignore
  }
}

export function consumePendingBookingFlow(demo = false): PendingBookingFlowDraft | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(PENDING_BOOKING_FLOW_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(PENDING_BOOKING_FLOW_KEY);
    const parsed = JSON.parse(raw) as Partial<PendingBookingFlowDraft> | null;
    if (
      !parsed ||
      typeof parsed.salonSlug !== 'string' ||
      !parsed.salonSlug ||
      Boolean(parsed.demo) !== Boolean(demo) ||
      typeof parsed.savedAt !== 'number' ||
      Date.now() - parsed.savedAt > PENDING_BOOKING_TTL_MS
    ) {
      return null;
    }
    return {
      salonSlug: parsed.salonSlug,
      ids: Array.isArray(parsed.ids) ? parsed.ids.filter((x): x is string => typeof x === 'string') : [],
      stylist: typeof parsed.stylist === 'string' && parsed.stylist ? parsed.stylist : 'any',
      date: typeof parsed.date === 'string' ? parsed.date : '',
      slot: parsed.slot && typeof parsed.slot === 'object' ? parsed.slot : null,
      branchId: typeof parsed.branchId === 'string' ? parsed.branchId : '',
      notes: typeof parsed.notes === 'string' ? parsed.notes : '',
      demo: Boolean(parsed.demo),
      ...(parsed.marketplace === true ? { marketplace: true } : {}),
      ...(parsed.voiceAdvance === true ? { voiceAdvance: true } : {}),
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export function clearPendingBookingFlow(): void {
  try {
    if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(PENDING_BOOKING_FLOW_KEY);
  } catch {
    // ignore
  }
}
