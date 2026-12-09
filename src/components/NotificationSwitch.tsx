/**
 * The one control owners use for booking & payment notifications.
 *
 * A single button with `role="switch"` and `aria-checked` — not a pair of
 * "enable"/"disable" buttons — so the state is obvious at a glance and
 * changes on one click. State, storage, permission and account sync all live
 * in `useNotificationPreference`; this component only renders them.
 */
import {
  NOTIFICATION_SYNC_ERROR_MESSAGE,
  useNotificationPreference,
  type NotificationPreferenceState,
} from '../lib/notificationPreferences';
import type { Session } from '@supabase/supabase-js';

export const NOTIFICATION_SWITCH_TESTID = 'notification-toggle';

/**
 * Headline of the switch. Kept identical on the workspace and on /notifications.
 * Short enough to sit on one line on a 320px phone next to its ON/OFF state.
 */
export const NOTIFICATION_SWITCH_LABEL = 'Notifications';

/** One-line scope note so "Notifications" is never ambiguous. */
export const NOTIFICATION_SWITCH_SCOPE = 'Bookings, reminders and payment alerts';

export function notificationSwitchLabel(enabled: boolean): string {
  return `${NOTIFICATION_SWITCH_LABEL}: ${enabled ? 'ON' : 'OFF'}`;
}

type Variant = 'compact' | 'page';

export interface NotificationSwitchProps {
  session?: Session | null;
  /** `compact` sits in the workspace toolbar; `page` fills the /notifications card. */
  variant?: Variant;
  /** Optional pre-bound preference state (lets /notifications share one instance). */
  preference?: NotificationPreferenceState;
  className?: string;
}

export function NotificationSwitch({ session, variant = 'compact', preference, className = '' }: NotificationSwitchProps) {
  const own = useNotificationPreference(preference ? null : session);
  const state = preference ?? own;
  const { enabled, loading, saving, syncError, storageBlocked, permissionError, status, retrySync, toggle } = state;
  const page = variant === 'page';

  return (
    <div
      className={page ? `flex flex-col gap-1.5 ${className}` : `inline-flex max-w-full flex-col gap-1 ${className}`}
      data-testid={`${NOTIFICATION_SWITCH_TESTID}-${variant}`}
    >
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label={notificationSwitchLabel(enabled)}
        aria-busy={loading || saving}
        data-testid={NOTIFICATION_SWITCH_TESTID}
        disabled={saving || loading}
        onClick={() => void toggle()}
        className={[
          'inline-flex min-h-11 items-center justify-between gap-3 rounded-xl border px-3 font-semibold transition-colors cursor-pointer',
          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600',
          'disabled:opacity-60 disabled:cursor-progress',
          page ? 'w-full py-2.5 text-sm' : 'py-1.5 text-xs',
          enabled
            ? 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100',
        ].join(' ')}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${enabled ? 'bg-emerald-600' : 'bg-slate-300'}`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${enabled ? 'translate-x-4.5' : 'translate-x-0.5'}`}
            />
          </span>
          <span className="truncate">
            {NOTIFICATION_SWITCH_LABEL}:
            {' '}
            <span data-testid="notification-toggle-value" className="font-bold">{enabled ? 'ON' : 'OFF'}</span>
          </span>
        </span>
        <span aria-hidden="true" className="shrink-0 text-[0.65rem] font-bold uppercase tracking-wide opacity-60">
          {loading ? 'Loading…' : saving ? 'Saving…' : ''}
        </span>
      </button>

      {page && (
        <p className="text-xs text-slate-500">{NOTIFICATION_SWITCH_SCOPE}</p>
      )}
      <p
        role="status"
        data-notification-status
        className={page
          ? `text-sm ${enabled ? 'text-emerald-800' : 'text-slate-600'}`
          : 'max-w-[42ch] text-[0.7rem] leading-tight ' + (enabled ? 'text-emerald-800' : 'text-slate-600')}
      >
        {loading ? 'Checking your saved preference…' : status}
      </p>
      {/* Permission is the one failure the owner must fix in browser settings,
          so it is guidance (not a red error) and it replaces the status line's
          claim that alerts are working. */}
      {permissionError && (
        <p role="alert" data-notification-permission className="rounded-lg bg-amber-50 px-2.5 py-2 text-xs leading-snug text-amber-900">
          {permissionError}
        </p>
      )}
      {syncError && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-red-700">
          <span>{syncError || NOTIFICATION_SYNC_ERROR_MESSAGE}</span>
          {/* Retrying cannot fix a blocked browser store; only the account mirror can retry. */}
          {!storageBlocked && (
            <button
              type="button"
              className="inline-flex min-h-11 items-center font-semibold underline cursor-pointer"
              onClick={() => void retrySync()}
            >
              Try again
            </button>
          )}
          {storageBlocked && (
            <span className="text-slate-600">Allow site data for this site, then switch it again.</span>
          )}
        </div>
      )}
    </div>
  );
}
