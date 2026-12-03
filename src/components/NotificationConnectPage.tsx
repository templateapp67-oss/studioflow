import { useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { applyNoIndexMetadata } from '../lib/publicSeo';
import {
  formatNotificationConnectToken,
  readNotificationConnectToken,
} from '../lib/notificationConnect';

/**
 * Landing screen for the device-pairing deep link
 * (`/notifications/#connect=<64 hex>`) that `BusinessNotificationLink` creates.
 *
 * The token is a one-time secret for the Nexora device app; this page never
 * stores or transmits it. It shows the code so the owner can finish pairing on
 * a phone that cannot open the deep link directly (desktop hand-off), and it
 * fails honestly when the fragment is missing or malformed.
 */
export const NOTIFICATION_CONNECT_TESTID = 'notification-connect';

export function NotificationConnectPage({ session }: { session?: Session | null }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState('');
  const [revealed, setRevealed] = useState(false);

  // The fragment is read once: it holds a one-time secret, and re-reading it on
  // every render would keep the full token in component state unnecessarily.
  const token = useMemo(
    () => readNotificationConnectToken(typeof window === 'undefined' ? '' : window.location.hash),
    [],
  );
  const formatted = formatNotificationConnectToken(token);

  useEffect(() => {
    applyNoIndexMetadata('Connect Nexora notifications');
  }, []);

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

  if (!token) {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-8 sm:py-12" data-testid={NOTIFICATION_CONNECT_TESTID}>
        {header}
        <main className="workspace-card mx-auto max-w-lg">
          <h1 className="mb-2 text-2xl font-bold text-slate-900">This connection link is incomplete</h1>
          <p role="alert" className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            The link is missing its connection code, or the code is not valid. Connection codes are single-use and
            expire quickly.
          </p>
          <ol className="mb-5 list-decimal space-y-2 pl-5 text-sm text-slate-700">
            <li>Open your workspace on the salon computer.</li>
            <li>Choose <strong>Connect Nexora notifications</strong> to create a new link.</li>
            <li>Open that link on this device within a few minutes.</li>
          </ol>
          <div className="flex flex-wrap gap-3">
            <a className="primary-action inline-flex min-h-11 items-center justify-center px-4" href="/">Open workspace</a>
            {!session && (
              <a className="secondary-action inline-flex min-h-11 items-center justify-center px-4" href="/login">Sign in</a>
            )}
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8 sm:py-12" data-testid={NOTIFICATION_CONNECT_TESTID}>
      {header}
      <main className="workspace-card mx-auto max-w-lg">
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-emerald-700" role="status">
          Connection code ready
        </p>
        <h1 className="mb-2 text-2xl font-bold text-slate-900">Connect Nexora notifications</h1>
        <p className="mb-4 text-sm text-slate-700">
          Use this code in the Nexora app on the device that should receive booking alerts. It works once and expires
          shortly, so finish pairing now.
        </p>

        <div className="mb-4 rounded-xl border border-slate-200 bg-white p-3">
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
          </div>
          {copied && <p role="status" className="mt-2 text-sm text-emerald-700">Code copied to this device.</p>}
          {copyError && <p role="alert" className="mt-2 text-sm text-red-700">{copyError}</p>}
        </div>

        <h2 className="mb-2 text-sm font-semibold text-slate-900">Finish pairing on your phone</h2>
        <ol className="mb-5 list-decimal space-y-2 pl-5 text-sm text-slate-700">
          <li>Open the Nexora app and go to <strong>Settings → Notifications</strong>.</li>
          <li>Choose <strong>Connect a device</strong> and paste the code above.</li>
          <li>New bookings, reminders and payment alerts will arrive on that device.</li>
        </ol>
        <p className="mb-4 rounded-lg bg-slate-100 p-3 text-xs text-slate-600">
          If you did not request this, ignore the link — it expires on its own. Never share the code: it links a device
          to your salon.
        </p>
        <div className="flex flex-wrap gap-3">
          <a className="primary-action inline-flex min-h-11 items-center justify-center px-4" href="/">Back to workspace</a>
          {!session && (
            <a className="secondary-action inline-flex min-h-11 items-center justify-center px-4" href="/login">Sign in</a>
          )}
        </div>
      </main>
    </div>
  );
}
