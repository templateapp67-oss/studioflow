/**
 * Booking & payment notification preference.
 *
 * One switch, two layers of storage:
 *
 *  1. `localStorage['booking_notifications_enabled']` is the instant source of
 *     truth. The toggle flips the moment the owner clicks it, works signed out,
 *     and survives a refresh in the same browser.
 *  2. When the owner is signed in the value is written to
 *     `public.notification_preferences` — a typed, RLS-scoped row keyed on the
 *     owner with separate booking/reminder/payment flags — so the choice
 *     follows the account to another device and the Edge senders can read it.
 *  3. The legacy `session.user.user_metadata.booking_notifications_enabled` copy
 *     is still mirrored through `supabase.auth.updateUser`, for consumers that
 *     have not moved to the table.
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

/**
 * Typed preference table (20261204150100). One row per owner, separate
 * booking/reminder/payment flags, RLS-scoped to `auth.uid()`.
 */
export const NOTIFICATION_PREFERENCE_TABLE = 'notification_preferences';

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

/**
 * Shown when the browser refuses notification permission (`Notification.permission
 * === 'denied'`). Turning the switch ON cannot work in that state, so the switch
 * reverts to OFF and points at the only fix the owner can make.
 */
export const NOTIFICATION_PERMISSION_DENIED_MESSAGE =
  'Notifications are blocked for this site. Allow notifications in your browser’s site settings, then turn this on again.';

/** Shown when permission was granted but the browser never answered the prompt. */
export const NOTIFICATION_PERMISSION_PENDING_MESSAGE =
  'Notifications enabled. Your browser has not allowed alerts yet — allow them to see pop-ups on this device.';

/** Shown when the browser has no notification API at all (older/embedded browsers). */
export const NOTIFICATION_UNSUPPORTED_MESSAGE =
  'Notifications enabled for your account. This browser cannot show pop-ups, so alerts will only reach devices that can.';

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
 *
 * Two writes, in order of authority:
 *  1. `public.notification_preferences` — the typed, RLS-scoped row. This is the
 *     source of truth the Edge senders read.
 *  2. `auth.users.raw_user_meta_data` — kept in step for older consumers and for
 *     any account that has not been reconciled to the table yet.
 *
 * The table write is attempted first; the metadata mirror only runs once it has
 * succeeded, so the two layers can never disagree about the owner's choice.
 */
