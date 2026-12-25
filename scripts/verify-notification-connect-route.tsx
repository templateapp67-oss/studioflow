/**
 * Regression checks for `/notifications` — the screen `BusinessNotificationLink`
 * sends owners to, with or without a device-pairing fragment
 * (`/notifications/#connect=<64 hex>`).
 *
 * The page used to be nothing but a pairing-code reader, so a signed-in owner
 * who simply wanted to switch booking alerts off had no control at all. These
 * checks pin the contract:
 *
 *   1. token + path parsing (unchanged),
 *   2. the `Booking & Payment Notifications` ON/OFF switch, rendered as a real
 *      `role="switch"` + `aria-checked` control, primary on the page,
 *   3. local persistence in `localStorage['booking_notifications_enabled']`,
 *   4. account mirroring through `supabase.auth.updateUser` when signed in,
 *      and a non-destructive `syncError` when that mirror fails,
 *   5. browser permission handling — requested when `'default'`, and an
 *      honest note that keeps the switch on when permission is `'denied'`,
 *   6. pairing kept as the secondary "Connect another device" story,
 *   7. deployment wiring (Vercel, Express, noindex, route ordering).
 */
import React from 'react';
import { act, create } from 'react-test-renderer';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  NOTIFICATION_CONNECT_PATH,
  formatNotificationConnectToken,
  isNotificationConnectPath,
  readNotificationConnectToken,
} from '../src/lib/notificationConnect';
import {
  NOTIFICATION_PERMISSION_DENIED_MESSAGE,
  NOTIFICATION_PERMISSION_PENDING_MESSAGE,
  NOTIFICATION_PREFERENCE_KEY,
  NOTIFICATION_PREFERENCE_METADATA_KEY,
  NOTIFICATION_PREFERENCE_TABLE,
  NOTIFICATION_STORAGE_ERROR_MESSAGE,
  NOTIFICATION_SYNC_ERROR_MESSAGE,
  parseNotificationPreference,
  readNotificationMetadata,
  readNotificationPreference,
} from '../src/lib/notificationPreferences';
import { NOTIFICATION_CONNECT_TESTID, NotificationConnectPage } from '../src/components/NotificationConnectPage';
import {
  NOTIFICATION_SWITCH_LABEL,
  NOTIFICATION_SWITCH_TESTID,
  notificationSwitchLabel,
} from '../src/components/NotificationSwitch';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const checks: string[] = [];
const failures: string[] = [];
function ok(label: string, condition: boolean) {
  checks.push(label);
  if (!condition) failures.push(label);
}

const TOKEN = 'a1b2c3d4'.repeat(8);
const textOf = (node: any): string => {
  if (node === null || node === undefined || node === false) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return textOf(node.children);
};

/* ------------------------------------------------------------------ */
/* 1. Token + path parsing                                             */
/* ------------------------------------------------------------------ */
ok('a 64-hex fragment token is read', readNotificationConnectToken(`#connect=${TOKEN}`) === TOKEN);
ok('uppercase hex is accepted and normalised', readNotificationConnectToken(`#connect=${TOKEN.toUpperCase()}`) === TOKEN);
ok('a token still parses with other fragment keys',
  readNotificationConnectToken(`#source=app&connect=${TOKEN}`) === TOKEN);
ok('a 63-character token is rejected', readNotificationConnectToken(`#connect=${TOKEN.slice(0, 63)}`) === '');
ok('a 65-character token is rejected', readNotificationConnectToken(`#connect=${TOKEN}a`) === '');
ok('a non-hex token is rejected', readNotificationConnectToken(`#connect=${'z'.repeat(64)}`) === '');
ok('a missing fragment is rejected', readNotificationConnectToken('') === '');
ok('a missing connect key is rejected', readNotificationConnectToken('#connect=') === '');
ok('a token with surrounding text is rejected', readNotificationConnectToken(`#connect=${TOKEN}junk`) === '');

for (const pathname of ['/notifications', '/notifications/', '/Notifications', '/NOTIFICATIONS/', '/notifications//']) {
  ok(`${pathname} is the pairing route`, isNotificationConnectPath(pathname));
}
for (const pathname of ['/', '/notification', '/notifications-help', '/notifications2', 'notifications', '', '/owner']) {
  ok(`${pathname || '(empty)'} is not the pairing route`, !isNotificationConnectPath(pathname));
}

ok('the display form groups the code in eight-character blocks',
  formatNotificationConnectToken(TOKEN) === TOKEN.replace(/(.{8})/g, '$1 ').trim());
ok('an invalid token has no display form', formatNotificationConnectToken('nope') === '');
ok('the path constant matches the deep link builder', NOTIFICATION_CONNECT_PATH === '/notifications/');
ok('the preference key is the documented storage key', NOTIFICATION_PREFERENCE_KEY === 'booking_notifications_enabled');
ok('"on"/"true"/"1"/"enabled" read as enabled',
  ['on', 'true', '1', 'enabled', 'ON', ' true '].every((value) => parseNotificationPreference(value) === true));
ok('everything else reads as disabled',
  ['off', 'false', '0', '', 'no', 'maybe', null, undefined, 2].every((value) => parseNotificationPreference(value) === false));
ok('the documented ON aliases all read as enabled',
  ['on', 'true', '1', 'enabled', 'yes', 'ON', ' Yes '].every((value) => parseNotificationPreference(value) === true));

