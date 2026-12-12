import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
import { build } from 'esbuild';

/**
 * Secrets & auth-token storage audit (offline).
 *
 * Three layers of proof:
 *  1. Static scan of every browser-served source (root app, Veda Sanjeevani
 *     frontend): no localStorage access with a token-like key, no privileged
 *     secret/credential values shipped to the client.
 *  2. Configuration checks: both browser Supabase clients use the durable
 *     Supabase Auth storage adapter, .env.example never assigns privileged
 *     values to VITE_* variables, and .env files stay gitignored.
 *  3. Behavioural tests prove localStorage survives a new-tab adapter instance,
 *     the previous sessionStorage-only build migrates without deleting the only
 *     copy, a newer durable token wins over a stale tab token, explicit sign-out
 *     removes all copies, unrelated cached data stays intact and blocked storage
 *     falls back only to tab/memory storage (not a false persistence guarantee).
 *
 * No network access, no real credentials.
 */

const root = process.cwd();
const TEXT_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.mjs', '.html', '.css', '.json', '.svg', '.webmanifest', '.xml', '.txt']);
const browserRoots = ['src', 'public', 'veda-sanjeevani/src'];
const browserFiles = [];
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage']);

function collect(entry) {
  const stat = statSync(entry);
  if (stat.isDirectory()) {
    if (SKIP_DIRS.has(entry.split('/').pop())) return;
    for (const child of readdirSync(entry)) collect(join(entry, child));
    return;
  }
  if (stat.size > 1024 * 1024) return;
  if (TEXT_EXTENSIONS.has(extname(entry).toLowerCase())) browserFiles.push(entry);
}
for (const base of browserRoots) collect(join(root, base));
for (const file of ['index.html', 'login.html', 'sw.js', 'middleware.js']) browserFiles.push(join(root, file));

