import React, { lazy, Suspense, useEffect, useState } from 'react';
import { PublicHomepage } from './components/PublicHomepage';
import { NexoraTawkWidget } from './components/NexoraTawkWidget';
import { NexoraPrivacyControls } from './components/NexoraPrivacyControls';
import { loadScreen } from './lib/loadScreen';
import { capturePublicReferral } from './lib/publicReferral';
import { inviteTokenFrom } from './lib/staffRoutes';
import { requiresFullApplication, shouldLoadAuthenticatedRootApplication } from './lib/publicRoutePolicy';
export { requiresFullApplication };
import { hasPersistedAuthSession } from './lib/authStorage';

// Marketing routes other than the homepage are split out of the entry chunk.
// They are prerendered documents, so the visitor never waits on their JavaScript
// to read the page — and keeping them out of `main` keeps supabase-js, the pricing
// tables and the ecosystem artwork off the homepage critical path.
const loadNexoraSalonLandingPage = () => loadScreen(() => import('./components/nexora-landing/NexoraSalonLandingPage'));
let ReadyNexoraSalonLandingPage: typeof import('./components/nexora-landing/NexoraSalonLandingPage').NexoraSalonLandingPage | undefined;
const LazyNexoraSalonLandingPage = lazy(() => loadNexoraSalonLandingPage().then((module) => ({ default: module.NexoraSalonLandingPage })));
const NexoraSalonLandingPage: typeof import('./components/nexora-landing/NexoraSalonLandingPage').NexoraSalonLandingPage = () => {
  const Component = ReadyNexoraSalonLandingPage;
  return Component ? <Component /> : withApplicationLoading(<LazyNexoraSalonLandingPage />);
};
const loadNexoraWhyPage = () => loadScreen(() => import('./components/nexora-landing/NexoraWhyPage'));
let ReadyNexoraWhyPage: typeof import('./components/nexora-landing/NexoraWhyPage').NexoraWhyPage | undefined;
const LazyNexoraWhyPage = lazy(() => loadNexoraWhyPage().then((module) => ({ default: module.NexoraWhyPage })));
const NexoraWhyPage: typeof import('./components/nexora-landing/NexoraWhyPage').NexoraWhyPage = () => {
  const Component = ReadyNexoraWhyPage;
  return Component ? <Component /> : withApplicationLoading(<LazyNexoraWhyPage />);
};
const loadNexoraPricingLandingPage = () => loadScreen(() => import('./components/nexora-landing/NexoraPricingLandingPage'));
let ReadyNexoraPricingLandingPage: typeof import('./components/nexora-landing/NexoraPricingLandingPage').NexoraPricingLandingPage | undefined;
const LazyNexoraPricingLandingPage = lazy(() => loadNexoraPricingLandingPage().then((module) => ({ default: module.NexoraPricingLandingPage })));
const NexoraPricingLandingPage: typeof import('./components/nexora-landing/NexoraPricingLandingPage').NexoraPricingLandingPage = () => {
  const Component = ReadyNexoraPricingLandingPage;
  return Component ? <Component /> : withApplicationLoading(<LazyNexoraPricingLandingPage />);
};
const loadNexoraPrivacyNoticePage = () => loadScreen(() => import('./components/nexora-landing/NexoraPrivacyNoticePage'));
const loadNexoraWebsiteFaqPage = () => loadScreen(() => import('./components/nexora-landing/NexoraWebsiteFaqPage'));
let ReadyNexoraWebsiteFaqPage: typeof import('./components/nexora-landing/NexoraWebsiteFaqPage').NexoraWebsiteFaqPage | undefined;
const LazyNexoraWebsiteFaqPage = lazy(() => loadNexoraWebsiteFaqPage().then((module) => ({ default: module.NexoraWebsiteFaqPage })));
const NexoraWebsiteFaqPage: typeof import('./components/nexora-landing/NexoraWebsiteFaqPage').NexoraWebsiteFaqPage = () => {
  const Component = ReadyNexoraWebsiteFaqPage;
  return Component ? <Component /> : withApplicationLoading(<LazyNexoraWebsiteFaqPage />);
};
let ReadyNexoraPrivacyNoticePage: typeof import('./components/nexora-landing/NexoraPrivacyNoticePage').NexoraPrivacyNoticePage | undefined;
const LazyNexoraPrivacyNoticePage = lazy(() => loadNexoraPrivacyNoticePage().then((module) => ({ default: module.NexoraPrivacyNoticePage })));
const NexoraPrivacyNoticePage: typeof import('./components/nexora-landing/NexoraPrivacyNoticePage').NexoraPrivacyNoticePage = () => {
  const Component = ReadyNexoraPrivacyNoticePage;
  return Component ? <Component /> : withApplicationLoading(<LazyNexoraPrivacyNoticePage />);
};
const loadNexoraEcosystemPage = () => loadScreen(() => import('./components/nexora-landing/NexoraEcosystemPage'));
let ReadyNexoraEcosystemPage: typeof import('./components/nexora-landing/NexoraEcosystemPage').NexoraEcosystemPage | undefined;
const LazyNexoraEcosystemPage = lazy(() => loadNexoraEcosystemPage().then((module) => ({ default: module.NexoraEcosystemPage })));
const NexoraEcosystemPage: typeof import('./components/nexora-landing/NexoraEcosystemPage').NexoraEcosystemPage = (props) => {
  const Component = ReadyNexoraEcosystemPage;
  return Component ? <Component {...props} /> : withApplicationLoading(<LazyNexoraEcosystemPage {...props} />);
};
const loadNexoraPartnerRewardsPage = () => loadScreen(() => import('./components/nexora-landing/NexoraPartnerRewardsPage'));
let ReadyNexoraPartnerRewardsPage: typeof import('./components/nexora-landing/NexoraPartnerRewardsPage').NexoraPartnerRewardsPage | undefined;
const LazyNexoraPartnerRewardsPage = lazy(() => loadNexoraPartnerRewardsPage().then((module) => ({ default: module.NexoraPartnerRewardsPage })));
const NexoraPartnerRewardsPage: typeof import('./components/nexora-landing/NexoraPartnerRewardsPage').NexoraPartnerRewardsPage = () => {
  const Component = ReadyNexoraPartnerRewardsPage;
  return Component ? <Component /> : withApplicationLoading(<LazyNexoraPartnerRewardsPage />);
};

