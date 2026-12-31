import assert from 'node:assert/strict';
import React from 'react';
import { act, create } from 'react-test-renderer';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.BroadcastChannel = undefined;
const values = new Map<string, string>();
const storage = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => values.set(key, value),
  removeItem: (key: string) => values.delete(key),
};
(globalThis as any).localStorage = storage;
(globalThis as any).sessionStorage = storage;
(globalThis as any).window = {
  location: new URL('https://app.invalid/login'),
  addEventListener() {}, removeEventListener() {},
  setTimeout, clearTimeout,
};
(globalThis as any).document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });

const { supabase } = await import('../src/lib/supabase');
const { useAuthSession } = await import('../src/lib/useAuthSession');

const listeners = new Set<(event: string, session: any) => void>();
(supabase.auth as any).onAuthStateChange = (callback: (event: string, session: any) => void) => {
  listeners.add(callback);
  return { data: { subscription: { unsubscribe: () => listeners.delete(callback) } } };
};
let signOuts = 0;
(supabase.auth as any).signOut = async () => { signOuts += 1; return { error: null }; };
(supabase.auth.mfa as any).getAuthenticatorAssuranceLevel = async () => ({
  data: { currentLevel: 'aal1', nextLevel: 'aal1' }, error: null,
});

const session = (id: string, token: string) => ({
  user: { id }, access_token: token, refresh_token: `refresh-${id}`,
  expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
  token_type: 'bearer',
});
let candidate: any = null;
let sessionError: any = null;
let verificationError: any = null;
let verifiedUserId = '';
(supabase.auth as any).getSession = async () => ({ data: { session: candidate }, error: sessionError });
(supabase.auth as any).getUser = async () => {
  if (verificationError) return { data: { user: null }, error: verificationError };
  return { data: { user: { id: verifiedUserId } }, error: null };
};

let state: any;
function Harness() {
  state = useAuthSession();
  return null;
}
async function settle() {
  await act(async () => { await new Promise((resolve) => setImmediate(resolve)); });
}

const first = session('user-a', 'verified-a');
candidate = first;
verifiedUserId = 'user-a';
let view: any;
await act(async () => { view = create(<Harness />); });
await settle();
assert.equal(state.session?.user.id, 'user-a');
assert.equal(state.ready, true);

// The same verified session survives a transient verification outage.
verificationError = { name: 'AuthRetryableFetchError', message: 'fetch failed', status: 503 };
await act(async () => { state.retrySession(); });
await settle();
assert.equal(state.session?.user.id, 'user-a');
assert.equal(state.ready, true, 'an already verified identical session remains recoverable');
assert.match(state.error, /fetch failed/);

// A different candidate is not promoted on the same transient failure.
candidate = session('user-b', 'new-b');
verifiedUserId = 'user-a';
await act(async () => { state.retrySession(); });
await settle();
assert.equal(state.session, null, 'an unverified new candidate is never exposed');
assert.equal(state.ready, false);
assert.equal(signOuts, 0, 'a transient outage is not a logout');

// A definitive failure still signs out locally and clears the workspace.
verificationError = { name: 'AuthApiError', message: 'Invalid JWT', status: 401, code: 'bad_jwt' };
candidate = session('user-c', 'revoked-c');
await act(async () => { state.retrySession(); });
await settle();
assert.equal(state.session, null);
assert.equal(state.ready, true);
assert.equal(signOuts, 1);

await act(async () => { view.unmount(); });
console.log('PASS: transient session recovery retains only the same verified session; new candidates stay hidden and definitive failures sign out locally.');
