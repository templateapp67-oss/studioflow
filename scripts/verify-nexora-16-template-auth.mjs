import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');
const catalogue = read('src/lib/nexoraTemplateCatalogue.ts');
const templates = [...catalogue.matchAll(
  /\{\s*templateId:\s*'([^']+)'[\s\S]*?displayName:\s*'([^']+)'[\s\S]*?templateNumber:\s*'(\d{2})'/g,
)].map((match) => ({ id: match[1], name: match[2], number: match[3] }));

assert.equal(templates.length, 16, 'NEXORA must publish exactly 16 template metadata entries');
assert.equal(new Set(templates.map((template) => template.id)).size, 16, 'template IDs must be unique');
assert.deepEqual(templates.map((template) => template.number), Array.from(
  { length: 16 }, (_, index) => String(index + 1).padStart(2, '0'),
), 'template display order must remain 01 through 16');

const categoryTemplates = read('src/categoryTemplates.ts');
for (const template of templates) {
  assert.match(
    categoryTemplates,
    new RegExp("id:\\s*['\"]" + template.id + "['\"]"),
    'template ' + template.number + ' (' + template.id + ') must resolve to a category template',
  );
}

const authPage = read('src/components/AuthPage.tsx');
const app = read('src/App.tsx');
const router = read('src/AppRouter.tsx');
const routePolicy = read('src/lib/publicRoutePolicy.ts');
const authRoutes = read('src/lib/authRoutes.ts');
const authStorage = read('src/lib/authStorage.ts');
const sessionHook = read('src/lib/useAuthSession.ts');
const supabase = read('src/lib/supabase.ts');
const vercel = JSON.parse(read('vercel.json'));

assert.match(authPage, /from ['"]\.\.\/lib\/supabase['"]/, 'AuthPage must import the shared Supabase client');
assert.match(authPage, /supabase\.auth\.signUp\(/, 'signup must use Supabase Auth');
assert.match(authPage, /supabase\.auth\.verifyOtp\(/, 'signup OTP verification must use Supabase Auth');
assert.match(authPage, /supabase\.auth\.resend\(/, 'OTP resend must use Supabase Auth');
assert.match(authPage, /supabase\.auth\.signInWithPassword\(/, 'password login must use Supabase Auth');
assert.match(authPage, /requestedTemplate\(search\)/, 'auth must preserve the requested template');
assert.match(authPage, /selectedTemplate[\s\S]{0,100}template=/, 'template signup must retain its template-specific redirect');
assert.match(app, /import \{ AuthPage \} from ['"]\.\/components\/AuthPage['"]/, 'the owner app must render the shared AuthPage');
assert.match(app, /supabase\.auth\.signOut\(/, 'logout must use the shared Supabase Auth client');
assert.match(app, /if\(!account\|\|account\.user_id!==session\.user\.id\)/, 'workspace rendering must reject another user’s account data');
assert.match(routePolicy, /isAuthEntryPath\(location\.pathname\)/, 'auth aliases must reach the full application bundle');
assert.match(authRoutes, /AUTH_DOCUMENT_PATH = ['"]\/login['"]/, 'login must remain the canonical auth document');
assert.match(authRoutes, /['"]\/sign-in['"]:\s*'signin'/, 'sign-in must share the canonical auth document');
assert.match(authRoutes, /['"]\/sign-up['"]:\s*'signup'/, 'sign-up must share the canonical auth document');
for (const path of ['/login', '/sign-in', '/sign-up']) {
  assert.ok(
    vercel.rewrites.some((rewrite) => rewrite.source === path && rewrite.destination === '/login.html'),
    'Vercel must rewrite ' + path + ' to the shared login document',
  );
}

assert.equal((supabase.match(/\bcreateClient\s*\(/g) || []).length, 1, 'the root application must expose one shared Supabase client');
assert.match(supabase, /storage:\s*createPersistentAuthStorage\(/, 'the shared client must use durable Supabase Auth storage');
assert.match(supabase, /storageKey:\s*AUTH_STORAGE_KEY/, 'the application keeps its stable session key');
assert.match(supabase, /persistSession:\s*true/);
assert.match(supabase, /autoRefreshToken:\s*true/);
assert.match(supabase, /detectSessionInUrl:\s*true/);
assert.match(authStorage, /localStorage/, 'auth storage must persist beyond the current tab');
assert.match(authStorage, /sessionStorage/, 'the previous tab-scoped implementation remains migratable');
assert.match(authStorage, /removeLegacyAuthTokens/, 'legacy tab tokens are migrated only after a durable write');
assert.match(authStorage, /const fromPersistent = tryGet\(persistent, key\);\s*if \(fromPersistent !== null\) return fromPersistent;\s*const fromSession/, 'a newer durable token wins over stale tab data');
assert.match(authStorage, /removeItem\(key\)[\s\S]*?localStorage/, 'explicit logout purges durable token copies');
assert.match(supabase, /storage:\s*createPersistentAuthStorage\(/, 'the shared client must use durable Supabase session storage');
assert.match(supabase, /storageKey:\s*AUTH_STORAGE_KEY/, 'the shared client must keep a stable auth storage key across builds');
assert.match(supabase, /migrateSessionAuthTokens\(AUTH_STORAGE_KEY\)[\s\S]*?export const supabase = createClient/, 'legacy sessions and PKCE state must be migrated before client initialization');
assert.match(supabase, /persistSession:\s*true/);
assert.match(supabase, /autoRefreshToken:\s*true/);
assert.match(supabase, /detectSessionInUrl:\s*true/);
assert.match(authStorage, /localStorage/, 'refreshable Supabase sessions must persist across browser restarts');
assert.match(authStorage, /sessionStorage/, 'transient PKCE state and blocked-storage fallback must remain tab-scoped');
assert.match(authStorage, /migrateSessionAuthTokens/, 'legacy tab and default Supabase sessions must migrate safely');
assert.match(authStorage, /isOAuthVerifierKey[\s\S]*?currentVerifierKey/, 'legacy PKCE verifier values must be re-keyed for the current client without persisting them');
assert.match(authStorage, /removeItem\(key\)[\s\S]*?tryRemove\(webStorage\('localStorage'\), key\)[\s\S]*?tryRemove\(webStorage\('sessionStorage'\), key\)/, 'logout storage cleanup must clear both session stores');
assert.match(sessionHook, /onAuthStateChange/, 'the shared session hook must listen for auth transitions');
assert.match(sessionHook, /supabase\.auth\.getSession\(/, 'the shared session hook must rehydrate an existing session');

const emailHook = read('supabase/functions/studioflow-auth-email-hook/index.ts');
assert.match(emailHook, /new Webhook\(/, 'Supabase Auth email hook requests must be signature-verified');
assert.ok(emailHook.includes('https://api.resend.com/emails'), 'auth emails must be sent through Resend');
assert.match(emailHook, /RESEND_API_KEY/, 'Resend credentials must remain server-side');
assert.match(emailHook, /email_action_type/, 'the hook must route Supabase Auth email actions');

const customerHeader = read('src/components/CustomerWebsiteHeader.tsx');
const customerWebsite = read('src/components/CustomerSalonWebsite.tsx');
const previewProps = read('src/components/SalonWebsitePreview.tsx');
assert.match(customerHeader, /Customer Login/, 'shared customer headers must expose login before authentication');
assert.match(customerHeader, /Sign up/, 'shared customer headers must expose signup before authentication');
assert.match(customerHeader, /site-customer-logout/, 'shared customer headers must expose desktop logout');
assert.match(customerHeader, /site-customer-logout-mobile/, 'shared customer headers must expose mobile logout');
assert.match(customerWebsite, /<CustomerWebsiteHeader/, 'published templates must use the shared customer header');
assert.match(customerWebsite, /onSignOut=\{onCustomerSignOut\}/, 'published templates must pass the authenticated sign-out callback');
assert.match(previewProps, /onCustomerSignOut\?/, 'the preview contract must pass customer sign-out');
const ownerHeader = read('src/components/Header.tsx');
assert.match(ownerHeader, /id: 20, label: 'Bookings'/, 'owner header must expose direct bookings');
assert.match(ownerHeader, /id: 21, label: 'Payments'/, 'owner header must expose direct payments');
assert.match(ownerHeader, /id: 26, label: 'Customers'/, 'owner header must expose direct customers');
assert.match(ownerHeader, /id: 1, label: 'Profile'/, 'owner header must expose direct profile');
assert.match(ownerHeader, /<details ref=\{menu\} className="group"[\s\S]*?<summary[^>]*>Menu<\/summary>[\s\S]*?aria-label="Account settings"[\s\S]*?data-testid="header-logout"[\s\S]*?onLogout\(\)[\s\S]*?<\/details>/,
  'both desktop and mobile owners can sign out from the shared account menu');
assert.match(app, /onNavigateModule=\{navigateOwnerModule\}/, 'quick actions must route through owner navigation');
const keshHeader = read('src/components/keshkraft/KeshKraftWebsite.tsx');
const aureliaHeader = read('src/components/aurelia/AureliaBeautyWebsite.tsx');
assert.match(keshHeader, /site-customer-login/, 'KeshKraft must expose login');
assert.match(keshHeader, /site-customer-signup/, 'KeshKraft must expose signup');
assert.match(keshHeader, /site-customer-logout/, 'KeshKraft must expose logout');
assert.match(keshHeader, /setHistory\(true\)/, 'KeshKraft bookings must open its existing bookings dialog');
assert.match(aureliaHeader, /Customer Login/, 'Aurelia must expose login');
assert.match(aureliaHeader, /Sign up/, 'Aurelia must expose signup');
assert.match(aureliaHeader, /site-customer-logout/, 'Aurelia must expose desktop logout');
assert.match(aureliaHeader, /site-customer-logout-mobile/, 'Aurelia must expose mobile logout');
// The booking modal is intentionally lazy, but salon page templates remain
// synchronous so the server renderer can emit complete HTML for every tenant.
const lazyTemplateImport = /React\.lazy\(\s*\(\)\s*=>\s*import\(\s*['"][^'"]*(?:Website|Sections)['"]\s*\)/;
assert.doesNotMatch(
  customerWebsite,
  lazyTemplateImport,
  'published salon page templates must remain synchronously renderable for SSR and static verification',
);
assert.match(
  customerWebsite,
  /import\s*\{\s*LuxuryEditorialWebsite\s*\}\s*from\s*['"]\.\/LuxuryEditorialWebsite['"]/,
  'the published Ziya template remains a synchronous import for SSR',
);


const authIsolation = read('scripts/verify-auth-access-hardening.mjs');
const domainIsolation = read('scripts/verify-domain-rls.mjs');
assert.match(authIsolation, /secondOwner/, 'the existing auth hardening test must model a second tenant');
assert.match(authIsolation, /studioflow_accounts/, 'the existing test must cover owner account isolation');
assert.match(domainIsolation, /OTHER_OWNER/, 'the existing domain RLS test must model another owner');
assert.match(domainIsolation, /studioflow_bookings/, 'the existing domain RLS test must cover booking isolation');
assert.match(read('src/lib/accountBootstrap.ts'), /candidate\.user_id !== userId/, 'bootstrap must reject cross-user account data');

console.log('PASS: 16 template entries resolve through the shared Supabase Auth, OTP, Resend, session and tenant-security paths.');
console.log('NOTE: this is a repository regression check; it is not a live browser signup or OTP verification.');
