/**
 * Verification suite for the role selector on `/login`.
 *
 * Covers:
 *  1. Pure helpers: URL/prop precedence, metadata normalisation, and the
 *     owner destination (website creation until onboarding is finished).
 *  2. The two role cards render with their subtitles and a documented default.
 *  3. Field visibility: a customer sign-up never shows Salon name or Referral
 *     code; the owner sign-up keeps both.
 *  4. The selected role is stored on the account: `role` in the sign-up
 *     metadata, and backfilled on sign-in only when the account has none.
 *  5. Redirects: customer -> customer app, owner without a website -> the
 *     creation wizard, owner with one -> the workspace, and targeted entries
 *     (`?customer=1`, `?app=1`, plan/template links) keep their destination.
 *  6. The top banner renders on the plain login page and switches the role.
 */
import React from 'react';
import { act, create } from 'react-test-renderer';
import assert from 'node:assert/strict';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const localMap = new Map<string, string>();
const sessionMap = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => localMap.get(k) ?? null,
  setItem: (k: string, v: string) => localMap.set(k, v),
  removeItem: (k: string) => localMap.delete(k),
  clear: () => localMap.clear(),
};
(globalThis as any).sessionStorage = {
  getItem: (k: string) => sessionMap.get(k) ?? null,
  setItem: (k: string, v: string) => sessionMap.set(k, v),
  removeItem: (k: string) => sessionMap.delete(k),
  clear: () => sessionMap.clear(),
};

const assignedUrls: string[] = [];
const replacedUrls: string[] = [];

function makeLocation(rawUrl: string) {
  const parsed = new URL(rawUrl);
  return {
    get href() { return parsed.href; },
    set href(next: string) { parsed.href = next; },
    get origin() { return parsed.origin; },
    get protocol() { return parsed.protocol; },
    get host() { return parsed.host; },
    get hostname() { return parsed.hostname; },
    get pathname() { return parsed.pathname; },
    get search() { return parsed.search; },
    get hash() { return parsed.hash; },
    assign(target: string) {
      assignedUrls.push(target);
      parsed.href = new URL(target, parsed.href).href;
    },
    replace(target: string) {
      replacedUrls.push(target);
      parsed.href = new URL(target, parsed.href).href;
    },
  };
}

let currentLocation = makeLocation('https://nexorasalon.online/login');
Object.defineProperty(globalThis, 'location', {
  configurable: true,
  get: () => currentLocation,
  set: (value: any) => {
    currentLocation = typeof value === 'string' ? makeLocation(value) : value;
  },
});

const historyState = {
  state: null as any,
  replaceState(_state: any, _title: string, url?: string | URL | null) {
    if (url !== undefined && url !== null) currentLocation = makeLocation(new URL(String(url), currentLocation.href).href);
  },
  pushState(_state: any, _title: string, url?: string | URL | null) {
    if (url !== undefined && url !== null) currentLocation = makeLocation(new URL(String(url), currentLocation.href).href);
  },
};
(globalThis as any).history = historyState;

const makeElement = (tag: string) => {
  const attrs = new Map<string, string>();
  return {
    tagName: tag.toUpperCase(),
    textContent: '',
    style: {} as Record<string, string>,
    dataset: {} as Record<string, string>,
    setAttribute: (k: string, v: string) => attrs.set(k, v),
    getAttribute: (k: string) => attrs.get(k) ?? null,
    remove: () => {},
  };
};
(globalThis as any).document = {
  title: '',
  hidden: false,
  head: { appendChild: (node: any) => node },
  body: { style: {} },
  documentElement: { lang: 'en', style: { setProperty() {} } },
  createElement: (tag: string) => makeElement(tag),
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null,
  addEventListener: () => {},
  removeEventListener: () => {},
};
(globalThis as any).window = {
  get location() { return currentLocation; },
  history: historyState,
  localStorage: (globalThis as any).localStorage,
  sessionStorage: (globalThis as any).sessionStorage,
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => true,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  setTimeout,
  clearTimeout,
};

