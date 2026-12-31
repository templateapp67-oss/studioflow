import { isSafeRelativePath } from './urlSafety';
import { hasSensitiveAuthParameters } from './authResponseSafety.js';

export { hasSensitiveAuthParameters } from './authResponseSafety.js';

/**
 * Credential fields used by Supabase implicit, PKCE and recovery callbacks.
 * These are unambiguous even when they occur next to a document parameter.
 * `code` and `token_hash` need callback context; see below.
 */
const AUTH_CREDENTIAL_KEYS = new Set([
  'access_token', 'refresh_token', 'expires_in', 'expires_at', 'token_type',
  'provider_token', 'provider_refresh_token', 'token_hash', 'sb_flow_id',
]);

const AUTH_ERROR_KEYS = new Set(['error', 'error_description', 'error_code']);
const DOCUMENT_PARAMETER_KEYS = new Set(['token', 'signature', 'sig', 'connect']);
const AUTH_PATHS = new Set(['/login', '/sign-in', '/sign-up', '/signup', '/staff/accept']);

export type AuthNavigationOptions = {
  /** Path used to classify a bare code as an auth callback or a document code. */
  pathname?: string;
  /** Remove provider error fields from an outgoing navigation as well. */
  removeErrors?: boolean;
  /** Explicitly identify a correlated PKCE code exchange. */
  codeExchange?: boolean;
};

function normalizedPath(pathname: string | undefined): string {
  const value = (pathname || '/').replace(/\/+$/, '');
  return value || '/';
}

function parameters(url: URL): URLSearchParams {
  const combined = new URLSearchParams(url.hash.replace(/^#/, ''));
  url.searchParams.forEach((value, key) => combined.set(key, value));
  return combined;
}

function hasParameter(params: URLSearchParams, names: Set<string>): boolean {
  for (const key of params.keys()) {
    if (names.has(key.toLowerCase())) return true;
  }
  return false;
}

function deleteParameter(params: URLSearchParams, names: Set<string>): boolean {
  let removed = false;
  for (const key of [...params.keys()]) {
    if (names.has(key.toLowerCase())) {
      params.delete(key);
      removed = true;
    }
  }
  return removed;
}

function fragmentKey(segment: string): string {
  const raw = segment.split('=', 1)[0].replace(/\+/g, ' ');
  try { return decodeURIComponent(raw).toLowerCase(); } catch { return raw.toLowerCase(); }
}

function cleanFragment(rawHash: string, names: Set<string>): string {
  if (!rawHash) return '';
  // A plain anchor (#book) is not a parameter string. Filtering it through
  // URLSearchParams would incorrectly turn it into #book=.
  if (!rawHash.includes('=') && !rawHash.includes('&')) {
    return names.has(fragmentKey(rawHash)) ? '' : rawHash;
  }
  const kept = rawHash.split('&').filter((segment) => !names.has(fragmentKey(segment)));
  return kept.join('&');
}

function shouldRemoveCode(url: URL, options: AuthNavigationOptions, combined: URLSearchParams): boolean {
  if (options.codeExchange || hasParameter(combined, new Set(['sb_flow_id']))) return true;
  const pathname = normalizedPath(options.pathname || url.pathname);
  if (pathname === '/' || !AUTH_PATHS.has(pathname)) return false;
  // A code beside an explicit document/invite credential is ambiguous. Do not
  // let an error or bearer field turn that document code into an auth secret.
  if (hasParameter(combined, DOCUMENT_PARAMETER_KEYS)) return false;
  const hasBearerOrError = hasParameter(combined, new Set([
    'access_token', 'refresh_token', 'token_type', 'expires_in', ...AUTH_ERROR_KEYS,
  ]));
  return !hasBearerOrError;
}

function cleanUrl(url: URL, options: AuthNavigationOptions): URL {
  const combined = parameters(url);
  const remove = new Set(AUTH_CREDENTIAL_KEYS);
  if (options.removeErrors !== false) {
    for (const key of AUTH_ERROR_KEYS) remove.add(key);
  }
  if (shouldRemoveCode(url, options, combined)) remove.add('code');

  const queryRemoved = deleteParameter(url.searchParams, remove);
  const rawHash = url.hash.replace(/^#/, '');
  const remainingHash = cleanFragment(rawHash, remove);
  if (queryRemoved) url.search = url.searchParams.toString() ? `?${url.searchParams.toString()}` : '';
  if (remainingHash !== rawHash) url.hash = remainingHash ? `#${remainingHash}` : '';
  return url;
}

/**
 * Validate and clean a same-origin relative navigation target. Unsafe absolute,
 * protocol-relative, backslash and encoded-authority forms return `null`.
 * Unrelated query and fragment parameters are deliberately retained.
 */
export function safeAuthNavigationTarget(target: unknown, options: AuthNavigationOptions = {}): string | null {
  if (!isSafeRelativePath(target)) return null;
  try {
    const url = new URL(target, 'https://nexora.invalid');
    cleanUrl(url, options);
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

/**
 * Clean an already validated absolute/current URL without changing its origin.
 * This is used by reload helpers; it never accepts an arbitrary external URL.
 */
export function cleanCurrentAuthUrl(href: string, options: AuthNavigationOptions = {}): string {
  try {
    const url = new URL(href);
    cleanUrl(url, options);
    return url.href;
  } catch {
    return href;
  }
}
