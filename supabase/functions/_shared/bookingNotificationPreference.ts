// STUDIOFLOW — owner booking & payment alert preference (server side).
//
// The `/notifications` switch writes the owner's choice in two places:
//
//   * `localStorage['booking_notifications_enabled']` — this browser, instantly.
//   * `auth.users.raw_user_meta_data.booking_notifications_enabled` — the
//     account, mirrored by `supabase.auth.updateUser` (src/lib/notificationPreferences.ts).
//
// Anything that alerts the OWNER (a new booking, a reminder, a captured payment)
// must consult this module before sending, so switching the toggle OFF actually
// silences alerts instead of only changing a button. Customer-facing messages —
// booking confirmations, receipts, retention/WhatsApp reminders addressed to the
// customer — are a different consent and must NOT be gated on this value.
//
// The account value is the source of truth on the server: a device-local
// preference is invisible to Edge Functions, and treating a missing value as
// "off" would silently drop alerts for every owner who never opened the switch.
// Only an explicit `false` disables. The sender audit and the classification
// contract live in docs/BOOKING-NOTIFICATION-CONSUMERS.md and are enforced by
// scripts/verify-booking-notification-guard.mjs.

export const BOOKING_NOTIFICATION_METADATA_KEY = 'booking_notifications_enabled';

/**
 * Normalises the stored metadata value.
 *
 * Accepts the browser's `'on'`/`'off'` strings as well as real booleans, so the
 * Edge and browser layers agree. `undefined`, `null`, `''` and any unrecognised
 * value mean "no explicit choice" → `null` (treated as enabled by callers).
 */
export function parseBookingNotificationPreference(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1 ? true : value === 0 ? false : null;
  if (typeof value !== 'string') return null;
  const normalised = value.trim().toLowerCase();
  if (['on', 'true', '1', 'enabled', 'yes'].includes(normalised)) return true;
  if (['off', 'false', '0', 'disabled', 'no'].includes(normalised)) return false;
  return null;
}

/**
 * Reads the preference from a Supabase user object (`auth.users` row,
 * `getUserById().data.user`, or a `profiles` join exposing `user_metadata` /
 * `raw_user_meta_data`). Returns `null` when the account has no explicit value.
 */
export function readBookingNotificationPreference(user: unknown): boolean | null {
  if (!user || typeof user !== 'object') return null;
  const record = user as Record<string, unknown>;
  const metadata = (record.user_metadata ?? record.raw_user_meta_data ?? record.metadata) as
    | Record<string, unknown>
    | undefined;
  if (!metadata || typeof metadata !== 'object') return null;
  if (!(BOOKING_NOTIFICATION_METADATA_KEY in metadata)) return null;
  return parseBookingNotificationPreference(metadata[BOOKING_NOTIFICATION_METADATA_KEY]);
}

/**
 * The single decision the senders ask: may this owner receive a booking/payment
 * alert right now? Fail-open on anything unknown — an unreadable account must
 * not silently drop a salon's new-booking alert; only an explicit `false` does.
 */
export function ownerBookingAlertsEnabled(user: unknown): boolean {
  return readBookingNotificationPreference(user) !== false;
}

/** Value shape returned by Supabase service-role `auth.admin.getUserById`. */
export interface OwnerLookupResponse {
  data?: { user?: { id?: string; user_metadata?: Record<string, unknown> } | null } | null;
  error?: { message?: string } | null;
}

/**
 * Resolves the preference for an owner id through the service-role client.
 *
 * `db` is a Supabase client (`createClient(url, serviceRoleKey)`); it is typed
 * structurally so this module compiles in the Edge Deno runtime, the Node
 * typecheck and the verification bundles alike. Lookup failures fail open and
 * say so, because losing an alert is worse than one extra alert.
 */
export async function resolveOwnerBookingAlerts(
  db: { auth: { admin: { getUserById(id: string): Promise<OwnerLookupResponse> } } },
  ownerId: string | null | undefined,
): Promise<{ enabled: boolean; explicit: boolean }> {
  if (!ownerId || typeof ownerId !== 'string') return { enabled: true, explicit: false };
  try {
    const { data, error } = await db.auth.admin.getUserById(ownerId);
    if (error) return { enabled: true, explicit: false };
    const preference = readBookingNotificationPreference(data?.user);
    return { enabled: preference !== false, explicit: preference !== null };
  } catch {
    return { enabled: true, explicit: false };
  }
}

/**
 * The alert categories this preference covers. Kept here so a sender logs the
 * same reason string the UI promises ("Booking and payment alert").
 */
export const BOOKING_NOTIFICATION_CATEGORIES = ['booking', 'reminder', 'payment'] as const;
export type BookingNotificationCategory = (typeof BOOKING_NOTIFICATION_CATEGORIES)[number];

/** Stable log reason used when a send is skipped because the owner opted out. */
export function suppressedReason(category: BookingNotificationCategory): string {
  return `owner_booking_notifications_disabled:${category}`;
}