// Resolve the route chunk before hydrating its already-rendered HTML.
export async function preparePublicRoute(pathname: string, prerenderedModule?: string): Promise<void> {
  const path = pathname.replace(/\/+$/, '');
  // Prerendered documents already include the exact route CSS from the Vite
  // manifest. Load the matching native ES module without Vite's dynamic CSS
  // preload barrier, which can leave hydration waiting on an existing link.
  const nativeModule = prerenderedModule && /^\/assets\/[a-zA-Z0-9_.-]+\.js$/.test(prerenderedModule)
    ? () => import(/* @vite-ignore */ prerenderedModule)
    : undefined;
  // Use Vite's statically analysed loader if the native chunk lacks the named export.
  const resolveRoute = async <T, K extends keyof T>(loader: () => Promise<T>, name: K): Promise<T[K]> => {
    if (nativeModule) {
      const module = await nativeModule();
      if (typeof module[String(name)] === 'function') return module[String(name)] as T[K];
    }
    return (await loader())[name];
  };
  switch (path) {
    case '/salon-os': ReadyNexoraSalonLandingPage = await resolveRoute(loadNexoraSalonLandingPage, 'NexoraSalonLandingPage'); break;
    case '/why-nexora': ReadyNexoraWhyPage = await resolveRoute(loadNexoraWhyPage, 'NexoraWhyPage'); break;
    case '/pricing': ReadyNexoraPricingLandingPage = await resolveRoute(loadNexoraPricingLandingPage, 'NexoraPricingLandingPage'); break;
    case '/privacy': ReadyNexoraPrivacyNoticePage = await resolveRoute(loadNexoraPrivacyNoticePage, 'NexoraPrivacyNoticePage'); break;
    case '/faq': ReadyNexoraWebsiteFaqPage = await resolveRoute(loadNexoraWebsiteFaqPage, 'NexoraWebsiteFaqPage'); break;
    case '/partner-rewards': ReadyNexoraPartnerRewardsPage = await resolveRoute(loadNexoraPartnerRewardsPage, 'NexoraPartnerRewardsPage'); break;
    case '/reviews': case '/about': case '/salon-onboarding': case '/salon-growth': case '/growth-partner-rewards': case '/b2b-beauty-marketplace': case '/salon-job-portal': case '/growth-partner-network':
      ReadyNexoraEcosystemPage = await resolveRoute(loadNexoraEcosystemPage, 'NexoraEcosystemPage'); break;
  }
}

const AccountSecurityPage = lazy(() => import('./components/AccountSecurityPage').then(module => ({ default: module.AccountSecurityPage })));

const NexoraDemoLeadsAdmin = lazy(() =>
  loadScreen(() => import('./components/nexora-landing/admin/NexoraDemoLeadsAdmin').then((module) => ({ default: module.NexoraDemoLeadsAdmin }))),
);
const StaffInviteAcceptPage = lazy(() =>
  loadScreen(() => import('./components/staff/StaffInviteAcceptPage').then((module) => ({ default: module.StaffInviteAcceptPage }))),
);
const StaffLoginPage = lazy(() =>
  loadScreen(() => import('./components/staff/StaffLoginPage').then((module) => ({ default: module.StaffLoginPage }))),
);
const StaffWorkspacePage = lazy(() =>
  loadScreen(() => import('./components/staff/StaffWorkspacePage').then((module) => ({ default: module.StaffWorkspacePage }))),
);
const StudioFlowSecurityCenterRoute = lazy(() =>
  loadScreen(() => import('./components/security/StudioFlowSecurityCenterRoute').then((module) => ({ default: module.StudioFlowSecurityCenterRoute }))),
);

