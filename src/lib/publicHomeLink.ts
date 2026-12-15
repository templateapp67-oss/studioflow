/**
 * Public-home link helpers.
 *
 * Every "Home" / "Back to Home" / brand link that targets the platform root
 * renders as `/?public=1`. The flag is read by `shouldLoadAuthenticatedRootApplication`
 * (src/lib/publicRoutePolicy.ts): with it, a signed-in owner who clicks Home
 * stays on the public marketing landing page instead of being restored into
 * the owner workspace after hydration — and their Supabase session is never
 * touched. Signed-out visitors see no difference.
 *
 * This module is deliberately dependency-free so marketing pages can import
 * it without pulling the full route policy into their bundle.
 */

/** Query parameter name carrying the public-home flag. */
export const PUBLIC_HOME_QUERY = 'public';

/** The canonical platform-root href used by Home return links. */
export const PUBLIC_HOME_HREF = `/?${PUBLIC_HOME_QUERY}=1`;

/**
 * Rewrite a platform-root target so it keeps the public-home flag; every
 * other destination (section anchors, cross-route links) passes through
 * unchanged.
 */
export function publicHomeHref(href: string): string {
  return href === '/' ? PUBLIC_HOME_HREF : href;
}