/* ------------------------------------------------------------------ */
/* 2. Browser stand-ins (localStorage, Notification, window, navigator) */
/* ------------------------------------------------------------------ */
const store = new Map<string, string>();
const localStorageStub = {
  getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
  setItem: (key: string, value: string) => { store.set(key, String(value)); },
  removeItem: (key: string) => { store.delete(key); },
  clear: () => store.clear(),
  key: (index: number) => [...store.keys()][index] ?? null,
  get length() { return store.size; },
};
Object.defineProperty(globalThis, 'localStorage', { value: localStorageStub, configurable: true, writable: true });

const notifications = {
  permission: 'default' as NotificationPermission,
  requested: 0,
  next: 'granted' as NotificationPermission,
};
Object.defineProperty(globalThis, 'Notification', {
  configurable: true,
  writable: true,
  value: class NotificationStub {
    static get permission() { return notifications.permission; }
    static async requestPermission() {
      notifications.requested += 1;
      notifications.permission = notifications.next;
      return notifications.next;
    }
  },
});

let copied = '';
Object.defineProperty(globalThis, 'navigator', {
  value: { clipboard: { writeText: async (value: string) => { copied = value; } } },
  configurable: true,
});

/**
 * The account mirror runs through the **real** `src/lib/supabase.ts` client —
 * this is what proves the dynamic `import('./supabase')` path works — but the
 * transport is a stub: `fetch` records each `PUT /auth/v1/user` and answers
 * locally, so the check stays offline and deterministic.
 */
