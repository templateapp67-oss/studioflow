/**
 * Booking & payment notification preference.
 *
 * One switch, two layers of storage:
 *
 *  1. `localStorage['booking_notifications_enabled']` is the instant source of
 *     truth. The toggle flips the moment the owner clicks it, works signed out,
 *     and survives a refresh in the same browser.
 *  2. When the owner is signed in, the same value is mirrored into
 *     `session.user.user_metadata.booking_notifications_enabled` through
 *     `supabase.auth.updateUser`, so the choice follows the account to another
 *     device.
 *
 * The account mirror is best-effort. A failed `updateUser` never rolls the
 * local toggle back — the owner's click is never silently undone — and the
 * failure is reported through `syncError` instead.
 *
 * `./supabase` is imported dynamically (inside the sync step, never at module
 * load) so this module can be imported by Node/SSR tests and the prerenderer,
 * where there is no browser session and no global `WebSocket`.
 *
 * Server-side consumers (Edge Functions that alert the owner) read the same
 * metadata key through `supabase/functions/_shared/bookingNotificationPreference.ts`.
 * Only an explicit `false` silences them, and the full sender audit lives in
 * docs/BOOKING-NOTIFICATION-CONSUMERS.md.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';

/** Web Storage key holding `'on'` / `'off'`. */
export const NOTIFICATION_PREFERENCE_KEY = 'booking_notifications_enabled';

/** Where the preference is mirrored on a signed-in account. */
export const NOTIFICATION_PREFERENCE_METADATA_KEY = 'booking_notifications_enabled';

/** Shown when the local switch saved but the account mirror failed. */
export const NOTIFICATION_SYNC_ERROR_MESSAGE =
  'Saved on this device, but could not sync to your account. Try again.';

/**
 * Shown when this browser refuses to store the choice (private mode, blocked
 * cookies, full quota). The switch is not a lie: it says plainly that the
 * setting will not survive a reload.
 */
export const NOTIFICATION_STORAGE_ERROR_MESSAGE =
  'This browser is blocking saved settings, so the change will not be remembered after you close or reload the page.';

/** Appended when the switch is on but the browser blocks notifications. */
export const NOTIFICATION_BLOCKED_MESSAGE =
  'Notifications enabled. Note: browser alerts are currently blocked in your browser settings.';

/**
 * Normalises a stored value to a boolean.
 * `'on'` / `'true'` / `'1'` / `'enabled'` / `'yes'` are on; everything else —
 * including unrecognised strings — is off, so a corrupted local value never
 * turns alerts on behind the owner's back.
 *
 * Note the deliberate asymmetry with the Edge guard
 * (`supabase/functions/_shared/bookingNotificationPreference.ts`): there an
 * unknown value means "no explicit choice" and the server fails OPEN so a salon
 * never silently loses a new-booking alert. Here, an unknown value means "this
 * browser has no opt-in", which keeps the switch OFF until the account value
 * (which the server does trust) arrives.
 */
export function parseNotificationPreference(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1;
  if (typeof value !== 'string') return false;
  const normalised = value.trim().toLowerCase();
  return normalised === 'on' || normalised === 'true' || normalised === '1'
    || normalised === 'enabled' || normalised === 'yes';
}

/** Serialises the preference for Web Storage. */
export function serializeNotificationPreference(enabled: boolean): 'on' | 'off' {
  return enabled ? 'on' : 'off';
}

/**
 * Reads the local preference. Guarded so restricted storage (Safari private
 * mode, blocked cookies) and Node/SSR never throw — they simply read `false`.
 */
export function readNotificationPreference(): boolean {
  try {
    if (typeof localStorage === 'undefined' || !localStorage?.getItem) return false;
    return parseNotificationPreference(localStorage.getItem(NOTIFICATION_PREFERENCE_KEY));
  } catch {
    return false;
  }
}

/** Writes the local preference. Never throws; returns whether the write landed. */
export function writeNotificationPreference(enabled: boolean): boolean {
  try {
    if (typeof localStorage === 'undefined' || !localStorage?.setItem) return false;
    localStorage.setItem(NOTIFICATION_PREFERENCE_KEY, serializeNotificationPreference(enabled));
    return true;
  } catch {
    return false;
  }
}

/**
 * Reads the mirror on the signed-in account. Returns `null` when the account
 * carries no value yet, so a fresh sign-in on a new device keeps the local
 * choice instead of being reset to `false`.
 */
