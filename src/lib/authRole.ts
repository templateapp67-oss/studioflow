/**
 * Role selection on the shared authentication page.
 *
 * `/login` serves one document for two audiences: salon owners who manage a
 * business on NEXORA and customers who only want to book an appointment. The
 * role is a UI and routing concern — it is not an authorisation boundary. Every
 * privileged action still runs through Supabase RLS and the owner/staff APIs,
 * so a customer who picks the owner card can never read another salon's data.
 *
 * The selected role is written to `auth.users.raw_user_meta_data.role` at
 * sign-up (and backfilled at sign-in when the account has none) so the choice
 * survives across devices, while the redirect decision uses the role the
 * visitor picked in this session.
 */
import { supabase } from './supabase';
import { withTimeout } from './asyncDeadline';

export type AuthRole = 'customer' | 'owner';

export type AuthRoleOption = {
  role: AuthRole;
  title: string;
  subtitle: string;
};

/** Cards rendered above the sign-in/sign-up toggle. */
export const AUTH_ROLE_OPTIONS: readonly AuthRoleOption[] = [
  { role: 'customer', title: 'Customer', subtitle: 'Book salon appointments' },
  { role: 'owner', title: 'Salon / Shop Owner', subtitle: 'Manage salon & create website' },
];

/** The role pre-selected when nothing in the URL asks for another one. */
export const DEFAULT_AUTH_ROLE: AuthRole = 'owner';

const ROLE_QUERY_KEY = 'role';

/** The Nexora Customer App on this origin (session-preserving route). */
export const CUSTOMER_APP_PATH = '/customer-app';
/** Website-creation entry: opens the onboarding wizard. */
export const OWNER_ONBOARDING_PATH = '/?create=1';
/** Owner CRM/workspace route. Existing website owners enter the authenticated workspace directly. */
export const OWNER_DASHBOARD_PATH = '/login';

function isAuthRole(value: unknown): value is AuthRole {
  return value === 'customer' || value === 'owner';
}

/**
 * Role carried by the URL (`?role=`), the `customerMode` prop, or the legacy
 * `?customer` / `?app` entry points, in that order of precedence.
 */
export function resolveSelectedRole(options: { search?: string; customerMode?: boolean } = {}): AuthRole {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(options.search || '');
  } catch {
    params = new URLSearchParams('');
  }
  const explicit = params.get(ROLE_QUERY_KEY);
  if (isAuthRole(explicit)) return explicit;
  if (options.customerMode || params.has('customer') || params.has('app')) return 'customer';
  return DEFAULT_AUTH_ROLE;
}

/**
 * Address-bar state for a role change, applied with `history.replaceState` so
 * the selector never reloads the page or adds a history entry.
 */
export function roleEntrySearch(search: string, role: AuthRole): string {
  const params = new URLSearchParams(search || '');
  params.set(ROLE_QUERY_KEY, role);
  // Switching back to the owner card must not leave the legacy ?customer flag
  // behind, otherwise an owner link would keep opening the customer view.
  if (role === 'owner') params.delete('customer');
  const next = params.toString();
  return next ? `?${next}` : '';
}

/** True when the URL pins a role, so the selector must not be re-derived later. */
export function hasExplicitRole(search: string): boolean {
  try {
    return isAuthRole(new URLSearchParams(search || '').get(ROLE_QUERY_KEY));
  } catch {
    return false;
  }
}

/** Role recorded on the account, if the account has one. */
export function metadataRole(userMetadata: unknown): AuthRole | null {
  if (!userMetadata || typeof userMetadata !== 'object') return null;
  const value = (userMetadata as Record<string, unknown>).role;
  return isAuthRole(value) ? value : null;
}

/** Metadata patch applied on sign-up and backfilled on sign-in. */
export function roleMetadata(role: AuthRole): { role: AuthRole } {
  return { role };
}

/**
 * What the owner already has: a finished onboarding wizard and, separately, a
 * salon website row. The two are not the same thing — an owner can finish the
 * wizard, or an older account can be marked complete, without ever publishing a
 * site — so the redirect checks both.
 */
