/**
 * Same-origin relative URL validation shared by browser navigation and the
 * storefront rewrite. Keep this module dependency-free: the server imports it
 * too, and nested applications must not need the root auth bundle.
 */

const SAFETY_BASE = 'https://nexora.invalid';
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

function unsafeAuthorityForm(value: string): boolean {
  return !value.startsWith('/')
    || value.startsWith('//')
    || value.includes('\\')
    || CONTROL_CHARACTERS.test(value)
    || /^[a-z][a-z0-9+.-]*:/i.test(value);
}

/**
 * Reject URL-authority tricks even when a parser does not decode them in the
 * same way as a browser or an upstream proxy. Only the path is decoded; query
 * values remain data and are not repeatedly decoded here.
 */
export function isSafeRelativePath(path: unknown): path is string {
  if (typeof path !== 'string' || unsafeAuthorityForm(path)) return false;
  const pathEnd = path.search(/[?#]/);
  const rawPath = pathEnd < 0 ? path : path.slice(0, pathEnd);
  let decoded = rawPath;
  // Two passes cover ordinary encoding and double-encoding without allowing an
  // unbounded decode loop on attacker-controlled input.
  for (let pass = 0; pass < 3; pass += 1) {
    if (unsafeAuthorityForm(decoded)) return false;
    let next: string;
    try { next = decodeURIComponent(decoded); } catch { return false; }
    if (next === decoded) break;
    decoded = next;
  }
  if (unsafeAuthorityForm(decoded)) return false;
  try {
    const parsed = new URL(path, SAFETY_BASE);
    return parsed.origin === SAFETY_BASE
      && parsed.username === ''
      && parsed.password === '';
  } catch {
    return false;
  }
}

/** Resolve a rewrite path without allowing an absolute or authority URL. */
export function resolveSafeRelativeUrl(value: string, origin: string): URL | null {
  const candidate = value.startsWith('/') ? value : `/${value}`;
  if (!isSafeRelativePath(candidate) || /^[a-z][a-z0-9+.-]*:/i.test(value)) return null;
  try {
    const base = new URL(origin);
    const resolved = new URL(candidate, base);
    return resolved.origin === base.origin ? resolved : null;
  } catch {
    return null;
  }
}
