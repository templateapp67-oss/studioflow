import React, { useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { NEXORA_PUBLIC_ORIGIN } from '../lib/publicSeo';
import { NotificationSwitch } from './NotificationSwitch';

/** Path on our own origin that receives a device-connection token. */
export const NOTIFICATION_CONNECT_PATH='/notifications/';

/**
 * Build the device-connection link for a freshly issued token.
 *
 * `nexora_create_notification_link()` returns a one-time 64-character hex
 * secret. It must travel to **our** origin: the previous implementation sent
 * owners to `https://nexora-beauty-network.templateapp67.chatgpt.site/…`, a
 * retired preview deployment that no longer serves the product, so every
 * "Connect notifications" click abandoned the workspace for a dead host.
 *
 * Same-origin by default keeps preview and production deployments on whichever
 * host the owner is actually using; the canonical origin is only the fallback
 * when there is no browser location to read.
 */
export function notificationConnectUrl(token: string, origin?: string): string {
  const base = origin || (typeof window !== 'undefined' && window.location?.origin) || NEXORA_PUBLIC_ORIGIN;
  return `${base.replace(/\/+$/, '')}${NOTIFICATION_CONNECT_PATH}#connect=${token}`;
}

/**
 * Workspace control for booking & payment notifications.
 *
 * The one-click `ON / OFF` switch is the primary control: it is what owners
 * actually change day to day. Multi-device pairing (a one-time 64-hex code that
 * a phone can redeem in the Nexora app) stays available, but collapsed under
 * "Connect another device" so it never competes with the switch.
 */
export function BusinessNotificationLink({ session }: { session?: Session | null }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const connect = async () => {
    setBusy(true);
    setError('');
    try {
      const { data, error } = await supabase.rpc('nexora_create_notification_link');
      if (error) throw error;
      if (typeof data !== 'string' || !/^[a-f0-9]{64}$/.test(data)) {
        throw new Error('A secure connection link could not be created.');
      }
      location.assign(notificationConnectUrl(data));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not connect notifications');
    } finally {
      // Always release the button. When location.assign succeeds the page is on
      // its way out, but blocked or refused navigation previously left this
      // permanently disabled with no feedback.
      setBusy(false);
    }
  };

  return (
    <div className="inline-flex flex-col gap-1" data-testid="business-notification-link">
      <NotificationSwitch session={session} variant="compact" />
      <details
        className="text-xs"
        open={open}
        onToggle={(event) => setOpen((event.currentTarget as HTMLDetailsElement).open)}
      >
        <summary
          className="inline-flex min-h-11 cursor-pointer select-none items-center rounded-md px-1 font-medium text-slate-600 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600"
          aria-label="Connect another device to receive booking and payment alerts"
        >
          Connect another device
        </summary>
        <div className="mt-1.5 flex max-w-xs flex-col gap-1.5 rounded-lg bg-slate-50 p-2.5">
          <p className="text-slate-600">
            Pair a phone to receive the same booking and payment alerts there. Creates a one-time code.
          </p>
          <button
            type="button"
            className="inline-flex min-h-11 items-center self-start rounded-lg bg-slate-100 px-3 text-xs font-semibold text-slate-800 transition-all hover:bg-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600 disabled:opacity-50"
            disabled={busy}
            aria-busy={busy}
            onClick={() => void connect()}
            data-testid="notification-connect-device"
          >
            {busy ? 'Opening…' : 'Create pairing link'}
          </button>
          {error && (
            <span role="alert" aria-live="polite" className="block text-xs text-red-700">
              {error}
            </span>
          )}
        </div>
      </details>
    </div>
  );
}
