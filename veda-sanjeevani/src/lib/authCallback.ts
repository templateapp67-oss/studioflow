/** Post-exchange URL cleanup for the standalone Veda admin SPA. */

const CREDENTIAL_KEYS = [
  'access_token', 'refresh_token', 'expires_in', 'expires_at', 'token_type',
  'provider_token', 'provider_refresh_token',
] as const;

let captured = false;
let capturedPath = '';
let capturedCodeExchange = false;
let capturedTokenHash = false;

function parameters(search: string, hash: string): URLSearchParams {
  const result = new URLSearchParams(hash.replace(/^#/, ''));
  new URLSearchParams(search).forEach((value, key) => result.set(key, value));
  return result;
}

/** Capture only shapes this PKCE admin client can actually consume. */
export function captureAuthCallback(search: string, hash: string, pathname: string): void {
  const params = parameters(search, hash);
  const adminPath = pathname === '/admin' || pathname === '/admin/' || pathname.startsWith('/admin/');
  const bearerOrError = ['access_token', 'refresh_token', 'token_type', 'expires_in', 'error', 'error_description', 'error_code']
    .some((key) => params.has(key));
  captured = bearerOrError || (adminPath && (params.has('code') || params.has('token_hash')));
  capturedPath = captured ? pathname : '';
  capturedCodeExchange = captured && adminPath && params.has('code') && (
    params.has('sb_flow_id') || !bearerOrError
  );
  capturedTokenHash = captured && params.has('token_hash') && (adminPath || bearerOrError);
}

export function scrubAuthCallbackUrl(search: string, hash: string, pathname: string): string {
  const original = `${pathname}${search}${hash}`;
  if (!captured || capturedPath !== pathname) return original;
  try {
    const url = new URL(original, 'https://veda.invalid');
    const credentialKeys: string[] = [...CREDENTIAL_KEYS];
    if (capturedCodeExchange) credentialKeys.push('code', 'sb_flow_id');
    if (capturedTokenHash) credentialKeys.push('token_hash');
    for (const key of credentialKeys) url.searchParams.delete(key);
    const fragment = new URLSearchParams(url.hash.replace(/^#/, ''));
    if (credentialKeys.some((key) => fragment.has(key)) || fragment.has('error') || fragment.has('error_description')) {
      for (const key of credentialKeys) fragment.delete(key);
      const remaining = fragment.toString();
      url.hash = remaining ? `#${remaining}` : '';
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return original;
  }
}

export function applyAuthCallbackScrub(): void {
  if (typeof window === 'undefined' || !window.location || typeof window.history?.replaceState !== 'function') return;
  const browserLocation = window.location;
  const next = scrubAuthCallbackUrl(browserLocation.search, browserLocation.hash, browserLocation.pathname);
  const current = `${browserLocation.pathname}${browserLocation.search}${browserLocation.hash}`;
  if (next !== current) window.history.replaceState(window.history.state, '', next);
}

/** Test/reset hook for the singleton browser client lifecycle. */
export function resetAuthCallbackCapture(): void {
  captured = false;
  capturedPath = '';
  capturedCodeExchange = false;
  capturedTokenHash = false;
}
