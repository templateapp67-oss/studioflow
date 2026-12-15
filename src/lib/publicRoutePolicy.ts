import { AUTH_CALLBACK_QUERY_KEYS, hasAuthCallbackFragment } from './authEntry';
import { isAuthEntryPath } from './authRoutes';
import { isStaffRoute } from './staffRoutes';
import { isPlatformRootHost, resolveSiteSlug } from './resolveSite';
import { PUBLIC_HOME_QUERY } from './publicHomeLink';

export { PUBLIC_HOME_QUERY, PUBLIC_HOME_HREF, publicHomeHref } from './publicHomeLink';

const APP_QUERY_KEYS = [
  'site', 's', 'subdomain', 'app', 'customer', 'customer_ref', 'create',
  'owner', 'panel', 'template', 'category', 'module',
  ...AUTH_CALLBACK_QUERY_KEYS,
] as const;

/**
 * Public marketing routes are prerendered and must hydrate their document
 * rather than fall through to the full owner application. Their path names can
 * also be valid salon slugs, so only reserve them on known platform hosts.
 */
const PUBLIC_MARKETING_ROUTES = new Set([
  '/about',
  '/why-nexora',
  '/salon-os',
  '/pricing',
  '/privacy',
  '/salon-onboarding',
  '/salon-growth',
  '/growth-partner-rewards',
  '/partner-rewards',
]);

export function requiresFullApplication(
  location: Pick<Location, 'pathname' | 'search' | 'hash' | 'hostname'>,
): boolean {
  // Staff routes own their screens, including signed-out invite validation.
  if (isStaffRoute(location.pathname)) return true;

  // Explicit site/app/auth query flags always retain the application/storefront
  // bootstrap, even when the pathname itself is a marketing route.
  const query = new URLSearchParams(location.search);
  if (APP_QUERY_KEYS.some((key) => query.has(key))) return true;
  if (hasAuthCallbackFragment(location.hash)) return true;

  const normalisedPath = location.pathname.replace(/\/+$/, '') || '/';

  // A reserved marketing path on a known platform host is not a salon slug.
  // Check this before resolveSiteSlug's generic path fallback; otherwise paths
  // such as /salon-os and /pricing are misclassified as vanity storefronts on
  // loopback/Vercel preview hosts and the prerendered route never hydrates.
  if (isPlatformRootHost(location) && PUBLIC_MARKETING_ROUTES.has(normalisedPath)) {
    return false;
  }

  // Custom domains/subdomains still resolve as storefronts, including a salon
  // whose chosen slug happens to match a marketing route.
  if (resolveSiteSlug(location)) return true;

  // Auth pages still require the application bundle when no salon domain won.
  if (isAuthEntryPath(location.pathname)) return true;

  if (PUBLIC_MARKETING_ROUTES.has(normalisedPath)) return false;
  if (location.pathname !== '/' && location.pathname !== '/index.html') return true;

  return false;
}

/**
 * A signed-in owner who opens the platform root should return to the owner
 * workspace instead of seeing the public marketing homepage again. The
 * browser router calls this only after hydration, preserving the prerendered
 * homepage on the first client render. Storefront subdomains are excluded.
 * Home links opt out of the restoration with `?public=1` (see PUBLIC_HOME_QUERY).
 */
export function shouldLoadAuthenticatedRootApplication(
  location: Pick<Location, 'pathname' | 'hostname'> & { search?: string },
  authenticated: boolean,
): boolean {
  if (!authenticated || !isPlatformRootHost(location)) return false;
  if (new URLSearchParams(location.search ?? '').has(PUBLIC_HOME_QUERY)) return false;
  const path = location.pathname.replace(/\/+$/, '') || '/';
  return path === '/' || path === '/index.html';
}