const go = (url: string) => { currentLocation = makeLocation(url); };

const { supabase } = await import('../src/lib/supabase');
const { AuthPage } = await import('../src/components/AuthPage');
const {
  CUSTOMER_APP_PATH,
  DEFAULT_AUTH_ROLE,
  OWNER_DASHBOARD_PATH,
  OWNER_ONBOARDING_PATH,
  metadataRole,
  ownerDestination,
  resolveSelectedRole,
  roleEntrySearch,
  roleMetadata,
} = await import('../src/lib/authRole');

/* ------------------------------------------------------------------ */
/* 1. Pure helpers                                                     */
/* ------------------------------------------------------------------ */
assert.equal(DEFAULT_AUTH_ROLE, 'owner', 'the owner card is the documented default');
assert.equal(resolveSelectedRole({ search: '' }), 'owner', 'a plain /login entry defaults to the owner card');
assert.equal(resolveSelectedRole({ search: '?customer=1' }), 'customer', 'the legacy ?customer link still opens the customer role');
assert.equal(resolveSelectedRole({ search: '?app=1' }), 'customer', 'the customer app entry opens the customer role');
assert.equal(resolveSelectedRole({ search: '', customerMode: true }), 'customer', 'the customerMode prop still opens the customer role');
assert.equal(resolveSelectedRole({ search: '?role=customer' }), 'customer', 'a shared ?role=customer link reproduces the choice');
assert.equal(resolveSelectedRole({ search: '?role=owner&customer=1' }), 'owner', 'an explicit role beats the legacy flag');
assert.equal(resolveSelectedRole({ search: '?role=admin' }), 'owner', 'an unknown role value falls back to the default');

assert.equal(ownerDestination(false), OWNER_ONBOARDING_PATH, 'an owner without a finished website opens the creation wizard');
assert.equal(ownerDestination(true), OWNER_DASHBOARD_PATH, 'an owner with a website opens the workspace');
assert.equal(ownerDestination(null), OWNER_DASHBOARD_PATH, 'an unreadable profile keeps the previous workspace behaviour');
assert.equal(OWNER_ONBOARDING_PATH, '/?create=1');
assert.equal(CUSTOMER_APP_PATH, '/?app=1');

assert.equal(metadataRole({ role: 'customer' }), 'customer', 'the stored role is read back');
assert.equal(metadataRole({ role: 'reseller' }), null, 'an unknown stored role is ignored');
assert.equal(metadataRole(undefined), null, 'accounts without a role are recognised');
assert.deepEqual(roleMetadata('owner'), { role: 'owner' });

assert.equal(roleEntrySearch('', 'customer'), '?role=customer');
assert.equal(roleEntrySearch('?role=customer&customer=1', 'owner'), '?role=owner', 'switching back to owner clears the legacy customer flag');
assert.equal(roleEntrySearch('?template=hair_salon', 'customer'), '?template=hair_salon&role=customer', 'other query parameters survive a role change');

/* ------------------------------------------------------------------ */
/* 2. Supabase stubs                                                   */
/* ------------------------------------------------------------------ */
let mockSession: any = null;
let profileRow: Record<string, unknown> | null = null;
let profileReads = 0;
const updateUserCalls: any[] = [];
const signUpPayloads: any[] = [];

