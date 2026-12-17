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
 *  2. Configuration checks: the browser Supabase clients use the
 *     persistent localStorage-backed adapter, .env.example never assigns a privileged
 *     value to a VITE_* variable, and .env files stay gitignored.
 *  3. Behavioural test of the storage adapter itself: legacy localStorage
 *     tokens migrate from sessionStorage to localStorage, writes prefer the
 *     persistent store, sign-out removes every copy, startup migration carries
 *     legacy Supabase sessions forward while keeping PKCE verifiers tab-scoped,
 *     and storage-blocked environments fall back to memory.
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
assert.match(supabaseLib, /storage:\s*createPersistentAuthStorage\(/, 'root browser client must use persistent Supabase auth storage');
assert.ok(supabaseLib.includes("storageKey: AUTH_STORAGE_KEY"), 'root browser client keeps the stable application storage key');
assert.ok(supabaseLib.includes('migrateSessionAuthTokens'), 'root browser client migrates sessions from the previous tab-only store');
assert.ok(supabaseLib.indexOf('migrateSessionAuthTokens(AUTH_STORAGE_KEY)') < supabaseLib.indexOf('export const supabase = createClient'), 'legacy sessions and PKCE verifier migrate before the Supabase client initializes');
assert.ok(!/auth:\s*\{[^}]*localStorage/.test(supabaseLib), 'root browser client must not reference localStorage');
const authStorage = read('src/lib/authStorage.ts');
for (const token of ['sessionStorage', 'localStorage', 'migrateSessionAuthTokens', 'createPersistentAuthStorage', 'hasPersistedAuthSession']) {
  assert.ok(authStorage.includes(token), `src/lib/authStorage.ts exports ${token}`);
}
const appRouter = read('src/AppRouter.tsx');
assert.ok(appRouter.includes('hasPersistedAuthSession'), 'router reads the persisted session through the shared helper');
assert.ok(!appRouter.includes("localStorage.getItem('studioflow_supabase_session')"), 'router never reads tokens from localStorage');
assert.ok(appRouter.includes("window.addEventListener('storage', refreshAuthentication)"), 'router reacts to cross-tab auth storage changes');
assert.ok(appRouter.includes('shouldLoadAuthenticatedRootApplication(window.location, authenticated)'), 'a persisted session on the platform root loads the full app after hydration');
const publicRoutePolicy = read('src/lib/publicRoutePolicy.ts');
assert.ok(publicRoutePolicy.includes('export function shouldLoadAuthenticatedRootApplication'), 'authenticated root restoration is isolated to the route policy');
const authSessionHook = read('src/lib/useAuthSession.ts');
assert.ok(authSessionHook.includes('sessionCheckInFlight'), 'auth initialization shares a single in-flight session request');
assert.ok(authSessionHook.includes('isDefinitiveSessionFailure'), 'definitively revoked refresh tokens are distinguished from transient errors');
assert.ok(authSessionHook.includes('ready: previous.ready && Boolean(previous.session)'), 'temporary refresh/network errors do not eject an already-authenticated workspace');
assert.match(authSessionHook, /if \(event === 'INITIAL_SESSION'\) return;/, 'unverified initial SDK callbacks cannot replace the verified session');
const application = read('src/App.tsx');
assert.ok(application.includes('resumeWorkspaceEntry'), 'saved owner workspace resumes from the platform root');
assert.ok(application.includes("metadataRole(session?.user.user_metadata)!=='customer'"), 'owner sessions resume even when a legacy account has no saved UI-state cache');
assert.ok(application.includes('if(publicHomeRoute&&authReady&&!resumeWorkspaceEntry)'), 'the public homepage cannot flash before a persisted session is restored');
assert.ok(application.includes('saveWorkspaceRecovery(session.user.id,cacheKey,value)'), 'workspace autosave mirrors the user-owned draft into IndexedDB');
assert.ok(application.includes('readWorkspaceRecovery(session.user.id,cacheKey)') && application.includes('readWorkspaceRecovery(session.user.id,recoveryKey)'), 'workspace boot and offline fallback read the owner-scoped IndexedDB copy');
assert.match(application, /const alreadyDirty=unverifiedBaseline\.current\|\|!sameWorkspace\(latest\.current,JSON\.parse\(lastSaved\.current\)\);\s*if\(alreadyDirty\)\{setRecoveryNotice\(true\);return;\}/, 'late IndexedDB recovery never overwrites unsaved edits');
assert.ok(!application.includes('recoveryCheckReady'), 'optional IndexedDB opening never blocks the existing cloud/local workspace render');
assert.ok(application.includes('clearWorkspaceRecovery(session.user.id,cacheKey)'), 'successful cloud saves and explicit discard clear only the current user recovery record');
assert.ok(application.includes('setTimeout(save,800)'), 'workspace autosave retains the 800ms debounce');
assert.ok(application.includes("browserDocument?.addEventListener('focusout',onFocusOut)"), 'workspace autosave flushes when a user leaves a form field');
assert.ok(application.includes('Offline – Saved on this device'), 'offline state distinguishes local persistence from cloud save');
const ownerWorkspace = read('src/components/OwnerWorkspace.tsx');
assert.ok(ownerWorkspace.includes('initialModuleId'), 'owner editor accepts a previously selected safe module');
assert.ok(ownerWorkspace.includes('studioflow_workspace_ui_'), 'owner editor stores its active module by user ID');
const wizard = read('src/components/OnboardingWizard.tsx');
assert.ok(wizard.includes('progressKey') && wizard.includes('localStorage.setItem(progressKey'), 'website builder restores its validated current step');
const draftStore = read('src/lib/workspacePersistence.ts');
assert.match(application, /localDraftWrite\.current[\s\S]*?saveWorkspaceRecovery\(session\.user\.id,cacheKey,value\)/, 'draft writes are queued in the workspace');
assert.match(application, /await localDraftWrite\.current[\s\S]*?clearWorkspaceRecovery\(session\.user\.id,cacheKey\)/, 'the cloud save waits for queued local writes before clearing recovery');
assert.match(draftStore, /transaction\.store\.put\([\s\S]*?recoveryKey\(ownerId, storageKey\)/, 'IndexedDB recovery writes are scoped to the owner and workspace');
const signOutCalls = [...application.matchAll(/supabase\.auth\.signOut\(([^)]*)\)/g)];
assert.ok(signOutCalls.length >= 5, 'all app-level explicit sign-out paths are checked');
for (const call of signOutCalls) assert.match(call[1], /scope\s*:\s*['"]local['"]/, 'app-level sign-out must clear the browser session without revoking other devices');

const vedaApi = read('veda-sanjeevani/src/lib/api.ts');
assert.match(vedaApi, /storage:\s*createPersistentAuthStorage\(/, 'Veda uses its own durable session adapter');
const vedaAuthStorage = read('veda-sanjeevani/src/lib/authStorage.ts');
assert.match(vedaAuthStorage, /else if \(trySet\(persistent, key, value\)\) \{\s*tryRemove\(tabStore, key\)/, 'Veda migrates legacy tab sessions only after writing the durable copy');
console.log('ok: root browser client uses durable session storage; Veda migrates tab sessions through its own adapter');

/* ---------- authenticated platform-root restoration ---------- */
const routeWorkdir = mkdtempSync(join(tmpdir(), 'auth-root-route-audit-'));
const routeBundle = await build({
  entryPoints: [join(root, 'src/lib/publicRoutePolicy.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const routeBundlePath = join(routeWorkdir, 'publicRoutePolicy.mjs');
writeFileSync(routeBundlePath, routeBundle.outputFiles[0].text);
const { shouldLoadAuthenticatedRootApplication } = await import(pathToFileURL(routeBundlePath).href);
assert.equal(shouldLoadAuthenticatedRootApplication({ pathname: '/', hostname: 'nexorasalon.online' }, true), true, 'signed-in owner opening platform root restores the app');
assert.equal(shouldLoadAuthenticatedRootApplication({ pathname: '/index.html', hostname: 'nexorasalon.online' }, true), true, 'platform index document restores the app');
assert.equal(shouldLoadAuthenticatedRootApplication({ pathname: '/', hostname: 'nexorasalon.online' }, false), false, 'signed-out visitors keep the public homepage');
assert.equal(shouldLoadAuthenticatedRootApplication({ pathname: '/', hostname: 'salon.nexorasalon.online' }, true), false, 'salon storefront subdomains are never hijacked');
assert.equal(shouldLoadAuthenticatedRootApplication({ pathname: '/pricing', hostname: 'nexorasalon.online' }, true), false, 'marketing routes remain public');
rmSync(routeWorkdir, { recursive: true, force: true });
console.log('ok: authenticated platform-root sessions resume the app without changing public or storefront routes');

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
const { createPersistentAuthStorage, migrateSessionAuthTokens, hasPersistedAuthSession } = await import(pathToFileURL(bundlePath).href);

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

// 1. A valid session from the old tab-only store migrates to persistent storage.
{
  const session = makeStorage({ studioflow_supabase_session: sessionJson });
  const persistent = makeStorage();
  const restore = stubGlobals(session, persistent);
  const storage = createPersistentAuthStorage();
  assert.equal(storage.getItem('studioflow_supabase_session'), sessionJson, 'old tab session remains usable');
  assert.equal(persistent.getItem('studioflow_supabase_session'), sessionJson, 'session migrates to durable localStorage');
  assert.equal(session.getItem('studioflow_supabase_session'), null, 'old tab-only copy is deleted only after durable write');
  assert.equal(hasPersistedAuthSession(), true, 'persisted session detected after migration');
  restore();
}
// Existing pre-persistence localStorage sessions remain available as legacy sessions.
{
  const session = makeStorage();
  const persistent = makeStorage({ studioflow_supabase_session: sessionJson });
  const restore = stubGlobals(session, persistent);
  const storage = createPersistentAuthStorage();
  assert.equal(storage.getItem('studioflow_supabase_session'), sessionJson, 'existing localStorage session is retained');
  assert.equal(persistent.getItem('studioflow_supabase_session'), sessionJson, 'legacy durable session is not deleted or downgraded');
  restore();
}
// 3. New token writes prefer localStorage and remain available to a new app instance.
{
  const session = makeStorage();
  const persistent = makeStorage();
  const restore = stubGlobals(session, persistent);
  const storage = createPersistentAuthStorage();
  storage.setItem('studioflow_supabase_session', sessionJson);
  assert.equal(persistent.getItem('studioflow_supabase_session'), sessionJson, 'new writes use localStorage');
  assert.equal(session.getItem('studioflow_supabase_session'), null, 'no tab-only copy is required when persistent storage works');
  assert.equal(createPersistentAuthStorage().getItem('studioflow_supabase_session'), sessionJson, 'a fresh client instance restores the same session');
  assert.equal(hasPersistedAuthSession(), true, 'router detects durable session');
  restore();
}
// 4. Supabase sign-out storage removal clears persistent, fallback and memory copies.
{
  const session = makeStorage({ studioflow_supabase_session: sessionJson });
  const persistent = makeStorage({ studioflow_supabase_session: sessionJson });
  const restore = stubGlobals(session, persistent);
  const storage = createPersistentAuthStorage();
  storage.removeItem('studioflow_supabase_session');
  assert.equal(session.getItem('studioflow_supabase_session'), null, 'session fallback removed on sign-out');
  assert.equal(persistent.getItem('studioflow_supabase_session'), null, 'durable session removed on sign-out');
  restore();
}
// 5. Startup migration selects the active tab session, removes duplicate token copies,
// preserves a tab-scoped PKCE verifier, and leaves unrelated user data untouched.
{
  const session = makeStorage({
    studioflow_supabase_session: sessionJson,
    'sb-ziexample-auth-token': sessionJson,
    'sb-ziexample-auth-token-code-verifier': 'verifier-value',
  });
  const persistent = makeStorage({
    salon_guest_booking_info: '{"name":"Keep Me"}',
    studioflow_draft_123: '{"draft":true}',
    studioflow_pending_ref: 'REF123',
  });
  const restore = stubGlobals(session, persistent);
  const migrated = migrateSessionAuthTokens();
  assert.equal(migrated, 2, 'the selected tab session and PKCE verifier are re-homed once');
  assert.equal(persistent.getItem('studioflow_supabase_session'), sessionJson);
  assert.equal(persistent.getItem('sb-ziexample-auth-token'), null, 'obsolete default session key is not retained');
  assert.equal(session.getItem('studioflow_supabase_session'), null);
  assert.equal(session.getItem('sb-ziexample-auth-token'), null, 'duplicate tab token is removed after durable copy exists');
  assert.equal(session.getItem('sb-ziexample-auth-token-code-verifier'), null, 'old PKCE key is removed after the current key is written');
  assert.equal(session.getItem('studioflow_supabase_session-code-verifier'), 'verifier-value', 'PKCE verifier is available under the current key but remains tab-scoped');
  assert.equal(persistent.getItem('salon_guest_booking_info'), '{"name":"Keep Me"}', 'guest details are preserved');
  assert.equal(persistent.getItem('studioflow_draft_123'), '{"draft":true}', 'workspace drafts are preserved');
  assert.equal(persistent.getItem('studioflow_pending_ref'), 'REF123', 'referral attribution is preserved');
  restore();
}
// 6. An older Supabase default localStorage session and PKCE verifier migrate
// to the current app session key and tab-scoped verifier respectively.
{
  const session = makeStorage();
  const persistent = makeStorage({
    'sb-ziexample-auth-token': sessionJson,
    'sb-ziexample-auth-token-code-verifier': 'legacy-verifier',
    salon_guest_booking_info: '{"name":"Keep Me"}',
  });
  const restore = stubGlobals(session, persistent);
  const migrated = migrateSessionAuthTokens();
  assert.equal(migrated, 2, 'legacy session and verifier are safely migrated');
  assert.equal(persistent.getItem('studioflow_supabase_session'), sessionJson, 'old default-key session is rehomed to current key');
  assert.equal(persistent.getItem('sb-ziexample-auth-token'), null, 'old default session key is removed after promotion');
  assert.equal(session.getItem('studioflow_supabase_session-code-verifier'), 'legacy-verifier', 'old PKCE verifier is re-keyed into sessionStorage for the current Supabase client');
  assert.equal(session.getItem('sb-ziexample-auth-token-code-verifier'), null, 'old PKCE key is removed only after the current key is written');
  assert.equal(persistent.getItem('sb-ziexample-auth-token-code-verifier'), null, 'PKCE verifier is not kept in localStorage');
  assert.equal(persistent.getItem('salon_guest_booking_info'), '{"name":"Keep Me"}', 'unrelated data remains untouched');
  restore();
}
// 7. The durable session takes precedence over an older tab copy.
{
  const tabSession = JSON.stringify({ access_token: 'new-tab', refresh_token: 'active-refresh' });
  const session = makeStorage({ studioflow_supabase_session: tabSession });
  const persistent = makeStorage({ studioflow_supabase_session: JSON.stringify({ access_token: 'stale', refresh_token: 'old-refresh' }) });
  const restore = stubGlobals(session, persistent);
  migrateSessionAuthTokens();
  assert.equal(JSON.parse(persistent.getItem('studioflow_supabase_session')).refresh_token, 'old-refresh', 'existing durable session takes precedence over tab-scoped copies');
  assert.equal(session.getItem('studioflow_supabase_session'), null, 'active tab copy is removed only after durable replacement succeeds');
  restore();
}
// 8. When durable storage is blocked, sessionStorage works for this tab; if both are blocked, memory remains the final fallback.
{
  const session = makeStorage();
  const blockedLocal = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  const restore = stubGlobals(session, blockedLocal);
  const storage = createPersistentAuthStorage();
  storage.setItem('studioflow_supabase_session', sessionJson);
  assert.equal(session.getItem('studioflow_supabase_session'), sessionJson, 'sessionStorage fallback retains this tab session');
  assert.equal(storage.getItem('studioflow_supabase_session'), sessionJson);
  storage.removeItem('studioflow_supabase_session');
  assert.equal(storage.getItem('studioflow_supabase_session'), null);
  restore();
}
{
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  const restore = stubGlobals(blocked, blocked);
  const storage = createPersistentAuthStorage();
  storage.setItem('studioflow_supabase_session', sessionJson);
  assert.equal(storage.getItem('studioflow_supabase_session'), sessionJson, 'memory fallback keeps the session for the tab');
  storage.removeItem('studioflow_supabase_session');
  assert.equal(storage.getItem('studioflow_supabase_session'), null, 'memory fallback honours sign-out');
  assert.equal(hasPersistedAuthSession(), false);
  restore();
}
rmSync(workdir, { recursive: true, force: true });
console.log('ok: durable auth storage migration, restart restoration, cross-instance reads and sign-out cleanup');
console.log('PASS: secrets and auth-token storage audit');