const TOKEN_ISH_CALL = /localStorage\s*\.\s*(getItem|setItem|removeItem)\s*\(/;
const TOKEN_ISH_LINE = /access_token|refresh_token|auth[-_]?token|supabase_session|jwt|secret|service[-_]?role|bearer/i;
const PRIVILEGED_VALUE_PATTERNS = [
  /sb_secret_[A-Za-z0-9_-]{8,}/,
  /eyJhbGciOi[A-Za-z0-9_-]{10,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /(SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SECRET_KEY|RAZORPAY_KEY_SECRET|RAZORPAY_WEBHOOK_SECRET|RESEND_API_KEY|GEMINI_API_KEY|NEXORA_CRM_LEAD_TOKEN|STUDIOFLOW_MARKETING_WHATSAPP_TOKEN|NEXORA_WA_ACCESS_TOKEN|TURNSTILE_SECRET_KEY)\s*[:=]\s*['"][^'"]{6,}['"]/,
  /JWT_SECRET|jwtSecret/,
];

for (const file of browserFiles) {
  const relative = file.slice(root.length + 1);
  const text = readFileSync(file, 'utf8');
  const lines = text.split('\n');
  lines.forEach((line, index) => {
    if (TOKEN_ISH_CALL.test(line) && TOKEN_ISH_LINE.test(line)) {
      assert.fail(`${relative}:${index + 1} reads/writes a token-like key in localStorage: ${line.trim().slice(0, 120)}`);
    }
  });
  for (const pattern of PRIVILEGED_VALUE_PATTERNS) {
    const match = text.match(pattern);
    assert.equal(match, null, `${relative} contains a privileged secret value matching ${pattern}: ${match?.[0]?.slice(0, 40)}`);
  }
}
console.log(`ok: scanned ${browserFiles.length} browser-served files — no token-like localStorage access, no privileged secret values`);

/* ---------- .env.example ---------- */
const envExample = readFileSync('.env.example', 'utf8');
for (const rawLine of envExample.split('\n')) {
  const line = rawLine.trim();
  if (!/^VITE_[A-Z0-9_]*(SECRET|SERVICE|PRIVATE|PASSWORD|JWT|TOKEN)[A-Z0-9_]*=/.test(line)) continue;
  const value = line.slice(line.indexOf('=') + 1).trim().replace(/^['"]|['"]$/g, '');
  assert.equal(value, '', `.env.example must never assign a privileged value to ${line.split('=')[0]}`);
}
assert.ok(readFileSync('.gitignore', 'utf8').split('\n').some((line) => line.trim() === '.env*'), '.gitignore must keep .env files out of git');
console.log('ok: .env.example carries no privileged VITE_* values and .env stays gitignored');

/* ---------- structural wiring ---------- */
const read = (relative) => readFileSync(join(root, relative), 'utf8');
const supabaseLib = read('src/lib/supabase.ts');
assert.match(supabaseLib, /persistSession:\s*true/, 'root browser client enables Supabase session persistence');
assert.match(supabaseLib, /autoRefreshToken:\s*true/, 'root browser client enables supported Supabase refresh-token handling');
assert.match(supabaseLib, /storage:\s*createPersistentAuthStorage\(/, 'root client uses the durable Supabase Auth adapter');
assert.ok(supabaseLib.includes("storageKey: AUTH_STORAGE_KEY"), 'root browser client keeps the stable application storage key');
assert.ok(supabaseLib.includes('removeLegacyAuthTokens(AUTH_STORAGE_KEY)'), 'root client migrates old tab-only token copies before Supabase initializes');
assert.ok(supabaseLib.indexOf('removeLegacyAuthTokens(AUTH_STORAGE_KEY)') < supabaseLib.indexOf('createClient('), 'legacy migration runs before Supabase Auth storage initialization');
const supabaseExecutableSource = supabaseLib.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
assert.ok(!/service[_-]?role|SUPABASE_SERVICE_ROLE_KEY|sb_secret_/i.test(supabaseExecutableSource), 'browser Supabase client contains no privileged credential in executable code');
assert.ok(!/auth:\s*\{[^}]*localStorage/.test(supabaseLib), 'client relies on the adapter, not ad-hoc token manipulation');

const authStorage = read('src/lib/authStorage.ts');
for (const token of ['sessionStorage', 'localStorage', 'removeLegacyAuthTokens', 'createPersistentAuthStorage', 'createSessionAuthStorage', 'hasPersistedAuthSession']) {
  assert.ok(authStorage.includes(token), `src/lib/authStorage.ts includes ${token}`);
}
assert.ok(authStorage.includes('durableValue !== null'), 'a durable current session wins over stale tab-scoped data');

const appRouter = read('src/AppRouter.tsx');
assert.ok(appRouter.includes('hasPersistedAuthSession'), 'router checks the shared durable-session hint');
assert.ok(!appRouter.includes("localStorage.getItem('studioflow_supabase_session')"), 'router never reads auth tokens directly');
const authHook = read('src/lib/useAuthSession.ts');
for (const token of ['getSession()', 'getUser(candidateSession.access_token)', 'isTransientAuthError', "addEventListener('online'", "addEventListener('visibilitychange'", "signOut({ scope: 'local' })"]) {
  assert.ok(authHook.includes(token), `startup auth restore handles ${token}`);
}
assert.ok(authHook.includes("if (event === 'INITIAL_SESSION') return"), 'startup session notification is not exposed before server verification');
assert.ok(authHook.includes('stillUnexpired'), 'an unexpired session can be used for cached work while offline');
assert.ok(authHook.includes('Your session is no longer valid'), 'a server-rejected session requires reauthentication');

const vedaApi = read('veda-sanjeevani/src/lib/api.ts');
assert.ok(vedaApi.includes('createPersistentAuthStorage'), 'Veda Sanjeevani also uses persistent Supabase Auth storage');
const vedaAuthStorage = read('veda-sanjeevani/src/lib/authStorage.ts');
assert.ok(vedaAuthStorage.includes('createPersistentAuthStorage'), 'Veda Sanjeevani ships the persistent storage adapter');
console.log('ok: root and Veda browser clients use persistent Supabase Auth with server-verified startup and safe legacy migration');

/* ---------- behavioural audit of the adapter ---------- */
const workdir = mkdtempSync(join(tmpdir(), 'auth-storage-audit-'));
const bundle = await build({
  entryPoints: [join(root, 'src/lib/authStorage.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const bundlePath = join(workdir, 'authStorage.mjs');
writeFileSync(bundlePath, bundle.outputFiles[0].text);
const { createPersistentAuthStorage, removeLegacyAuthTokens, hasPersistedAuthSession } = await import(pathToFileURL(bundlePath).href);

const makeStorage = (seed = {}) => {
  const map = new Map(Object.entries(seed));
  return {
    _map: map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
    get length() { return map.size; },
    key: (index) => [...map.keys()][index] ?? null,
  };
};
const stubGlobals = (session, local) => {
  const previous = { session: globalThis.sessionStorage, local: globalThis.localStorage, window: globalThis.window };
  if (session === undefined) delete globalThis.sessionStorage; else globalThis.sessionStorage = session;
  if (local === undefined) delete globalThis.localStorage; else globalThis.localStorage = local;
  if (typeof globalThis.window !== 'undefined') delete globalThis.window;
  return () => {
    if (previous.session === undefined) delete globalThis.sessionStorage; else globalThis.sessionStorage = previous.session;
    if (previous.local === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous.local;
    if (previous.window !== undefined) globalThis.window = previous.window;
  };
};
const sessionJson = JSON.stringify({ access_token: 'a.b.c', refresh_token: 'refresh-value', expires_at: 4_000_000_000 });

/* 1. A successful sign-in write is durable and survives a fresh tab/adapter. */
{
  const durable = makeStorage();
  const firstTab = stubGlobals(makeStorage(), durable);
  const first = createPersistentAuthStorage();
  first.setItem('studioflow_supabase_session', sessionJson);
  assert.equal(durable.getItem('studioflow_supabase_session'), sessionJson, 'sign-in writes to localStorage');
  assert.equal(globalThis.sessionStorage.getItem('studioflow_supabase_session'), null, 'successful durable writes leave no tab-only duplicate');
  assert.equal(hasPersistedAuthSession(), true, 'durable session hint detects localStorage');
  firstTab();

  const secondTab = stubGlobals(makeStorage(), durable);
  const second = createPersistentAuthStorage();
  assert.equal(second.getItem('studioflow_supabase_session'), sessionJson, 'a fresh tab restores the same session');
  secondTab();
}

/* 2. Previous sessionStorage-only StudioFlow builds migrate without data loss. */
{
  const tab = makeStorage({
    studioflow_supabase_session: sessionJson,
    'sb-ziexample-auth-token': sessionJson,
    'sb-ziexample-auth-token-code-verifier': 'pkce-verifier',
    salon_guest_booking_info: '{"name":"Keep Me"}',
    studioflow_draft_123: '{"draft":true}',
  });
  const durable = makeStorage();
  const restore = stubGlobals(tab, durable);
  const migrated = removeLegacyAuthTokens();
  assert.equal(migrated, 3, 'known Supabase auth keys migrate');
  assert.equal(durable.getItem('studioflow_supabase_session'), sessionJson);
  assert.equal(durable.getItem('sb-ziexample-auth-token'), sessionJson);
  assert.equal(durable.getItem('sb-ziexample-auth-token-code-verifier'), 'pkce-verifier');
  assert.equal(tab.getItem('studioflow_supabase_session'), null, 'source is removed only after durable write');
  assert.equal(tab.getItem('salon_guest_booking_info'), '{"name":"Keep Me"}', 'unrelated guest data is preserved');
  assert.equal(tab.getItem('studioflow_draft_123'), '{"draft":true}', 'unrelated workspace draft data is preserved');
  restore();
}

/* 3. Existing durable tokens win; stale copies from an older tab are discarded. */
{
  const tab = makeStorage({ studioflow_supabase_session: 'stale-tab-token' });
  const durable = makeStorage({ studioflow_supabase_session: sessionJson });
  const restore = stubGlobals(tab, durable);
  assert.equal(removeLegacyAuthTokens(), 0, 'a current durable token is not overwritten');
  assert.equal(createPersistentAuthStorage().getItem('studioflow_supabase_session'), sessionJson);
  assert.equal(tab.getItem('studioflow_supabase_session'), null, 'stale duplicate is removed only after durable copy is confirmed');
  assert.equal(durable.getItem('studioflow_supabase_session'), sessionJson);
  restore();
}

/* 4. Adapter sign-out cleanup removes every copy and its memory fallback. */
{
  const tab = makeStorage({ studioflow_supabase_session: 'stale-tab-token' });
  const durable = makeStorage({ studioflow_supabase_session: sessionJson });
  const restore = stubGlobals(tab, durable);
  const auth = createPersistentAuthStorage();
  auth.removeItem('studioflow_supabase_session');
  assert.equal(durable.getItem('studioflow_supabase_session'), null, 'sign-out removes localStorage');
  assert.equal(tab.getItem('studioflow_supabase_session'), null, 'sign-out removes sessionStorage');
  restore();
}

/* 5. Blocked durable storage uses a same-tab fallback, not a false durability claim. */
{
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  const restore = stubGlobals(blocked, blocked);
  const auth = createPersistentAuthStorage();
  auth.setItem('studioflow_supabase_session', sessionJson);
  assert.equal(auth.getItem('studioflow_supabase_session'), sessionJson, 'memory fallback remains available in this tab');
  auth.removeItem('studioflow_supabase_session');
  assert.equal(auth.getItem('studioflow_supabase_session'), null, 'explicit sign-out removes memory fallback');
  assert.equal(hasPersistedAuthSession(), false, 'a memory fallback is not reported as durable');
  restore();
}

/* 6. Durable legacy sessions and unrelated user data are never swept. */
{
  const tab = makeStorage({
    'sb-ziexample-auth-token': sessionJson,
    'studioflow_draft_123': '{"draft":true}',
    'studioflow_pending_ref': 'REF123',
  });
  const durable = makeStorage({
    'sb-ziexample-auth-token': 'newer-token',
    studioflow_supabase_session: 'existing-durable-session',
  });
  const restore = stubGlobals(tab, durable);
  removeLegacyAuthTokens();
  assert.equal(durable.getItem('sb-ziexample-auth-token'), 'newer-token');
  assert.equal(durable.getItem('studioflow_supabase_session'), 'existing-durable-session');
  assert.equal(tab.getItem('studioflow_draft_123'), '{"draft":true}');
  assert.equal(tab.getItem('studioflow_pending_ref'), 'REF123');
  restore();
}

rmSync(workdir, { recursive: true, force: true });
console.log('ok: persistent browser storage survives tab recreation, preserves legacy data, honours durable precedence and clears all copies on explicit sign-out');
console.log('PASS: secrets and auth-token storage audit');
