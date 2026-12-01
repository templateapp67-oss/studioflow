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
export const CUSTOMER_APP_PATH = '/?app=1';
/** Website-creation entry: opens the onboarding wizard. */
export const OWNER_ONBOARDING_PATH = '/?create=1';
/** Owner workspace/dashboard. */
export const OWNER_DASHBOARD_PATH = '/';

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
 * Where an owner goes after authentication: the website-creation wizard until
 * onboarding is finished, then the workspace. `null` means the state could not
 * be read (older profile, offline preview), and the workspace decides itself.
 */
export function ownerDestination(onboardingCompleted: boolean | null | undefined): string {
  return onboardingCompleted === false ? OWNER_ONBOARDING_PATH : OWNER_DASHBOARD_PATH;
}

/**
 * Reads `profiles.onboarding_completed` for the signed-in owner. The select is
 * covered by the `profiles_select_owner` RLS policy, so it can only ever return
 * the caller's own row. Errors resolve to `null` rather than throwing: routing
 * must never trap a freshly authenticated user on the login page.
 */
export async function readOwnerOnboardingCompleted(userId: string | undefined): Promise<boolean | null> {
  if (!userId) return null;
  try {
    const { data, error } = await supabase.from('profiles').select('onboarding_completed').eq('id', userId).maybeSingle();
    if (error || !data) return null;
    const value = (data as { onboarding_completed?: unknown }).onboarding_completed;
    if (value === true) return true;
    if (value === false) return false;
    return null;
  } catch {
    return null;
  }
}