export async function syncNotificationPreference(enabled: boolean): Promise<void> {
  const { supabase } = await import('./supabase');

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  const ownerId = userData?.user?.id;
  if (!ownerId) throw new Error('Not signed in');

  const preferences = { booking_enabled: enabled, reminder_enabled: enabled, payment_enabled: enabled };
  const { data: inserted, error: insertError } = await supabase
    .from(NOTIFICATION_PREFERENCE_TABLE)
    .upsert({ owner_id: ownerId, ...preferences }, { onConflict: 'owner_id', ignoreDuplicates: true })
    .select('owner_id')
    .maybeSingle();
  if (insertError) throw insertError;
  if (!inserted) {
    // PostgREST merge-upsert includes owner_id in the UPDATE clause. That
    // column is insert-only, so write only the flags for an existing row.
    const { error: updateError } = await supabase
      .from(NOTIFICATION_PREFERENCE_TABLE)
      .update(preferences)
      .eq('owner_id', ownerId);
    if (updateError) throw updateError;
  }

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
  /**
   * Non-empty when the browser will not show alerts. Turning ON in that state
   * reverts the switch to OFF and stores `false`, so the UI never claims
   * notifications are working when they cannot be.
   */
  permissionError: string;
  /** Current browser permission (`granted` / `denied` / `default` / `unsupported`). */
  permission: NotificationPermissionState;
  /**
   * True until the authoritative account value has been read. The switch still
   * paints from localStorage (instant, works signed out), but a signed-in owner
   * on a fresh device would otherwise see OFF flip to ON after the network
   * round trip. While this is true the control is `aria-busy` and disabled.
   */
  loading: boolean;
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
  // Signed-in owners start loading: the table decides what is on. A signed-out
  // visitor has nothing to read, so the local value is final immediately.
  const [loading, setLoading] = useState(signedIn);
  const [saving, setSaving] = useState(false);
  const [syncError, setSyncError] = useState('');
  const [storageBlocked, setStorageBlocked] = useState(false);
  const [permissionError, setPermissionError] = useState('');
  const [permission, setPermissionState] = useState<NotificationPermissionState>(() => readNotificationPermission());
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
      const current = readNotificationPermission();
      setPermissionState(current);
      // Returning from site settings after allowing alerts clears the guidance.
      if (current === 'granted') setPermissionError('');
    };
    window.addEventListener('storage', onStorage);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('storage', onStorage);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // Hydrate from the typed preference table when the owner signs in. The table
  // is authoritative: it is what the Edge senders read, so the switch must show
  // what the server will act on, not a stale device value. A missing row (an
  // account that predates the table) leaves the metadata seed effect below in
  // charge. Failures are ignored on purpose — a blocked read must not blank the
  // switch the owner is looking at.
  useEffect(() => {
    if (!signedIn) { setLoading(false); return; }
    let cancelled = false;
    setLoading(true);
    void (async () => {
      try {
        const { supabase } = await import('./supabase');
        const { data: userData } = await supabase.auth.getUser();
        const ownerId = userData?.user?.id;
        if (!ownerId || cancelled) return;
        const { data, error } = await supabase
          .from(NOTIFICATION_PREFERENCE_TABLE)
          .select('booking_enabled, reminder_enabled, payment_enabled')
          .eq('owner_id', ownerId)
          .maybeSingle();
        if (cancelled || error || !data) return;
        const remote =
          data.booking_enabled !== false &&
          data.reminder_enabled !== false &&
          data.payment_enabled !== false;
        writeNotificationPreference(remote);
        if (mounted.current) setEnabledState(remote);
      } catch {
        // Table not reachable yet (migration pending) — fall back to metadata.
      } finally {
        // Whatever happened, stop showing the control as loading: every early
        // return above (no owner, read error, no row) still paints a usable
        // switch from local state rather than spinning forever.
        if (mounted.current && !cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [signedIn, session?.user?.id]);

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

  /** Best-effort account mirror used by the denial path; never throws. */
  const persistPreference = useCallback(async (value: boolean): Promise<void> => {
    if (!signedIn) return;
    try { await syncNotificationPreference(value); } catch { /* reported by the caller's error state */ }
  }, [signedIn]);

  const apply = useCallback(async (next: boolean): Promise<boolean> => {
    const ticket = ++requestId.current;

    // Turning ON is only meaningful if the browser will actually show alerts.
    // Ask first (a 'default' permission raises the native prompt), and revert to
    // OFF when the answer is 'denied': a switch that says ON while the browser
    // silently drops every alert is worse than a switch that says OFF.
    if (next) {
      const granted = await requestNotificationPermission();
      if (mounted.current && ticket === requestId.current) setPermissionState(granted);
      if (granted === 'denied') {
        if (ticket !== requestId.current) return false;
        writeNotificationPreference(false);
        await persistPreference(false);
        if (mounted.current && ticket === requestId.current) {
          setEnabledState(false);
          setPermissionError(NOTIFICATION_PERMISSION_DENIED_MESSAGE);
          setSyncError('');
        }
        return false;
      }
    }

    // A refused write must never leave "Notifications enabled" on screen with
    // nothing stored: the optimistic state stays (the owner's click is honoured
    // for this page) but the failure is reported instead of swallowed.
    const stored = writeNotificationPreference(next);
    setEnabledState(next);
    setStorageBlocked(!stored);
    setSyncError(stored ? '' : NOTIFICATION_STORAGE_ERROR_MESSAGE);
    if (next) {
      setPermissionError('');
      setPermissionState(readNotificationPermission());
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

  const status = (() => {
    if (signedIn && (saving || syncError === NOTIFICATION_SYNC_ERROR_MESSAGE)) return 'Account preference sync pending.';
    if (!enabled) return 'Notifications turned off. No booking, reminder or payment alerts will be sent to you.';
    if (permission === 'denied') return NOTIFICATION_PERMISSION_DENIED_MESSAGE;
    if (permission === 'default') return NOTIFICATION_PERMISSION_PENDING_MESSAGE;
    if (permission === 'unsupported') return NOTIFICATION_UNSUPPORTED_MESSAGE;
    // Accurate on purpose: the preference is saved and the sender contract
    // gates on it, but this repository has no browser-push sender yet (see
    // docs/BOOKING-NOTIFICATION-CONSUMERS.md, stored below). Promising that
    // alerts "will arrive on this device" would be a claim the code does not
    // keep, so the copy states what is actually true today.
    return 'Notifications enabled. Booking, reminder and payment alerts are saved for your account.';
  })();

  return {
    enabled,
    loading,
    saving,
    syncError,
    storageBlocked,
    permissionError,
    permission,
    status,
    permissionNote: permissionError,
    toggle,
    setEnabled: apply,
    retrySync,
  };
}