(supabase.auth as any).onAuthStateChange = () => ({ data: { subscription: { unsubscribe: () => {} } } });
(supabase.auth as any).getSession = async () => ({ data: { session: mockSession }, error: null });
(supabase.auth.mfa as any).getAuthenticatorAssuranceLevel = async () => ({ data: { currentLevel: 'aal1', nextLevel: 'aal1' }, error: null });
(supabase.auth as any).signInWithPassword = async ({ email }: { email: string }) => {
  const user = { id: 'role-user-1', email, created_at: '2025-01-01T00:00:00Z', user_metadata: mockSession?.user?.user_metadata ?? {} };
  mockSession = { user };
  return { data: { session: mockSession, user }, error: null };
};
(supabase.auth as any).signUp = async ({ email, options }: any) => {
  signUpPayloads.push(options);
  const user = { id: 'role-user-signup', email, created_at: new Date().toISOString(), user_metadata: options?.data || {} };
  mockSession = { user };
  return { data: { session: mockSession, user }, error: null };
};
(supabase.auth as any).signOut = async () => { mockSession = null; return { error: null }; };
(supabase.auth as any).updateUser = async ({ data }: any) => {
  updateUserCalls.push(data);
  return { data: { user: { ...(mockSession?.user || {}), user_metadata: data } }, error: null };
};
(supabase.auth as any).resetPasswordForEmail = async () => ({ error: null });
(supabase.auth as any).resend = async () => ({ error: null });
(supabase.auth as any).verifyOtp = async () => ({ data: { session: mockSession }, error: null });
(supabase as any).channel = () => { const ch: any = { on: () => ch, subscribe: () => ch }; return ch; };
(supabase as any).removeChannel = async () => 'ok';
(supabase as any).rpc = async (name: string) => {
  if (name === 'studioflow_owner_signup_name_availability') return { data: { full_name_taken: false, salon_name_taken: false }, error: null };
  return { data: true, error: null };
};
(supabase as any).from = (table: string) => {
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    order: () => Promise.resolve({ data: [], error: null }),
    maybeSingle: () => {
      if (table !== 'profiles') return Promise.resolve({ data: null, error: null });
      profileReads += 1;
      return Promise.resolve({ data: profileRow, error: null });
    },
    single: () => Promise.resolve({ data: null, error: null }),
    update: () => ({ eq: () => ({ select: () => ({ maybeSingle: () => Promise.resolve({ data: { id: 'role-user-1' }, error: null }) }) }) }),
  };
  return chain;
};

const textOf = (node: any): string =>
  typeof node === 'string' ? node
    : Array.isArray(node) ? node.map(textOf).join('')
      : node && Array.isArray(node.children) ? node.children.map(textOf).join('') : '';

const byTestId = (root: any, id: string) => root.findAll((node: any) => node.props?.['data-testid'] === id);
const hasTestId = (root: any, id: string) => byTestId(root, id).length > 0;

const fillSignIn = async (root: any, email = 'person@nexora.test', password = 'Password123!') => {
  const emailInput = root.findAllByType('input').find((i: any) => i.props.type === 'email');
  const passwordInput = root.findAllByType('input').find((i: any) => i.props.type === 'password');
  await act(async () => {
    emailInput.props.onChange({ target: { value: email } });
    passwordInput.props.onChange({ target: { value: password } });
  });
};

/** Every navigation the component performed, regardless of API used. */
const navigations = () => [...replacedUrls, ...assignedUrls];

const submit = async (root: any) => {
  await act(async () => { await root.findByType('form').props.onSubmit({ preventDefault() {} }); });
  await act(async () => { await new Promise((resolve) => setImmediate(resolve)); });
};

const reset = (url: string, profile: Record<string, unknown> | null, metadata: Record<string, unknown> = {}) => {
  assignedUrls.length = 0;
  replacedUrls.length = 0;
  updateUserCalls.length = 0;
  signUpPayloads.length = 0;
  profileReads = 0;
  profileRow = profile;
  mockSession = metadata && Object.keys(metadata).length ? { user: { id: 'role-user-1', email: 'person@nexora.test', user_metadata: metadata } } : null;
  go(url);
};

const render = async () => {
  let view: any;
  await act(async () => { view = create(<AuthPage />); });
  return view;
};

