/**
 * Staff route constants.
 *
 * These live in their own module because the router needs them on every page —
 * including the public homepage — while `staffInvites.ts` pulls in the Supabase
 * client. Importing the constants from there dragged supabase-js into the
 * homepage entry chunk, so the paths now have exactly one home and both sides
 * import it.
 */
export const STAFF_ACCEPT_PATH = '/staff/accept';
export const STAFF_LOGIN_PATH = '/staff/login';
export const STAFF_WORKSPACE_PATH = '/staff';