export function readNotificationMetadata(session?: Session | null): boolean | null {
  const metadata = session?.user?.user_metadata as Record<string, unknown> | undefined;
  if (!metadata || !(NOTIFICATION_PREFERENCE_METADATA_KEY in metadata)) return null;
  const stored = metadata[NOTIFICATION_PREFERENCE_METADATA_KEY];
  if (stored === undefined || stored === null || stored === '') return null;
  // A hand-edited or legacy value that matches neither ON nor OFF is not a
  // decision: return null so it cannot flip the switch, and leave the local
  // choice alone. (The server guard applies the same rule, failing open.)
  if (typeof stored === 'boolean') return stored;
  if (typeof stored === 'number') return stored === 1 ? true : stored === 0 ? false : null;
  if (typeof stored !== 'string') return null;
  const normalised = stored.trim().toLowerCase();
  if (normalised === 'on' || normalised === 'true' || normalised === '1'
    || normalised === 'enabled' || normalised === 'yes') return true;
  if (normalised === 'off' || normalised === 'false' || normalised === '0'
    || normalised === 'disabled' || normalised === 'no') return false;
  return null;
}

/** What `Notification.permission` looks like without the browser API. */
export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

/** Reads `Notification.permission`, tolerating Node/SSR where the API is missing. */
export function readNotificationPermission(): NotificationPermissionState {
  try {
    if (typeof Notification === 'undefined') return 'unsupported';
    const permission = Notification.permission;
    return permission === 'granted' || permission === 'denied' ? permission : 'default';
  } catch {
    return 'unsupported';
  }
}

/**
 * Asks for browser notification permission when it has not been answered yet.
 * Returns the resulting state; a thrown/blocked request is reported as
 * `'denied'` so the caller can keep the toggle on and explain the block.
 */
export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof Notification === 'undefined') return 'unsupported';
  if (Notification.permission !== 'default') return readNotificationPermission();
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted' || result === 'denied') return result;
    return 'default';
  } catch {
    return 'denied';
  }
}

/**
 * Mirrors the preference onto the signed-in account. Dynamic import keeps
 * `./supabase` (and `@supabase/realtime-js`) out of Node/SSR module graphs.
 */
export async function syncNotificationPreference(enabled: boolean): Promise<void> {
  const { supabase } = await import('./supabase');
  const { error } = await supabase.auth.updateUser({
    data: { [NOTIFICATION_PREFERENCE_METADATA_KEY]: enabled },
  });
  if (error) throw error;
}

export interface NotificationPreferenceState {
  /** Current switch position. */
  enabled: boolean;
  /** True while the account mirror is in flight. */
  saving: boolean;
  /**
   * Non-empty when something could not be saved. Holds
   * `NOTIFICATION_STORAGE_ERROR_MESSAGE` when this browser refused the write and
   * `NOTIFICATION_SYNC_ERROR_MESSAGE` when the account mirror failed; the switch
   * never rolls back what the owner clicked.
   */
  syncError: string;
  /** True when the failure is the local device store, not the account mirror. */
  storageBlocked: boolean;
  /** One-line status for a live region ("Notifications enabled" / "… turned off"). */
  status: string;
  /** Explained block when alerts are on but the browser denies them. */
  permissionNote: string;
  /** Flips the switch, persists locally, asks for permission and syncs when signed in. */
  toggle: () => Promise<boolean>;
  /** Sets an explicit value (same pipeline as `toggle`). */
  setEnabled: (next: boolean) => Promise<boolean>;
  /** Re-runs a failed account mirror without changing the switch. */
  retrySync: () => Promise<void>;
}

/**
 * React binding for the switch. `session` decides whether the account mirror
 * runs; the local value is always read first so the control paints instantly
 * and behaves identically for signed-out visitors.
 */