/* ------------------------------------------------------------------ */
/* 3. Role cards, banner and field visibility                          */
/* ------------------------------------------------------------------ */
{
  reset('https://nexorasalon.online/login', null);
  mockSession = null;
  const view = await render();
  assert.equal(hasTestId(view.root, 'auth-role-selector'), true, 'the role selector renders on the plain login page');
  const ownerCard = byTestId(view.root, 'auth-role-owner')[0];
  const customerCard = byTestId(view.root, 'auth-role-customer')[0];
  assert.ok(ownerCard, 'the Salon / Shop Owner card renders');
  assert.ok(customerCard, 'the Customer card renders');
  assert.match(textOf(ownerCard), /Salon \/ Shop Owner/, 'the owner card is labelled');
  assert.match(textOf(ownerCard), /Manage salon & create website/, 'the owner card carries its subtitle');
  assert.match(textOf(customerCard), /Customer/, 'the customer card is labelled');
  assert.match(textOf(customerCard), /Book salon appointments/, 'the customer card carries its subtitle');
  assert.equal(ownerCard.props['data-selected'], 'true', 'the owner card is selected by default');
  assert.equal(customerCard.props['data-selected'], 'false', 'the customer card is not selected by default');
  const radios = view.root.findAllByType('input').filter((i: any) => i.props.type === 'radio');
  assert.equal(radios.length, 2, 'the cards are two native radios in one group');
  assert.equal(new Set(radios.map((radio: any) => radio.props.name)).size, 1, 'both radios share one group name');
  assert.equal(radios.filter((radio: any) => radio.props.checked).length, 1, 'exactly one role is selected');
  assert.match(textOf(view.root), /Sign in to NEXORA Salon OS\./, 'the sign-in headline is unchanged');

  const banner = byTestId(view.root, 'auth-customer-banner')[0];
  assert.ok(banner, 'the top banner renders above the plain login form');
  assert.match(textOf(banner), /Looking for a salon appointment\?/, 'the banner keeps its question');
  const customerAppLink = banner.findAllByType('a').find((a: any) => a.props.href === '/?app=1');
  assert.ok(customerAppLink, 'the banner keeps the customer app link');

  await act(async () => { byTestId(view.root, 'auth-customer-banner-switch')[0].props.onClick(); });
  assert.equal(byTestId(view.root, 'auth-role-customer')[0].props['data-selected'], 'true', 'the banner switches the selector to Customer');
  assert.equal(new URLSearchParams(currentLocation.search).get('role'), 'customer', 'the switch is reflected in the address bar');
  assert.equal(hasTestId(view.root, 'auth-customer-banner'), false, 'the banner steps aside once the customer role is active');
  await act(async () => view.unmount());
}

{
  // The legacy ?customer=1 link still lands on the customer role.
  reset('https://nexorasalon.online/login?customer=1&return=glow-salon', null);
  const view = await render();
  assert.equal(byTestId(view.root, 'auth-role-customer')[0].props['data-selected'], 'true', '?customer=1 selects the customer card');
  assert.equal(hasTestId(view.root, 'auth-customer-banner'), false, 'the banner is not repeated for a customer entry');
  await act(async () => view.unmount());
}

{
  // Sign-up fields follow the role.
  reset('https://nexorasalon.online/login?auth=signup', null);
  let view = await render();
  assert.equal(hasTestId(view.root, 'auth-salon-name'), true, 'owner sign-up asks for the salon name');
  assert.equal(view.root.findAllByType('input').some((i: any) => i.props.maxLength === 32), true, 'owner sign-up offers the referral code');
  await act(async () => view.unmount());

  reset('https://nexorasalon.online/login?auth=signup&customer=1', null);
  view = await render();
  assert.equal(hasTestId(view.root, 'auth-full-name'), true, 'customer sign-up asks for the full name');
  assert.equal(hasTestId(view.root, 'auth-salon-name'), false, 'customer sign-up hides the salon name');
  assert.equal(view.root.findAllByType('input').some((i: any) => i.props.maxLength === 32), false, 'customer sign-up hides the referral code');
  // The customer booking model still requires these two, so they stay visible.
  assert.equal(hasTestId(view.root, 'auth-dob'), true, 'customer sign-up keeps the date of birth the booking model requires');
  assert.equal(hasTestId(view.root, 'auth-whatsapp'), true, 'customer sign-up keeps the WhatsApp number the booking model requires');
  await act(async () => view.unmount());

  // A referral that is already attached stays visible so the inviter can be corrected.
  reset('https://nexorasalon.online/login?auth=signup&customer=1&customer_ref=INVITER123', null);
  view = await render();
  const attachedReferral = view.root.findAllByType('input').find((i: any) => i.props.maxLength === 32);
  assert.ok(attachedReferral, 'a customer arriving from a referral still sees the attached inviter code');
  assert.equal(attachedReferral.props.value, 'INVITER123', 'the attached inviter code is prefilled, not hidden');
  await act(async () => view.unmount());
}

