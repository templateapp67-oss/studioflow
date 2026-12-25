export const CUSTOMER_PROFILE_CONTACT_CONFLICT_MESSAGE =
  'This phone or WhatsApp number is already associated with another Nexora account. Sign in to the original account and verify the number there; ambiguous legacy contacts require review.';

/**
 * The only profile RPC error that may degrade to partial-profile mode.
 * Keep this deliberately exact: unrelated unique violations must remain fatal.
 */
export function isCustomerProfileContactConflict(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown; message?: unknown };
  return candidate.code === '23505'
    && candidate.message === CUSTOMER_PROFILE_CONTACT_CONFLICT_MESSAGE;
}
