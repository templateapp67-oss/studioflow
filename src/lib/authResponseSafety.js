// Shared by browser navigation cleanup and Node/Workers response handling.
// Keep this file runtime-neutral JavaScript so direct Node fixtures do not need
// a TypeScript loader just to inspect a request URL.
const SENSITIVE_RESPONSE_KEYS = new Set([
  'token', 'access_token', 'refresh_token', 'code', 'state', 'connect',
  'token_hash', 'signature', 'sig', 'auth', 'recovery', 'invite',
  'passwordupdated', 'sb_flow_id', 'secret', 'key', 'error',
  'error_description', 'error_code', 'provider_token', 'provider_refresh_token',
  'expires_in', 'expires_at', 'token_type',
]);

export function hasSensitiveAuthParameters(value) {
  if (!value) return false;
  try {
    const queryStart = value.indexOf('?');
    const hashStart = value.indexOf('#');
    const query = queryStart >= 0
      ? value.slice(queryStart + 1, hashStart >= 0 ? hashStart : undefined)
      : hashStart >= 0 ? '' : value;
    const hash = hashStart >= 0 ? value.slice(hashStart + 1) : '';
    for (const raw of [query, hash]) {
      for (const key of new URLSearchParams(raw).keys()) {
        if (SENSITIVE_RESPONSE_KEYS.has(key.toLowerCase())) return true;
      }
    }
  } catch {
    return true;
  }
  return false;
}