/* ------------------------------------------------------------------ */
/* 4. Role stored on the account                                       */
/* ------------------------------------------------------------------ */
{
  reset('https://nexorasalon.online/login?auth=signup', null);
  const view = await render();
  const inputs = view.root.findAllByType('input');
  await act(async () => {
    inputs.find((i: any) => i.props.autoComplete === 'name').props.onChange({ target: { value: 'Asha Rao' } });
    inputs.find((i: any) => i.props.maxLength === 150 && i.props.autoComplete !== 'name').props.onChange({ target: { value: 'Glow Salon' } });
  });
  await fillSignIn(view.root, 'owner-signup@nexora.test', 'Quartz!Pine7');
  await submit(view.root);
  assert.equal(signUpPayloads.at(-1)?.data?.role, 'owner', 'owner sign-up stores role: owner in the account metadata');
  await act(async () => view.unmount());
}

{
  reset('https://nexorasalon.online/login?auth=signup', null);
  let view = await render();
  await act(async () => { byTestId(view.root, 'auth-role-customer')[0].findByType('input').props.onChange(); });
  const inputs = view.root.findAllByType('input');
  await act(async () => {
    inputs.find((i: any) => i.props.autoComplete === 'name').props.onChange({ target: { value: 'Riya Sharma' } });
    inputs.find((i: any) => i.props.type === 'date').props.onChange({ target: { value: '1995-04-12' } });
    inputs.find((i: any) => i.props.autoComplete === 'tel-national').props.onChange({ target: { value: '9876543210' } });
  });
  await fillSignIn(view.root, 'customer-signup@nexora.test', 'Quartz!Pine7');
  await submit(view.root);
  assert.equal(signUpPayloads.at(-1)?.data?.role, 'customer', 'customer sign-up stores role: customer in the account metadata');
  assert.deepEqual(navigations(), [CUSTOMER_APP_PATH], 'a customer sign-up opens the customer app');
  await act(async () => view.unmount());
}

{
  // Sign-in backfills a missing role but never rewrites an existing one.
  reset('https://nexorasalon.online/login', { onboarding_completed: true });
  let view = await render();
  await fillSignIn(view.root);
  await submit(view.root);
  assert.deepEqual(updateUserCalls, [{ role: 'owner' }], 'sign-in records the role for an account that has none');
  await act(async () => view.unmount());

  reset('https://nexorasalon.online/login', { onboarding_completed: true }, { role: 'customer' });
  view = await render();
  await fillSignIn(view.root);
  await submit(view.root);
  assert.deepEqual(updateUserCalls, [], 'sign-in never overwrites a role the account already has');
  await act(async () => view.unmount());
}

