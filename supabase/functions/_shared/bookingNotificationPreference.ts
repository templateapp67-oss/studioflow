// STUDIOFLOW — owner booking & payment alert preference (server side).
//
// The `/notifications` switch writes the owner's choice in two places:
//
//   * `localStorage['booking_notifications_enabled']` — this browser, instantly.
//   * `public.notification_preferences` — the account: one typed row per owner
//     with separate booking/reminder/payment flags, written by the browser
//     (src/lib/notificationPreferences.ts). Added in 20261204150100.
//   * `auth.users.raw_user_meta_data.booking_notifications_enabled` — the legacy
//     account copy, still mirrored by `supabase.auth.updateUser` for older
//     consumers. Read only as a fallback when the table has no row.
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

/** Typed preference table that supersedes the metadata copy. */
export const BOOKING_NOTIFICATION_PREFERENCE_TABLE = 'notification_preferences';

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
  db: {
    auth: { admin: { getUserById(id: string): Promise<OwnerLookupResponse> } };
    /** Supabase client surface used to read the typed preference table. */
    from?: (table: string) => {
      select(columns: string): {
        eq(column: string, value: string): {
          maybeSingle(): Promise<{
            data?: Record<string, unknown> | null;
            error?: { message?: string } | null;
          }>;
        };
      };
    };
  },
  ownerId: string | null | undefined,
): Promise<{ enabled: boolean; explicit: boolean }> {
  if (!ownerId || typeof ownerId !== 'string') return { enabled: true, explicit: false };

  // The typed table is authoritative when it has a row for this owner.
  if (typeof db.from === 'function') {
    try {
      const { data, error } = await db
        .from(BOOKING_NOTIFICATION_PREFERENCE_TABLE)
        .select('booking_enabled,reminder_enabled,payment_enabled')
        .eq('owner_id', ownerId)
        .maybeSingle();
      if (!error && data) {
        // An owner is alerted only if every category they opted into succeeds;
        // the switch writes all three together, so require all three true.
        const enabled =
          data.booking_enabled !== false &&
          data.reminder_enabled !== false &&
          data.payment_enabled !== false;
        return { enabled, explicit: true };
      }
    } catch {
      // Fall through to the metadata copy rather than dropping an alert.
    }
  }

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