export type OwnerSiteState = {
  /** `profiles.onboarding_completed`; null when it could not be read. */
  onboardingCompleted: boolean | null;
  /** True only when a `studioflow_websites` row exists for this owner. */
  hasWebsite: boolean | null;
};

/**
 * Where an owner goes after authentication.
 *
 * A missing website row can start onboarding. An existing row takes
 * precedence over the profile flag, including on older accounts.
 */
export function ownerDestination(state: OwnerSiteState | null | undefined): string {
  return state?.hasWebsite === false ? OWNER_ONBOARDING_PATH : OWNER_DASHBOARD_PATH;
}

/**
 * The owner view `/` opens with.
 *
 * `?create=1` is the documented "create my website" entry, and it has to open
 * the wizard on its own: the post-sign-in redirect for an owner without a salon
 * website sends exactly `/?create=1` with no template (the template is only
 * present when a visitor came from a template landing page). `?panel=demo` is
 * the only other entry that changes the starting view.
 */
export function ownerEntryView(search: string, hasTemplateEntry: boolean, canCreateWebsite = true): 'wizard' | 'dashboard' | 'owner' {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search || '');
  } catch {
    params = new URLSearchParams('');
  }
  // Explicit operational destinations take precedence over stale onboarding URLs.
  if (['20', '38', '39'].includes(params.get('module') || '')) return 'owner';
  if (canCreateWebsite && (hasTemplateEntry || params.get('create') === '1')) return 'wizard';
  return params.get('panel') === 'demo' ? 'dashboard' : 'owner';
}

/** Null means no website was found. Undefined means the lookup failed. */
export async function readOwnerWebsite(userId: string) {
  try {
    const { data, error } = await withTimeout(
      supabase.from('studioflow_websites').select('slug,published_at').eq('owner_id', userId).maybeSingle(),
      12000,
      'Loading your website',
    );
    if (error) return undefined;
    if (!data) return null;
    const slug = typeof data.slug === 'string' ? data.slug.trim() : '';
    const publishedAt = typeof data.published_at === 'string' ? data.published_at : '';
    return slug && publishedAt ? { slug, published_at: publishedAt } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reads the website slug owned by this account, whether or not the storefront
 * is currently published. Ownership checks must not depend on published_at:
 * an existing owner's CRM remains accessible while a site is unpublished.
 *
 * null means no website row exists; undefined means the lookup failed.
 */
export async function readOwnerWebsiteSlug(userId: string): Promise<string | null | undefined> {
  try {
    const { data, error } = await withTimeout(
      supabase.from('studioflow_websites').select('slug').eq('owner_id', userId).maybeSingle(),
      12000,
      'Checking your website ownership',
    );
    if (error) return undefined;
    if (!data) return null;
    const slug = typeof data.slug === 'string' ? data.slug.trim().toLowerCase() : '';
    return slug || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reads the signed-in owner's profile flag and website row.
 *
 * Both selects are covered by existing RLS (`profiles_select_owner` and
 * `studioflow_websites_read`), so nothing beyond the caller's own row can be
 * returned. Errors resolve to `null` per field rather than throwing: routing
 * must never trap a freshly authenticated user on the login page.
 */
export async function readOwnerSiteState(userId: string | undefined): Promise<OwnerSiteState> {
  const unknown: OwnerSiteState = { onboardingCompleted: null, hasWebsite: null };
  if (!userId) return unknown;
  const [profile, website] = await Promise.all([
    (async () => {
      try {
        const { data, error } = await withTimeout(
          supabase.from('profiles').select('onboarding_completed').eq('id', userId).maybeSingle(),
          12000,
          'Loading your profile',
        );
        if (error || !data) return null;
        const value = (data as { onboarding_completed?: unknown }).onboarding_completed;
        return value === true || value === false ? value : null;
      } catch {
        return null;
      }
    })(),
    (async () => {
      try {
        const { data, error } = await withTimeout(
          supabase.from('studioflow_websites').select('slug').eq('owner_id', userId).maybeSingle(),
          12000,
          'Loading your website',
        );
        if (error) return null;
        return Boolean(data);
      } catch {
        return null;
      }
    })(),
  ]);
  return { onboardingCompleted: profile, hasWebsite: website };
}