/* ------------------------------------------------------------------ */
/* 5. Role-based redirects                                             */
/* ------------------------------------------------------------------ */
{
  // Owner with a finished website -> workspace.
  reset('https://nexorasalon.online/login', { onboarding_completed: true });
  let view = await render();
  await fillSignIn(view.root);
  await submit(view.root);
  assert.deepEqual(replacedUrls, [OWNER_DASHBOARD_PATH], 'an owner with a website lands in the workspace');
  await act(async () => view.unmount());

  // Owner without a website -> creation wizard.
  reset('https://nexorasalon.online/login', { onboarding_completed: false });
  view = await render();
  await fillSignIn(view.root);
  await submit(view.root);
  assert.deepEqual(replacedUrls, [OWNER_ONBOARDING_PATH], 'an owner without a website lands in the creation wizard');
  assert.equal(profileReads > 0, true, 'the destination is decided from the owner profile, not guessed');
  await act(async () => view.unmount());

  // An unreadable profile keeps the previous workspace behaviour.
  reset('https://nexorasalon.online/login', null);
  view = await render();
  await fillSignIn(view.root);
  await submit(view.root);
  assert.deepEqual(replacedUrls, [OWNER_DASHBOARD_PATH], 'an unreadable profile still reaches the workspace');
  await act(async () => view.unmount());

  // Customer role -> customer app.
  reset('https://nexorasalon.online/login?auth=signin', null);
  view = await render();
  await act(async () => { byTestId(view.root, 'auth-role-customer')[0].findByType('input').props.onChange(); });
  await fillSignIn(view.root);
  await submit(view.root);
  assert.deepEqual(navigations(), [CUSTOMER_APP_PATH], 'a customer sign-in opens the customer app');
  assert.ok(!navigations().includes(OWNER_DASHBOARD_PATH), 'a customer sign-in never enters the owner workspace');
  await act(async () => view.unmount());
}

{
  // Targeted entries keep the destination the link asked for.
  const targeted = [
    'https://nexorasalon.online/login?customer=1&return=glow-salon',
    'https://nexorasalon.online/login?app=1',
    'https://nexorasalon.online/login?template=hair_salon&create=1',
    'https://nexorasalon.online/login?pricing_plan=grow&billing_interval=annual',
  ];
  for (const url of targeted) {
    reset(url, { onboarding_completed: false });
    const view = await render();
    await fillSignIn(view.root);
    await submit(view.root);
    assert.deepEqual(replacedUrls, [], `${url} keeps its own destination instead of the role default`);
    if (!url.includes('pricing_plan')) {
      assert.deepEqual(assignedUrls, [], `${url} does not add a role redirect`);
    }
    await act(async () => view.unmount());
  }
}

/* ------------------------------------------------------------------ */
/* 6. Owner sign-up with an unfinished website                         */
/* ------------------------------------------------------------------ */
{
  reset('https://nexorasalon.online/login?auth=signup', { onboarding_completed: false });
  const view = await render();
  const inputs = view.root.findAllByType('input');
  await act(async () => {
    inputs.find((i: any) => i.props.autoComplete === 'name').props.onChange({ target: { value: 'Asha Rao' } });
    inputs.find((i: any) => i.props.maxLength === 150 && i.props.autoComplete !== 'name').props.onChange({ target: { value: 'Glow Salon' } });
  });
  await fillSignIn(view.root, 'new-owner@nexora.test', 'Quartz!Pine7');
  await submit(view.root);
  assert.deepEqual(replacedUrls, [OWNER_ONBOARDING_PATH], 'a new owner continues into the website creation wizard');
  await act(async () => view.unmount());
}

{
  reset('https://nexorasalon.online/login?auth=signup', { onboarding_completed: true });
  const view = await render();
  const inputs = view.root.findAllByType('input');
  await act(async () => {
    inputs.find((i: any) => i.props.autoComplete === 'name').props.onChange({ target: { value: 'Asha Rao' } });
    inputs.find((i: any) => i.props.maxLength === 150 && i.props.autoComplete !== 'name').props.onChange({ target: { value: 'Glow Salon' } });
  });
  await fillSignIn(view.root, 'repeat-owner@nexora.test', 'Quartz!Pine7');
  await submit(view.root);
  assert.deepEqual(replacedUrls, [], 'an owner who already has a website keeps the in-place workspace boot');
  await act(async () => view.unmount());
}

// A mounted Supabase auth listener keeps a handle open; exit explicitly so the
// suite finishes as fast as it asserts.
console.log('PASS: role cards default to Salon / Shop Owner, keep their subtitles, drive field visibility (customer hides salon name and referral), are stored on the account metadata without overwriting existing roles, and send customers to the customer app, new owners to the creation wizard and returning owners to the workspace while targeted links keep their own destination.');
process.exit(0);