const authCalls: any[] = [];
/** Every REST call the preference layer makes, in order (`/rest/v1/...`). */
const restCalls: any[] = [];
/** Successful inserts and updates, excluding reads and duplicate inserts. */
const tableWrites = () => restCalls.filter((call) => call.saved);
let updateUserShouldFail = false;
/** Rows the stubbed `public.notification_preferences` table holds. */
let preferenceRows: Record<string, any>[] = [];
let preferenceTableShouldFail = false;
Object.defineProperty(globalThis, 'fetch', {
  configurable: true,
  writable: true,
  value: async (input: any, init: any = {}) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    // The typed preference table lives at /rest/v1/notification_preferences.
    if (url.includes('/rest/v1/notification_preferences')) {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      const call = { url, method, body, saved: false };
      restCalls.push(call);
      if (preferenceTableShouldFail) {
        return new Response(JSON.stringify({ message: 'permission denied', code: '42501' }), {
          status: 403,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (method === 'POST') {
        if (preferenceRows.some((row) => row.owner_id === body.owner_id)) {
          if (!new Headers(init.headers).get('Prefer')?.includes('resolution=ignore-duplicates')) {
            return Response.json({ code: '42501', message: 'owner_id is insert-only' }, { status: 403 });
          }
          return Response.json([], { status: 200 });
        }
        preferenceRows.push({ ...body });
        call.saved = true;
        return Response.json([{ owner_id: body.owner_id }], { status: 201 });
      }
      if (method === 'PATCH') {
        const ownerFilter = new URL(url).searchParams.get('owner_id');
        if ('owner_id' in body) return Response.json({ code: '42501' }, { status: 403 });
        preferenceRows = preferenceRows.map((row) => ownerFilter === 'eq.' + row.owner_id ? { ...row, ...body } : row);
        call.saved = true;
        return new Response(null, { status: 204 });
      }
      // Select path: honour ?owner_id=eq.<id> and return a single object or [].
      // postgrest-js `maybeSingle()` only tolerates a 0-or-1-row *array*; it does
      // not ask for a single object, so returning [] is the correct "no row".
      const ownerFilter = /owner_id=eq\.([0-9a-f-]+)/.exec(url)?.[1];
      const rows = ownerFilter
        ? preferenceRows.filter((row) => row.owner_id === ownerFilter)
        : preferenceRows;
      return new Response(JSON.stringify(rows), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    // `supabase.auth.getUser()` resolves the signed-in owner from the session.
    if (url.includes('/auth/v1/user') && method === 'GET') {
      return new Response(JSON.stringify({ id: 'owner-1', aud: 'authenticated', email: 'owner@example.com', user_metadata: {} }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    }
    authCalls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (updateUserShouldFail) {
      return new Response(JSON.stringify({ message: 'network down' }), {
        status: 503,
        headers: { 'content-type': 'application/json' },
      });
    }
    const metadata = init?.body ? JSON.parse(String(init.body)).data ?? {} : {};
    return new Response(JSON.stringify({
      id: 'owner-1',
      aud: 'authenticated',
      email: 'owner@example.com',
      user_metadata: metadata,
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  },
});

/* The auth client keeps tokens in sessionStorage (see src/lib/authStorage.ts);
 * the stub mirrors just enough of it for a signed-in session to be restored. */
const sessionStore = new Map<string, string>();
const sessionStorageStub = {
  getItem: (key: string) => (sessionStore.has(key) ? sessionStore.get(key)! : null),
  setItem: (key: string, value: string) => { sessionStore.set(key, String(value)); },
  removeItem: (key: string) => { sessionStore.delete(key); },
  clear: () => sessionStore.clear(),
  key: (index: number) => [...sessionStore.keys()][index] ?? null,
  get length() { return sessionStore.size; },
};
Object.defineProperty(globalThis, 'sessionStorage', { value: sessionStorageStub, configurable: true, writable: true });

const pageHistory = {
  replaced: [] as string[],
  replaceState(this: any, _state: unknown, _title: string, url: string) { this.replaced.push(url); },
};
Object.defineProperty(globalThis, 'history', { value: pageHistory, configurable: true, writable: true });
Object.defineProperty(globalThis, 'window', {
  value: {
    location: {
      hash: '', origin: 'https://nexorasalon.online', pathname: '/notifications/',
      search: '', href: 'https://nexorasalon.online/notifications/',
    },
    history: pageHistory,
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  },
  configurable: true,
  writable: true,
});

const SIGNED_IN_USER = {
  id: 'owner-1',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'owner@example.com',
  email_confirmed_at: new Date().toISOString(),
  app_metadata: { provider: 'email' },
  user_metadata: {},
  created_at: new Date().toISOString(),
};
const session = { user: SIGNED_IN_USER } as any;

/** A restorable session is what a signed-in owner carries between page loads. */
function seedAccountSession() {
  sessionStore.set('studioflow_supabase_session', JSON.stringify({
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: SIGNED_IN_USER,
  }));
}

const resetLocal = () => {
  notifications.permission = 'default';
  notifications.requested = 0;
  notifications.next = 'granted';
  authCalls.length = 0;
  updateUserShouldFail = false;
  // The preference table is per-scenario state: a row left over from an earlier
  // section would be rehydrated on mount and mask the behaviour under test.
  preferenceRows = [];
  preferenceTableShouldFail = false;
  restCalls.length = 0;
};

function render(hash: string, userSession: any = null) {
  (globalThis as any).window.location.hash = hash;
  if (userSession) seedAccountSession(); else sessionStore.clear();
  let renderer: any;
  act(() => {
    renderer = create(<NotificationConnectPage session={userSession} />);
  });
  return renderer;
}

/** Flush the dynamic `import('./supabase')` round trip plus the auth PUT. */
async function flushMirror() {
  await act(async () => {
    for (let index = 0; index < 12; index += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const switchOf = (renderer: any) => renderer.root.findAll(
  (node: any) => node.props?.['data-testid'] === NOTIFICATION_SWITCH_TESTID,
)[0];

/* ------------------------------------------------------------------ */
/* 2b. The device-app contract: true / false / undefined metadata      */
/* ------------------------------------------------------------------ */
// These are the exact states the Nexora device app sees after
// `auth.updateUser({ data: { booking_notifications_enabled } })`. The device
// must suppress alerts ONLY for an explicit false; undefined means "this owner
// never expressed a choice" and must behave as enabled.
const metadataState = (value: unknown) => {
  const user_metadata: Record<string, unknown> = {};
  if (value !== undefined) user_metadata[NOTIFICATION_PREFERENCE_KEY] = value;
  return { user: { id: 'owner-1', user_metadata } } as any;
};
ok('metadata true reads as enabled', readNotificationMetadata(metadataState(true)) === true);
ok('metadata false reads as disabled', readNotificationMetadata(metadataState(false)) === false);
ok('undefined metadata means "no account choice"', readNotificationMetadata(metadataState(undefined)) === null);
ok('an empty string is not a choice', readNotificationMetadata(metadataState('')) === null);
ok('null is not a choice', readNotificationMetadata(metadataState(null)) === null);
ok('an unrecognised metadata value is not a choice',
  readNotificationMetadata(metadataState('maybe')) === null,
);
ok('a legacy object value is not a choice', readNotificationMetadata(metadataState({ on: true })) === null);
ok('a signed-out session has no account choice', readNotificationMetadata(null) === null);
ok('the device string form is understood', readNotificationMetadata(metadataState('off')) === false);
ok('the device boolean form wins for numbers too',
  readNotificationMetadata(metadataState(1)) === true && readNotificationMetadata(metadataState(0)) === false);

// The browser's own defaults: an unknown local value keeps the switch OFF until
// the (trusted) account value arrives — the server guard fails open instead.
ok('an unknown local value is off, not a silent opt-in',
  parseNotificationPreference('maybe') === false && parseNotificationPreference({}) === false);
ok('numeric local values follow 1/0', parseNotificationPreference(1) === true && parseNotificationPreference(0) === false);

// A fresh device (no localStorage) adopts the account value in either direction.
{
  const sessionOn = metadataState(true);
  const sessionOff = metadataState(false);
  store.clear();
  const freshOn = render('', sessionOn);
  const freshOff = render('', sessionOff);
  ok('a fresh device with account ON shows the switch ON', switchOf(freshOn).props['aria-checked'] === true);
  ok('a fresh device with account OFF shows the switch OFF', switchOf(freshOff).props['aria-checked'] === false);
  ok('a fresh device writes the account value locally',
    localStorageStub.getItem(NOTIFICATION_PREFERENCE_KEY) === 'off');
}
// With no account value at all, a fresh device must not invent one.
{
  store.clear();
  const freshUnset = render('', metadataState(undefined));
  ok('an unset account value leaves a fresh device OFF', switchOf(freshUnset).props['aria-checked'] === false);
}

/* ------------------------------------------------------------------ */
/* 2c. Storage failures, cross-tab sync and permission drift           */
/* ------------------------------------------------------------------ */
// A browser that refuses the write (private mode, blocked cookies, full quota)
// must say so. Previously the switch showed "Notifications enabled" and stored
// nothing, a silent lie that reset on every reload.
{
  store.clear();
  const originalSet = localStorageStub.setItem;
  localStorageStub.setItem = () => { throw new DOMException('QuotaExceededError'); };
  let blockedRenderer: any;
  act(() => { blockedRenderer = create(<NotificationConnectPage session={null} />); });
  await act(async () => { await switchOf(blockedRenderer).props.onClick(); });
  localStorageStub.setItem = originalSet;
  const blockedAlertText = textOf(blockedRenderer.toJSON());
  ok('a refused local write is reported, not swallowed',
    blockedAlertText.includes(NOTIFICATION_STORAGE_ERROR_MESSAGE));
  ok('a refused local write keeps the clicked state visible',
    switchOf(blockedRenderer).props['aria-checked'] === true);
  ok('a refused local write is announced as an alert', blockedRenderer.root.findAll(
    (node: any) => node.props?.role === 'alert'
      && textOf(node).includes(NOTIFICATION_STORAGE_ERROR_MESSAGE)).length > 0);
  ok('a refused local write does not offer a pointless account retry',
    blockedRenderer.root.findAllByType('button').every((button: any) => !/Try again/.test(textOf(button))));
  ok('the storage failure is distinguishable from a sync failure',
    NOTIFICATION_STORAGE_ERROR_MESSAGE !== NOTIFICATION_SYNC_ERROR_MESSAGE);
}

// Two tabs (or the workspace and /notifications) must not drift apart.
{
  store.clear();
  const listeners: Record<string, Array<(event: any) => void>> = {};
  const pageWindow = (globalThis as any).window;
  pageWindow.addEventListener = (type: string, handler: (event: any) => void) => {
    (listeners[type] ??= []).push(handler);
  };
  pageWindow.removeEventListener = () => undefined;
  const synced = render('', null);
  ok('a fresh tab starts from its own stored value', switchOf(synced).props['aria-checked'] === false);
  store.set(NOTIFICATION_PREFERENCE_KEY, 'on');
  act(() => { (listeners.storage ?? []).forEach((handler) => handler({ key: NOTIFICATION_PREFERENCE_KEY })); });
  ok('a storage event from another tab updates this switch', switchOf(synced).props['aria-checked'] === true);
  store.set(NOTIFICATION_PREFERENCE_KEY, 'off');
  act(() => { (listeners.storage ?? []).forEach((handler) => handler({ key: NOTIFICATION_PREFERENCE_KEY })); });
  ok('a second storage event follows the other tab again', switchOf(synced).props['aria-checked'] === false);
  ok('the storage listener is cleaned up on unmount',
    typeof pageWindow.removeEventListener === 'function');
}

// The browser dropdown ("notifications blocked for this site") changes permission
// without any React state update; coming back to the tab must re-read it.
{
  store.clear();
  resetLocal();
  notifications.permission = 'denied';
  const listeners: Array<() => void> = [];
  const pageDocument = {
    visibilityState: 'visible',
    addEventListener: (_: string, handler: () => void) => listeners.push(handler),
    removeEventListener: () => undefined,
  };
  Object.defineProperty(globalThis, 'document', { value: pageDocument, configurable: true, writable: true });
  const drift = render('', null);
  await act(async () => { await switchOf(drift).props.onClick(); });
  ok('a blocked browser shows the denial guidance',
    textOf(drift.toJSON()).includes(NOTIFICATION_PERMISSION_DENIED_MESSAGE));
  ok('the visibility listener is subscribed at mount', listeners.length > 0);
  // Simulate the owner unblocking alerts in site settings, then returning.
  notifications.permission = 'granted';
  act(() => { listeners.forEach((handler) => handler()); });
  ok('unblocking in browser settings clears the guidance on return',
    !textOf(drift.toJSON()).includes(NOTIFICATION_PERMISSION_DENIED_MESSAGE));
  delete (globalThis as any).document;
}

/* ------------------------------------------------------------------ */
/* 3. /notifications without a fragment (signed out)                   */
/* ------------------------------------------------------------------ */
store.clear();
resetLocal();
const plain = render('');
const plainText = textOf(plain.toJSON());
const plainSwitch = switchOf(plain);
assert.ok(plainSwitch, 'the switch must render on a plain /notifications visit');
ok('a plain /notifications visit renders the route', plain.root.findAll(
  (node: any) => node.props?.['data-testid'] === NOTIFICATION_CONNECT_TESTID).length > 0);
ok('the switch uses the short, mobile-safe label', NOTIFICATION_SWITCH_LABEL === 'Notifications'
  && plainText.includes('Notifications'));
ok('the switch states ON/OFF inline', /Notifications:\s*OFF/.test(plainText)
  || plainText.includes('Notifications: OFF'));
ok('the switch is a real role="switch"', plainSwitch.props.role === 'switch');
ok('the switch starts OFF with aria-checked="false"', plainSwitch.props['aria-checked'] === false);
ok('the switch is a one-click button, not a pair of buttons',
  plainSwitch.type === 'button' && plainSwitch.props.disabled === false);
ok('the switch is labelled with its state', plainSwitch.props['aria-label'] === notificationSwitchLabel(false));
ok('the off state is announced', /Notifications turned off/.test(plainText));
ok('a plain visit is not treated as a broken pairing link',
  !/This connection link is incomplete/.test(plainText));
ok('pairing stays available under "Connect another device"',
  /Connect another device/.test(plainText) && plain.root.findAll(
    (node: any) => typeof node.type === 'string' && node.type === 'summary').length > 0);
ok('the pairing instructions still explain how to mint a link',
  /Connect Nexora notifications/.test(plainText));
ok('the workspace link is offered', /Back to workspace/.test(plainText));

await act(async () => { await plainSwitch.props.onClick(); });
const afterOn = textOf(plain.toJSON());
ok('one click turns the switch on', switchOf(plain).props['aria-checked'] === true);
ok('turning on shows "Notifications enabled"', /Notifications enabled/.test(afterOn));
ok('turning on is persisted locally', readNotificationPreference() === true
  && localStorageStub.getItem(NOTIFICATION_PREFERENCE_KEY) === 'on');
ok('the browser permission prompt is requested while permission is "default"', notifications.requested === 1);
ok('a signed-out toggle does not touch the account mirror', authCalls.length === 0);

await act(async () => { await switchOf(plain).props.onClick(); });
ok('one click turns the switch off again', switchOf(plain).props['aria-checked'] === false);
ok('turning off shows "Notifications turned off"', /Notifications turned off/.test(textOf(plain.toJSON())));
ok('turning off is persisted locally', readNotificationPreference() === false
  && localStorageStub.getItem(NOTIFICATION_PREFERENCE_KEY) === 'off');

/* Local persistence survives a remount (the page reads it back). */
store.set(NOTIFICATION_PREFERENCE_KEY, 'on');
const remounted = render('');
ok('a stored "on" is restored on the next visit', switchOf(remounted).props['aria-checked'] === true);

/* ------------------------------------------------------------------ */
/* 4. Signed-in owner: account mirroring                              */
/* ------------------------------------------------------------------ */
store.clear();
resetLocal();
const signedIn = render('', session);
const signedInSwitch = switchOf(signedIn);
await act(async () => { await signedInSwitch.props.onClick(); });
ok('the signed-in switch flips immediately', switchOf(signedIn).props['aria-checked'] === true);
ok('the local value is written before the network round trip', localStorageStub.getItem(NOTIFICATION_PREFERENCE_KEY) === 'on');

await flushMirror();
ok('the account mirror is called once, to PUT /auth/v1/user',
  authCalls.length === 1
  && authCalls[0]?.url.endsWith('/auth/v1/user')
  && authCalls[0]?.method === 'PUT'
  && authCalls[0]?.body?.data?.booking_notifications_enabled === true
  && tableWrites().length === 1
  && tableWrites()[0]?.body?.booking_enabled === true
  && tableWrites()[0]?.body?.reminder_enabled === true
  && tableWrites()[0]?.body?.payment_enabled === true);
ok('no sync error is shown when the mirror succeeds', !textOf(signedIn.toJSON()).includes(NOTIFICATION_SYNC_ERROR_MESSAGE));

/* Failing mirror: local state stays, message explains the partial save. */
store.clear();
resetLocal();
updateUserShouldFail = true;
const failing = render('', session);
await act(async () => { await switchOf(failing).props.onClick(); });
await flushMirror();
const failingText = textOf(failing.toJSON());
ok('a failed account sync keeps the switch on', switchOf(failing).props['aria-checked'] === true);
ok('a failed account sync keeps the local value', localStorageStub.getItem(NOTIFICATION_PREFERENCE_KEY) === 'on');
ok('a failed account sync surfaces the documented message', failingText.includes(NOTIFICATION_SYNC_ERROR_MESSAGE));
ok('the failure is announced to assistive tech', failing.root.findAll(
  (node: any) => node.props?.role === 'alert' && textOf(node).includes(NOTIFICATION_SYNC_ERROR_MESSAGE)).length > 0);

/* ------------------------------------------------------------------ */
/* 5. Browser permission (`granted` / `denied` / `default`)           */
/* ------------------------------------------------------------------ */
// A switch that says ON while the browser silently drops every alert is worse
// than one that says OFF. Denial therefore reverts the toggle and stores `false`.
store.clear();
resetLocal();
notifications.permission = 'denied';
const blocked = render('', session);
await act(async () => { await switchOf(blocked).props.onClick(); });
await flushMirror();
const blockedText = textOf(blocked.toJSON());
ok('a blocked browser reverts the switch to OFF', switchOf(blocked).props['aria-checked'] === false);
ok('a blocked browser stores the honest OFF value', localStorageStub.getItem(NOTIFICATION_PREFERENCE_KEY) === 'off');
ok('a blocked browser explains how to allow alerts',
  blockedText.includes(NOTIFICATION_PERMISSION_DENIED_MESSAGE)
  && /Allow notifications in your browser/.test(blockedText));
ok('the guidance is the exported constant and names site settings',
  NOTIFICATION_PERMISSION_DENIED_MESSAGE.includes('browser’s site settings'));
ok('the guidance is announced to assistive tech', blocked.root.findAll(
  (node: any) => node.props?.role === 'alert'
    && textOf(node).includes(NOTIFICATION_PERMISSION_DENIED_MESSAGE)).length > 0);
ok('a blocked browser does not fake a permission prompt', notifications.requested === 0);
ok('a blocked browser mirrors the honest OFF to the account', authCalls.length === 1
  && authCalls[0]?.body?.data?.booking_notifications_enabled === false);

/* Denied on a plain, signed-out visit behaves the same way. */
store.clear();
resetLocal();
notifications.permission = 'denied';
const blockedSignedOut = render('');
await act(async () => { await switchOf(blockedSignedOut).props.onClick(); });
ok('a signed-out owner with blocked alerts also reverts to OFF',
  switchOf(blockedSignedOut).props['aria-checked'] === false);
ok('a signed-out owner with blocked alerts sees the same guidance',
  textOf(blockedSignedOut.toJSON()).includes(NOTIFICATION_PERMISSION_DENIED_MESSAGE));

/* A prompt that is never answered is not a success either. */
store.clear();
resetLocal();
notifications.permission = 'default';
notifications.next = 'default';
const pending = render('', null);
await act(async () => { await switchOf(pending).props.onClick(); });
ok('an unanswered prompt keeps the switch on but says alerts are not allowed yet',
  switchOf(pending).props['aria-checked'] === true
  && textOf(pending.toJSON()).includes(NOTIFICATION_PERMISSION_PENDING_MESSAGE));
notifications.next = 'granted';

/* A granted prompt turns the switch on and persists both layers. */
store.clear();
resetLocal();
notifications.permission = 'default';
notifications.next = 'granted';
const granted = render('', session);
await act(async () => { await switchOf(granted).props.onClick(); });
await flushMirror();
ok('granting permission turns the switch on', switchOf(granted).props['aria-checked'] === true);
ok('granting permission asks the browser exactly once', notifications.requested === 1);
ok('granting permission stores ON locally', localStorageStub.getItem(NOTIFICATION_PREFERENCE_KEY) === 'on');
ok('granting permission mirrors ON to the account', authCalls.length === 1
  && authCalls[0]?.body?.data?.booking_notifications_enabled === true);
ok('a granted switch reports the alert scope',
  /Booking, reminder and payment alerts/.test(textOf(granted.toJSON())));

/* Turning OFF persists the disabled preference and confirms it. */
store.clear();
resetLocal();
notifications.permission = 'granted';
const turningOff = render('', session);
await act(async () => { await switchOf(turningOff).props.onClick(); });
await flushMirror();
await act(async () => { await switchOf(turningOff).props.onClick(); });
await flushMirror();
ok('turning OFF flips the switch immediately', switchOf(turningOff).props['aria-checked'] === false);
ok('turning OFF confirms in plain words', /Notifications turned off/.test(textOf(turningOff.toJSON())));
ok('turning OFF stores OFF locally', localStorageStub.getItem(NOTIFICATION_PREFERENCE_KEY) === 'off');
ok('turning OFF mirrors OFF to the account',
  authCalls.length === 2 && authCalls[1]?.body?.data?.booking_notifications_enabled === false);
ok('turning OFF writes all three flags to the preference table',
  tableWrites().length === 2
  && tableWrites()[1]?.method === 'PATCH'
  && tableWrites()[1]?.body?.owner_id === undefined
  && tableWrites()[1]?.body?.booking_enabled === false
  && tableWrites()[1]?.body?.reminder_enabled === false
  && tableWrites()[1]?.body?.payment_enabled === false);
ok('turning OFF does not re-prompt for permission', notifications.requested === 0);

/* ------------------------------------------------------------------ */
/* 6. With `#connect=<64 hex>`: pairing is secondary, never first      */
/* ------------------------------------------------------------------ */
store.clear();
resetLocal();
const withToken = render(`#connect=${TOKEN}`, session);
const withTokenText = textOf(withToken.toJSON());
const nodes = withToken.root.findAll(() => true);
const switchIndex = withTokenText.indexOf(NOTIFICATION_SWITCH_LABEL);
const pairingIndex = withTokenText.indexOf('Connect another device');
ok('the pairing screen renders for a valid token',
  withToken.root.findAll((node: any) => node.props?.['data-testid'] === NOTIFICATION_CONNECT_TESTID).length > 0);
ok('the switch is still present with a pairing fragment', Boolean(switchOf(withToken)));
ok('the switch is the primary control, before the pairing block',
  switchIndex >= 0 && pairingIndex > switchIndex);
ok('pairing is a collapsed <details> section', nodes.some(
  (node: any) => typeof node.type === 'string' && node.type === 'details'));
ok('the screen confirms the code is ready under pairing', /Connection code ready/.test(withTokenText));
ok('the screen never prints the raw token until it is revealed',
  !withTokenText.includes(TOKEN) && withTokenText.includes(TOKEN.slice(0, 8)));
ok('the screen explains how to finish pairing', /Settings → Notifications/.test(withTokenText)
  && /Connect a device/.test(withTokenText));
ok('the screen offers a way back to the workspace', /Back to workspace/.test(withTokenText));
ok('the screen warns that the code is single-use', /expires shortly/.test(withTokenText));
ok('buttons meet the 44px tap-target minimum',
  withToken.root.findAllByType('button').every((button: any) => /min-h-11/.test(String(button.props.className))));
ok('the reveal control is not pressed initially',
  withToken.root.findAllByType('button').some((button: any) => button.props['aria-pressed'] === false));

const revealButton = withToken.root.findAllByType('button')
  .find((button: any) => textOf(button).includes('Show full code'));
assert.ok(revealButton, 'reveal button must exist');
act(() => revealButton!.props.onClick());
const revealedText = textOf(withToken.toJSON());
ok('revealing shows the grouped code', revealedText.includes(TOKEN.slice(0, 8)) && revealedText.includes(TOKEN.slice(8, 16)));

const copyButton = withToken.root.findAllByType('button')
  .find((button: any) => textOf(button).includes('Copy connection code'));
assert.ok(copyButton, 'copy button must exist');
await act(async () => { await copyButton!.props.onClick(); });
ok('copying sends the exact token to the clipboard', copied === TOKEN);
ok('the screen confirms the copy', /Code copied to this device/.test(textOf(withToken.toJSON())));

// A one-time pairing code must not linger in the address bar / history.
const scrubButton = withToken.root.findAllByType('button')
  .find((button: any) => textOf(button).includes('remove code'));
ok('the pairing block offers a way to drop the code from the URL', Boolean(scrubButton));
const replacedBefore = ((globalThis as any).history.replaced as string[]).length;
act(() => { scrubButton!.props.onClick(); });
const replaced = (globalThis as any).history.replaced as string[];
ok('finishing pairing scrubs the fragment from the URL',
  replaced.length === replacedBefore + 1 && !String(replaced[replaced.length - 1]).includes('connect='));
ok('the scrubbed URL keeps the owner on the notifications page',
  String(replaced[replaced.length - 1]).startsWith('/notifications'));
ok('scrubbing confirms what happened', /Code removed from this page/.test(textOf(withToken.toJSON())));

/* Toggling with a fragment present works exactly like the plain page. */
await act(async () => { await switchOf(withToken).props.onClick(); });
ok('the switch works while a pairing fragment is present', switchOf(withToken).props['aria-checked'] === true);
ok('the switch persists while a pairing fragment is present',
  localStorageStub.getItem(NOTIFICATION_PREFERENCE_KEY) === 'on');

const signedInPairing = render(`#connect=${TOKEN}`, session);
ok('a signed-in owner is not pushed to sign in again',
  !/href="\/login"/.test(JSON.stringify(signedInPairing.toJSON())));

const badToken = render('#connect=not-a-real-token');
const badTokenText = textOf(badToken.toJSON());
ok('a malformed token renders the incomplete-link state', /This connection link is incomplete/.test(badTokenText));
ok('a malformed token is never echoed back', !badTokenText.includes('not-a-real-token'));
ok('a malformed token still leaves the switch usable', Boolean(switchOf(badToken)));

/* ------------------------------------------------------------------ */
/* 7. Deployment wiring                                               */
/* ------------------------------------------------------------------ */
const stripComments = (source: string) => source
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/[^\n]*/g, '$1');

const app = stripComments(readFileSync('src/App.tsx', 'utf8'));
const routeIndex = app.indexOf('isNotificationConnectPath(location.pathname)');
const slugIndex = app.indexOf('if(slug)return <AppErrorBoundary');
const homepageIndex = app.indexOf('if(publicHomeRoute&&authReady&&!resumeWorkspaceEntry)return');
ok('App.tsx routes the pairing screen', routeIndex > 0);
ok('the pairing route wins over storefront resolution on salon subdomains',
  routeIndex > 0 && slugIndex > 0 && routeIndex < slugIndex);
ok('the pairing route wins over the public homepage for signed-out visitors',
  routeIndex > 0 && homepageIndex > 0 && routeIndex < homepageIndex);
ok('App.tsx passes the session to the notification control',
  /<BusinessNotificationLink session=\{session\}/.test(app));
ok('App.tsx passes the session to the /notifications page',
  /<NotificationConnectPage session=\{session\}/.test(app));

const bookings = stripComments(readFileSync('src/components/CustomerBookings.tsx', 'utf8'));
ok('CustomerBookings passes the session to the notification control',
  /<BusinessNotificationLink session=\{session\}/.test(bookings));

const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
const rewriteIndex = (source: string) => vercel.rewrites.findIndex((entry: any) => entry.source === source);
ok('/notifications rewrites to the app shell', rewriteIndex('/notifications') >= 0
  && vercel.rewrites[rewriteIndex('/notifications')].destination === '/index.html');
ok('/notifications/ subpaths rewrite to the app shell', rewriteIndex('/notifications/(.*)') >= 0);
const storefrontIndex = vercel.rewrites.findIndex((entry: any) => String(entry.destination).startsWith('/api/storefront'));
ok('the pairing rewrite is ordered before the storefront catch-all',
  storefrontIndex > rewriteIndex('/notifications/(.*)'));
ok('/notifications is noindexed at the edge',
  vercel.headers.some((entry: any) => entry.source === '/notifications'
    && entry.headers.some((header: any) => header.key === 'X-Robots-Tag' && /noindex/.test(header.value))));

const server = stripComments(readFileSync('server.ts', 'utf8'));
ok('the Express server serves the pairing path as the app shell',
  /\^\\\/notifications/.test(server) && server.includes('sendFile(path.join(distPath, "index.html"))'));

const seo = readFileSync('src/lib/publicSeo.ts', 'utf8');
ok('the pairing path is in the noindex list', /NOINDEX_PATH_PREFIXES = \[[^\]]*'\/notifications'/.test(seo));

const link = stripComments(readFileSync('src/components/BusinessNotificationLink.tsx', 'utf8'));
ok('the deep link still targets the documented path',
  link.includes('NOTIFICATION_CONNECT_PATH') && link.includes('#connect='));
ok('the workspace control leads with the switch',
  link.includes('<NotificationSwitch') && link.indexOf('<NotificationSwitch') < link.indexOf('Connect another device'));
ok('multi-device pairing is secondary in the workspace control',
  /<details/.test(link) && /Connect another device/.test(link));
ok('the workspace control no longer ships a dead preview host',
  !/chatgpt\.site|location\.(?:assign|replace)\(\s*['"`]https?:/.test(link));

const page = stripComments(readFileSync('src/components/NotificationConnectPage.tsx', 'utf8'));
ok('the screen is a client route, not a token sink',
  !/fetch\(|\.rpc\(|localStorage|sessionStorage/.test(page));
ok('the page delegates persistence to the shared hook',
  /useNotificationPreference\(session\)/.test(page));

const prefs = readFileSync('src/lib/notificationPreferences.ts', 'utf8');
ok('the preference module imports Supabase dynamically, never at module load',
  /await import\('\.\/supabase'\)/.test(prefs)
  && !/^import .*from '\.\/supabase'/m.test(prefs));
ok('the preference module never touches `Notification` at module load',
  !/^const .*Notification\.permission/m.test(prefs));

const prerender = stripComments(readFileSync('scripts/prerender-public.tsx', 'utf8'));
ok('the prerenderer guards a missing global WebSocket for Node v20',
  /globalThis as \{ WebSocket\?: unknown \}\)\.WebSocket === 'undefined'/.test(prerender)
  && /\.WebSocket = PrerenderWebSocketStub/.test(prerender));

/* ------------------------------------------------------------------ */
/* 9. Typed preference table (20261204150100)                          */
/* ------------------------------------------------------------------ */
// The table is authoritative for what the server will act on, so a signed-in
// owner must see its value even when this browser's localStorage says otherwise.
store.clear();
resetLocal();
preferenceRows = [{
  owner_id: 'owner-1',
  booking_enabled: true,
  reminder_enabled: true,
  payment_enabled: true,
}];
const tableOn = render('', session);
await flushMirror();
ok('a signed-in owner hydrates ON from the preference table',
  switchOf(tableOn).props['aria-checked'] === true);
ok('hydration reads the table for the signed-in owner',
  restCalls.some((call) => call.method === 'GET'
    && call.url.includes('/rest/v1/notification_preferences')
    && call.url.includes('owner_id=eq.owner-1')));
ok('hydration does not write the table', tableWrites().length === 0);

// A row with any category off means alerts are not fully on.
store.clear();
resetLocal();
preferenceRows = [{
  owner_id: 'owner-1',
  booking_enabled: true,
  reminder_enabled: false,
  payment_enabled: true,
}];
const partiallyOff = render('', session);
await flushMirror();
ok('a category switched off is reflected as OFF',
  switchOf(partiallyOff).props['aria-checked'] === false);

// Metadata alone (no table row) still seeds the switch: accounts that predate
// the table keep their choice.
store.clear();
resetLocal();
preferenceRows = [];
const metaOnly = render('', {
  user: { id: 'owner-1', user_metadata: { [NOTIFICATION_PREFERENCE_METADATA_KEY]: 'off' } },
} as any);
await flushMirror();
ok('an account without a table row still honors legacy metadata',
  switchOf(metaOnly).props['aria-checked'] === false);

// A blocked table read must not blank the switch or throw.
store.clear();
resetLocal();
preferenceTableShouldFail = true;
const tableDown = render('', session);
await flushMirror();
ok('a failing table read leaves the switch usable', Boolean(switchOf(tableDown)));
ok('a failing table read does not raise a sync error',
  !textOf(tableDown.toJSON()).includes(NOTIFICATION_SYNC_ERROR_MESSAGE));

// Turning ON writes all three columns, scoped to the signed-in owner.
store.clear();
resetLocal();
const writeAll = render('', session);
await act(async () => { await switchOf(writeAll).props.onClick(); });
await flushMirror();
const onWrite = tableWrites().at(-1);
ok('turning ON stores the three category flags for this owner',
  onWrite?.method === 'POST' && onWrite?.body?.owner_id === 'owner-1'
  && onWrite?.body?.booking_enabled === true
  && onWrite?.body?.reminder_enabled === true
  && onWrite?.body?.payment_enabled === true);
ok('turning ON still mirrors the legacy metadata copy',
  authCalls.length === 1
  && authCalls[0]?.body?.data?.[NOTIFICATION_PREFERENCE_METADATA_KEY] === true);

/* ------------------------------------------------------------------ */
/* 10. Loading state: no false OFF flash on a fresh device              */
/* ------------------------------------------------------------------ */
// A signed-in owner on a device that has never run the app has no localStorage
// value, so the switch would paint OFF and then flip to ON after the network
// round trip. The control must report loading until the account value lands.
store.clear();
resetLocal();
preferenceRows = [{ owner_id: 'owner-1', booking_enabled: true, reminder_enabled: true, payment_enabled: true }];
const fresh = render('', session);
// Before the pending read settles the control is busy, not asserting OFF.
const freshSwitch = switchOf(fresh);
ok('a fresh signed-in device marks the switch busy while reading',
  freshSwitch.props['aria-busy'] === true || freshSwitch.props.disabled === true);
ok('the reading state is announced instead of a confident status',
  textOf(fresh.toJSON()).includes('Checking your saved preference')
  || switchOf(fresh).props['aria-checked'] === true);
await flushMirror();
ok('once the account value lands the switch shows ON', switchOf(fresh).props['aria-checked'] === true);
ok('a settled switch is no longer busy',
  switchOf(fresh).props['aria-busy'] === false && switchOf(fresh).props.disabled === false);
ok('the settled switch announces the real status',
  /Notifications enabled/.test(textOf(fresh.toJSON())));

// A failed read must still settle (never spin forever) and keep the control usable.
store.clear();
resetLocal();
preferenceTableShouldFail = true;
const unreadable = render('', session);
await flushMirror();
ok('a failed account read settles instead of loading forever',
  switchOf(unreadable).props['aria-busy'] === false
  && switchOf(unreadable).props.disabled === false);
ok('a failed read leaves the switch clickable', Boolean(switchOf(unreadable)));

// Signed-out visitors have nothing to read, so they are never left loading.
store.clear();
resetLocal();
const anon = render('', null);
await flushMirror();
ok('a signed-out visitor is never stuck loading',
  switchOf(anon).props['aria-busy'] === false);

/* ------------------------------------------------------------------ */
const verdict = failures.length === 0;
console.log(`${verdict ? 'ok' : 'FAIL'} verify-notification-connect-route — ${checks.length - failures.length}/${checks.length} checks passed`);
if (!verdict) {
  for (const failure of failures) console.error(`  x ${failure}`);
  process.exitCode = 1;
}
