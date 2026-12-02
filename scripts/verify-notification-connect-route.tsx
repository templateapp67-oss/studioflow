/**
 * Regression checks for the device-pairing route that `BusinessNotificationLink`
 * sends owners to: `<origin>/notifications/#connect=<64 hex>`.
 *
 * The deep link used to be a dead end — the path is not a salon page, so before
 * this change `App.tsx` fell through to the storefront/homepage branch and the
 * owner lost the token. These checks cover the parser, the rendered screen and
 * the deployment wiring (Vercel rewrite, Express route, noindex, ordering before
 * the storefront catch-all).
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
import { NOTIFICATION_CONNECT_TESTID, NotificationConnectPage } from '../src/components/NotificationConnectPage';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const checks: string[] = [];
const failures: string[] = [];
function ok(label: string, condition: boolean) {
  checks.push(label);
  if (!condition) failures.push(label);
}

const TOKEN = 'a1b2c3d4'.repeat(8);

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

/* ------------------------------------------------------------------ */
/* 2. Rendered screen (react-test-renderer, no DOM)                    */
/* ------------------------------------------------------------------ */
const textOf = (node: any): string => {
  if (node === null || node === undefined || node === false) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return textOf(node.children);
};

function render(hash: string, session: any = null) {
  Object.defineProperty(globalThis, 'window', { value: { location: { hash } }, configurable: true });
  let renderer: any;
  act(() => {
    renderer = create(<NotificationConnectPage session={session} />);
  });
  return renderer;
}

const withToken = render(`#connect=${TOKEN}`);
const withTokenText = textOf(withToken.toJSON());
ok('the pairing screen renders for a valid token',
  withToken.root.findAll((node: any) => node.props?.['data-testid'] === NOTIFICATION_CONNECT_TESTID).length > 0);
ok('the screen confirms the code is ready', /Connection code ready/.test(withTokenText));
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

let copied = '';
// Node 22 exposes `navigator` as a getter, so it has to be defined, not assigned.
Object.defineProperty(globalThis, 'navigator', {
  value: { clipboard: { writeText: async (value: string) => { copied = value; } } },
  configurable: true,
});
const copyButton = withToken.root.findAllByType('button')
  .find((button: any) => textOf(button).includes('Copy connection code'));
assert.ok(copyButton, 'copy button must exist');
await act(async () => { await copyButton!.props.onClick(); });
ok('copying sends the exact token to the clipboard', copied === TOKEN);
ok('the screen confirms the copy', /Code copied to this device/.test(textOf(withToken.toJSON())));

const noToken = render('');
const noTokenText = textOf(noToken.toJSON());
ok('a missing token renders the incomplete-link state', /This connection link is incomplete/.test(noTokenText));
ok('the incomplete state explains how to get a new link',
  /Connect Nexora notifications/.test(noTokenText) && /Open workspace/.test(noTokenText));
ok('the incomplete state offers sign-in to a signed-out visitor', /Sign in/.test(noTokenText));

const badToken = render('#connect=not-a-real-token');
const badTokenText = textOf(badToken.toJSON());
ok('a malformed token renders the incomplete-link state', /This connection link is incomplete/.test(badTokenText));
ok('a malformed token is never echoed back', !badTokenText.includes('not-a-real-token'));

const signedIn = render(`#connect=${TOKEN}`, { user: { id: 'owner-1' } } as any);
ok('a signed-in owner is not pushed to sign in again', !/href="\/login"/.test(JSON.stringify(signedIn.toJSON())));

/* ------------------------------------------------------------------ */
/* 3. Deployment wiring                                               */
/* ------------------------------------------------------------------ */
const stripComments = (source: string) => source
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/[^\n]*/g, '$1');

const app = stripComments(readFileSync('src/App.tsx', 'utf8'));
const routeIndex = app.indexOf('isNotificationConnectPath(location.pathname)');
const slugIndex = app.indexOf('if(slug)return <AppErrorBoundary');
const homepageIndex = app.indexOf('if(publicHomeRoute)return');
ok('App.tsx routes the pairing screen', routeIndex > 0);
ok('the pairing route wins over storefront resolution on salon subdomains',
  routeIndex > 0 && slugIndex > 0 && routeIndex < slugIndex);
ok('the pairing route wins over the public homepage for signed-out visitors',
  routeIndex > 0 && homepageIndex > 0 && routeIndex < homepageIndex);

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

const page = stripComments(readFileSync('src/components/NotificationConnectPage.tsx', 'utf8'));
ok('the screen is a client route, not a token sink',
  !/fetch\(|\.rpc\(|localStorage|sessionStorage/.test(page));

/* ------------------------------------------------------------------ */
const verdict = failures.length === 0;
console.log(`${verdict ? 'ok' : 'FAIL'} verify-notification-connect-route — ${checks.length - failures.length}/${checks.length} checks passed`);
if (!verdict) {
  for (const failure of failures) console.error(`  x ${failure}`);
  process.exitCode = 1;
}
