/**
 * Structured client error reporting. Sends only a stable `kind`, the route
 * path, and a timestamp to POST /api/client-error — never error messages,
 * stacks, or user data (the server re-validates and logs via safeLogger).
 * No-ops in development and after the first report per kind per minute, so a
 * render loop cannot flood the endpoint.
 */
const lastSent = new Map<string, number>();

export function reportError(kind: 'app_render' | 'section_render' | 'unhandled_rejection' | 'window_error'): void {
  if (import.meta.env?.DEV) return;
  const now = Date.now();
  if (now - (lastSent.get(kind) || 0) < 60_000) return;
  lastSent.set(kind, now);
  try {
    void fetch('/api/client-error', {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, path: window.location.pathname, at: new Date(now).toISOString() }),
      signal: AbortSignal.timeout(5_000),
    }).catch(() => {});
  } catch { /* reporting must never break the app */ }
}

let installed = false;
/** Global hooks for failures React boundaries cannot catch. Call once (main.tsx). */
export function installClientErrorReporting(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('unhandledrejection', () => reportError('unhandled_rejection'));
  window.addEventListener('error', () => reportError('window_error'));
}