const NexoraCustomerAppRoute = lazy(() =>
  loadScreen(() => import('./components/CustomerAppRoute').then((module) => ({ default: module.CustomerAppRoute }))),
);

const FullApplication = lazy(() =>
  loadScreen(() => import('./App').then((module) => ({ default: module.default }))),
);

// The shared Supabase Auth adapter keeps browser sessions across restarts.
// This synchronous read is a homepage UI hint, never an authorization check.
// Supabase sessions are durably stored across tabs and browser restarts.
// The helper first migrates a session from the previous tab-only storage.
function hasPersistedOwnerSession(): boolean {
  return hasPersistedAuthSession('studioflow_supabase_session');
}

/**
 * Public marketing routes share one NEXORA support disclosure. Its Live Chat
 * action lazy-loads Tawk only on request; the third-party launcher stays hidden.
 * Storefront, auth, invite, customer and owner routes remain unchanged.
 */
function withNexoraPublicSupport(content: React.ReactNode) {
  return (
    <>
      {content}
      <NexoraPrivacyControls />
      <NexoraTawkWidget />
    </>
  );
}

function withApplicationLoading(content: React.ReactNode) {
  return (
    <Suspense fallback={<main className="grid min-h-screen place-items-center bg-white px-6 text-center text-sm font-semibold text-slate-700" role="status">Loading NEXORA…</main>}>
      {content}
    </Suspense>
  );
}


export function AppRouter() {
  const [, setLocationTick] = useState(0);
  // Keep the first client render identical to the prerendered public homepage.
  // A stored owner session is reflected immediately after hydration, not during
  // hydrateRoot, so the owner-specific CTA cannot cause a server/client mismatch.
  const [authenticated, setAuthenticated] = useState(false);

  useEffect(() => {
    const refreshAuthentication = () => setAuthenticated(hasPersistedOwnerSession());
    const handlePopState = () => setLocationTick((tick) => tick + 1);
    refreshAuthentication();
    window.addEventListener('storage', refreshAuthentication);
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('storage', refreshAuthentication);
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const showApplication = typeof window !== 'undefined' && (
    requiresFullApplication(window.location)
    || shouldLoadAuthenticatedRootApplication(window.location, authenticated)
  );
  const publicPath = typeof window !== 'undefined' ? window.location.pathname.replace(/\/+$/, '') : '';

  if (publicPath === '/login' && new URLSearchParams(window.location.search).get('security') === '1') {
    return <Suspense fallback={<p role="status">Loading account security…</p>}><AccountSecurityPage /></Suspense>;
  }

  // Staff entry points are rendered here, read-only and independent from the
  // owner bootstrap: no account load, no workspace fetch, no draft save.
  if (publicPath === '/staff/accept') {
    return withApplicationLoading(<StaffInviteAcceptPage token={inviteTokenFrom(window.location.search)} />);
  }
  if (publicPath === '/staff/login') return withApplicationLoading(<StaffLoginPage />);
  if (publicPath === '/staff') return withApplicationLoading(<StaffWorkspacePage />);

  if (publicPath === '/salon-os') return withNexoraPublicSupport(<NexoraSalonLandingPage />);
  if (publicPath === '/why-nexora') return withNexoraPublicSupport(<NexoraWhyPage />);
  if (publicPath === '/pricing') return withNexoraPublicSupport(<NexoraPricingLandingPage />);
  if (publicPath === '/privacy') return withNexoraPublicSupport(<NexoraPrivacyNoticePage />);
  if (publicPath === '/faq') return withNexoraPublicSupport(<NexoraWebsiteFaqPage />);
  if (publicPath === '/partner-rewards') return withNexoraPublicSupport(<NexoraPartnerRewardsPage />);
  if (publicPath === '/reviews' || publicPath === '/about' || publicPath === '/salon-onboarding' || publicPath === '/salon-growth' || publicPath === '/growth-partner-rewards' || publicPath === '/b2b-beauty-marketplace' || publicPath === '/salon-job-portal' || publicPath === '/growth-partner-network') {
    return withNexoraPublicSupport(<NexoraEcosystemPage path={publicPath} />);
  }
  if (publicPath === '/owner/security-center') return withApplicationLoading(<StudioFlowSecurityCenterRoute mode="owner" />);
  if (publicPath === '/admin/security-center') return withApplicationLoading(<StudioFlowSecurityCenterRoute mode="admin" />);

  if (publicPath === '/admin/demo-leads') return withApplicationLoading(<NexoraDemoLeadsAdmin />);
  // /customer-app is a first-class customer surface. Do not boot the owner
  // workspace bundle just to select CustomerApp from its legacy query router.
  if (publicPath === '/customer-app') return withApplicationLoading(<NexoraCustomerAppRoute />);
  if (!showApplication) return withNexoraPublicSupport(<PublicHomepage authenticated={authenticated} />);

  return withApplicationLoading(<FullApplication />);
}

// Preserve business-referral signup behavior before a visitor follows a link to /login.
if (typeof window !== 'undefined') capturePublicReferral(window.location.search);