export function useNotificationPreference(session?: Session | null): NotificationPreferenceState {
  const signedIn = Boolean(session?.user);
  const [enabled, setEnabledState] = useState<boolean>(() => readNotificationPreference());
  const [saving, setSaving] = useState(false);
  const [syncError, setSyncError] = useState('');
  const [storageBlocked, setStorageBlocked] = useState(false);
  const [permission, setPermission] = useState<NotificationPermissionState>(() => readNotificationPermission());
  const requestId = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // Two tabs (or the same owner on the workspace and on /notifications) must not
  // drift: `storage` events tell this tab that the other one changed the device
  // preference. Browser permission can also change outside the app (the owner
  // unblocks alerts in site settings), so re-read it when the page is shown.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const onStorage = (event: StorageEvent) => {
      if (event.key && event.key !== NOTIFICATION_PREFERENCE_KEY) return;
      setEnabledState(readNotificationPreference());
      setStorageBlocked(false);
      setSyncError('');
    };
    const onVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setPermission(readNotificationPermission());
    };
    window.addEventListener('storage', onStorage);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('storage', onStorage);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // A new account value (first sign-in on this device) seeds the local store;
  // the local choice otherwise wins so an offline click is never overwritten.
  useEffect(() => {
    if (!signedIn) return;
    const remote = readNotificationMetadata(session);
    if (remote === null) return;
    setEnabledState((current) => {
      if (current === remote) return current;
      const stored = readNotificationPreference();
      if (stored === current) {
        writeNotificationPreference(remote);
        return remote;
      }
      return current;
    });
  }, [signedIn, session?.user?.id, session?.user?.user_metadata?.[NOTIFICATION_PREFERENCE_METADATA_KEY]]);

  const apply = useCallback(async (next: boolean): Promise<boolean> => {
    const ticket = ++requestId.current;
    // A refused write must never leave "Notifications enabled" on screen with
    // nothing stored: the optimistic state stays (the owner's click is honoured
    // for this page) but the failure is reported instead of swallowed.
    const stored = writeNotificationPreference(next);
    setEnabledState(next);
    setStorageBlocked(!stored);
    setSyncError(stored ? '' : NOTIFICATION_STORAGE_ERROR_MESSAGE);

    let currentPermission = readNotificationPermission();
    if (next) {
      currentPermission = await requestNotificationPermission();
      if (mounted.current && ticket === requestId.current) setPermission(currentPermission);
    }

    // Signed out there is nothing to mirror: the device preference is the whole
    // state, and the switch stays on even if the browser blocks alerts.
    if (!signedIn) return true;

    setSaving(true);
    try {
      await syncNotificationPreference(next);
      if (mounted.current && ticket === requestId.current) setSyncError(stored ? '' : NOTIFICATION_STORAGE_ERROR_MESSAGE);
    } catch {
      // The local switch deliberately stays where the owner put it.
      if (mounted.current && ticket === requestId.current) {
        setSyncError(stored ? NOTIFICATION_SYNC_ERROR_MESSAGE : NOTIFICATION_STORAGE_ERROR_MESSAGE);
      }
    } finally {
      if (mounted.current && ticket === requestId.current) setSaving(false);
    }
    return true;
  }, [signedIn]);

  const toggle = useCallback(() => apply(!enabled), [apply, enabled]);

  const retrySync = useCallback(async () => {
    if (!signedIn) return;
    const ticket = ++requestId.current;
    setSaving(true);
    setSyncError('');
    // Re-attempt the device write too: storage that was blocked (private mode
    // turned off, space freed) should clear the warning instead of sticking.
    const stored = writeNotificationPreference(enabled);
    setStorageBlocked(!stored);
    try {
      await syncNotificationPreference(enabled);
      if (mounted.current && ticket === requestId.current) setSyncError(stored ? '' : NOTIFICATION_STORAGE_ERROR_MESSAGE);
    } catch {
      if (mounted.current && ticket === requestId.current) {
        setSyncError(stored ? NOTIFICATION_SYNC_ERROR_MESSAGE : NOTIFICATION_STORAGE_ERROR_MESSAGE);
      }
    } finally {
      if (mounted.current && ticket === requestId.current) setSaving(false);
    }
  }, [enabled, signedIn]);

  const blocked = enabled && permission === 'denied';
  const status = enabled
    ? blocked
      ? NOTIFICATION_BLOCKED_MESSAGE
      : 'Notifications enabled. Booking and payment alerts will arrive on this device.'
    : 'Notifications turned off. No booking or payment alerts will be sent to this device.';

  return {
    enabled,
    saving,
    syncError,
    storageBlocked,
    status,
    permissionNote: blocked ? NOTIFICATION_BLOCKED_MESSAGE : '',
    toggle,
    setEnabled: apply,
    retrySync,
  };
}
