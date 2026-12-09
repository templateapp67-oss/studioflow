import { useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { applyNoIndexMetadata } from '../lib/publicSeo';
import {
  formatNotificationConnectToken,
  readNotificationConnectToken,
} from '../lib/notificationConnect';
import { NOTIFICATION_SWITCH_LABEL, NotificationSwitch } from './NotificationSwitch';
import { useNotificationPreference } from '../lib/notificationPreferences';

/**
 * `/notifications` — the owner-facing notification screen.
 *
 * The primary control is the single-click `Booking & Payment Notifications:
 * ON / OFF` switch. The device-pairing deep link
 * (`/notifications/#connect=<64 hex>`) that `BusinessNotificationLink` creates
 * still lands here, but pairing is the secondary story: the one-time code is
 * shown under "Connect another device", and the page works with or without a
 * fragment.
 *
 * The token is a gift for the Nexora device app; this page never stores or
 * transmits it. It fails honestly when the fragment is malformed.
 */
export const NOTIFICATION_CONNECT_TESTID = 'notification-connect';

export function NotificationConnectPage({ session }: { session?: Session | null }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [pairingOpen, setPairingOpen] = useState(false);
  const [pairingDone, setPairingDone] = useState(false);
  const preference = useNotificationPreference(session);

  // The fragment is read once: it holds a one-time secret, and re-reading it on
  // every render would keep the full token in component state unnecessarily.
  const token = useMemo(
    () => readNotificationConnectToken(typeof window === 'undefined' ? '' : window.location.hash),
    [],
  );
  const formatted = formatNotificationConnectToken(token);
  const hasConnectFragment = useMemo(
    () => /(^#|&)connect=/.test(String(typeof window === 'undefined' ? '' : window.location.hash || '')),
    [],
  );
  // Only the "pairing failed" banner is a failure. A plain visit to
  // /notifications is a normal trip to the notification settings.
  const incompleteLink = !token && hasConnectFragment;

  useEffect(() => {
    applyNoIndexMetadata('Booking & payment notifications');
  }, []);

  /**
   * Removes the one-time token from the address bar once the owner is done.
   * The fragment is a bearer secret: leaving it in the URL keeps it in browser
   * history, in a shared copy/paste, and in any screen recording. The page keeps
   * working (it is the notification settings screen), just without the code.
   */
  const forgetToken = () => {
    try {
      if (typeof window === 'undefined' || typeof history === 'undefined') return;
      const url = `${window.location.pathname}${window.location.search}`;
      history.replaceState(null, '', url);
    } catch { /* history may be locked down; the code is still only in this tab */ }
    setPairingDone(true);
    setRevealed(false);
  };

  const copy = async () => {
    setCopyError('');
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        throw new Error('Copying is not available in this browser. Select the code below and copy it manually.');
      }
      await navigator.clipboard.writeText(token);
      setCopied(true);
    } catch (cause) {
      setCopied(false);
      setCopyError(cause instanceof Error ? cause.message : 'The code could not be copied. Select it and copy manually.');
    }
  };

  const header = (
    <header className="mx-auto mb-5 flex max-w-lg items-center justify-between">
      <a href="/" className="text-xl font-bold text-slate-900">Nexora</a>
      <a href="/" className="text-sm text-slate-600 underline">Back to workspace</a>
    </header>
  );

  const pairingSection = token ? (
    <section
      id="connect-another-device"
      className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-3"
      data-testid="notification-pairing"
    >
      <details open={pairingOpen} onToggle={(event) => setPairingOpen((event.currentTarget as HTMLDetailsElement).open)}>
        <summary className="cursor-pointer select-none text-sm font-semibold text-slate-900">
          Connect another device
        </summary>
        <p className="mb-3 mt-2 text-sm text-slate-700">
          Use this one-time code in the Nexora app on the device that should receive booking alerts. It works once
          and expires shortly, so finish pairing now.
        </p>

        <p role="status" className="mb-1 text-xs font-semibold uppercase tracking-wide text-emerald-700">
          Connection code ready
        </p>
        <div className="mb-3 rounded-xl border border-slate-200 bg-white p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Connection code</p>
          <code
            className="block break-all font-mono text-sm leading-6 text-slate-900"
            data-testid="notification-connect-token"
          >
            {revealed ? formatted : `${token.slice(0, 8)}${'•'.repeat(48)}${token.slice(-8)}`}
          </code>
          <div className="mt-3 flex flex-wrap gap-3">
            <button
              type="button"
              className="primary-action inline-flex min-h-11 items-center justify-center px-4"
              onClick={() => void copy()}
            >
              {copied ? 'Copied' : 'Copy connection code'}
            </button>
            <button
              type="button"
              className="secondary-action inline-flex min-h-11 items-center justify-center px-4"
              onClick={() => setRevealed((value) => !value)}
              aria-pressed={revealed}
            >
              {revealed ? 'Hide code' : 'Show full code'}
            </button>
            <button
              type="button"
              className="secondary-action inline-flex min-h-11 items-center justify-center px-4"
              onClick={forgetToken}
              data-testid="notification-pairing-done"
            >
              I’m done — remove code
            </button>
          </div>
          {pairingDone && (
            <p role="status" className="mt-2 text-sm text-emerald-700">
              Code removed from this page. If you still need it, create a new link from your workspace.
            </p>
          )}
          {copied && <p role="status" className="mt-2 text-sm text-emerald-700">Code copied to this device.</p>}
          {copyError && <p role="alert" className="mt-2 text-sm text-red-700">{copyError}</p>}
        </div>

        <h2 className="mb-2 text-sm font-semibold text-slate-900">Finish pairing on your phone</h2>
        <ol className="mb-3 list-decimal space-y-2 pl-5 text-sm text-slate-700">
          <li>Open the Nexora app and go to <strong>Settings → Notifications</strong>.</li>
          <li>Choose <strong>Connect a device</strong> and paste the code above.</li>
          <li>New bookings, reminders and payment alerts will arrive on that device.</li>
        </ol>
        <p className="rounded-lg bg-white p-3 text-xs text-slate-600">
          If you did not request this, ignore the link — it expires on its own. Never share the code: it links a
          device to your salon.
        </p>
      </details>
    </section>
  ) : (
    <section
      id="connect-another-device"
      className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-3"
      data-testid="notification-pairing"
    >
      <details open={pairingOpen} onToggle={(event) => setPairingOpen((event.currentTarget as HTMLDetailsElement).open)}>
        <summary className="cursor-pointer select-none text-sm font-semibold text-slate-900">
          Connect another device
        </summary>
        {incompleteLink && (
          <p role="alert" className="mb-3 mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            <strong className="block">This connection link is incomplete</strong>
            The link is missing its connection code, or the code is not valid. Connection codes are single-use and
            expire quickly.
          </p>
        )}
        <p className="mt-2 text-sm text-slate-700">
          To pair a phone, open your workspace on the salon computer and choose
          <strong> Connect Nexora notifications</strong>. A one-time code is created for the Nexora app.
        </p>
        <ol className="mb-3 mt-2 list-decimal space-y-2 pl-5 text-sm text-slate-700">
          <li>Open your workspace on the salon computer.</li>
          <li>Choose <strong>Connect Nexora notifications</strong> to create a new link.</li>
          <li>Open that link on this device within a few minutes.</li>
        </ol>
        <div className="flex flex-wrap gap-3">
          <a className="primary-action inline-flex min-h-11 items-center justify-center px-4" href="/">
            Back to workspace
          </a>
          {!session && (
            <a className="secondary-action inline-flex min-h-11 items-center justify-center px-4" href="/login">
              Sign in
            </a>
          )}
        </div>
      </details>
    </section>
  );

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8 sm:py-12" data-testid={NOTIFICATION_CONNECT_TESTID}>
      {header}
      <main className="workspace-card mx-auto max-w-lg">
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-violet-700">Notification settings</p>
        <h1 className="mb-2 text-2xl font-bold text-slate-900">Notifications</h1>
        <p className="mb-4 text-sm text-slate-700">
          One switch for booking, reminder and payment alerts.{' '}
          {session
            ? 'Signed in, so this choice follows your account to your other devices.'
            : 'Sign in to also keep this choice on your account.'}
        </p>

        <div className="mb-3 rounded-xl border border-slate-200 bg-white p-3">
          <NotificationSwitch session={session} variant="page" preference={preference} />
        </div>

        <a
          className="secondary-action mb-1 inline-flex min-h-11 w-full items-center justify-center px-4 sm:w-auto"
          href="/"
        >
          Back to workspace
        </a>

        {pairingSection}
      </main>
    </div>
  );
}
