/**
 * Helpers for the device-pairing deep link created by `BusinessNotificationLink`.
 *
 * The link is `<origin>/notifications/#connect=<64 hex>` (see
 * `notificationConnectUrl`). Keeping the path and token parsing here — free of
 * React and of `window` — lets `App.tsx` route the deep link before the storefront
 * resolver claims the path, and lets the verifiers exercise the parsing rules
 * without a browser.
 */

/**
 * Path segment of the pairing screen. `/notifications/` and `/notifications`
 * both match. `BusinessNotificationLink` is the single declaration site (the
 * wiring suite pins it there); Vite serves one module graph, so the App route
 * and the parser simply read the same string.
 */
export { NOTIFICATION_CONNECT_PATH } from '../components/BusinessNotificationLink';

/**
 * One-time token minted by `nexora_create_notification_link()`: 64 hex
 * characters. The fragment is never sent to a server, so it cannot leak through
 * Referer headers or access logs.
 */
export const NOTIFICATION_CONNECT_TOKEN_PATTERN = /^[a-f0-9]{64}$/i;

/** True for `/notifications`, `/notifications/` and any deeper subpath. */
export function isNotificationConnectPath(pathname?: string | null): boolean {
  const raw = String(pathname ?? '').trim();
  if (!raw.startsWith('/')) return false;
  const collapsed = raw.replace(/\/{2,}/g, '/').toLowerCase();
  const normalised = collapsed.length > 1 ? collapsed.replace(/\/+$/, '') : collapsed;
  return normalised === '/notifications';
}

/**
 * Reads `#connect=<token>` from a location hash. Returns `''` when the fragment
 * is missing or the token is malformed, so callers can render an honest error
 * instead of trusting an arbitrary string.
 */
export function readNotificationConnectToken(hash?: string | null): string {
  const raw = String(hash ?? '').replace(/^#/, '');
  if (!raw) return '';
  const params = new URLSearchParams(raw);
  const token = (params.get('connect') || '').trim();
  if (!token || !NOTIFICATION_CONNECT_TOKEN_PATTERN.test(token)) return '';
  return token.toLowerCase();
}

/** Groups the 64-hex token into 8-character blocks so it can be read aloud or typed. */
export function formatNotificationConnectToken(token: string): string {
  const value = String(token || '').trim().toLowerCase();
  if (!NOTIFICATION_CONNECT_TOKEN_PATTERN.test(value)) return '';
  return value.replace(/(.{8})/g, '$1 ').trim();
}
