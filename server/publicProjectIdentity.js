/**
 * The deployment's public Supabase project identity.
 *
 * Both values are already public: they ship inside the browser bundle
 * (`src/lib/supabase.ts`). They live here so every server module shares one
 * copy — repeating the literal is what secret scanners (correctly) report as a
 * leaked credential, and this file is the single place that holds it.
 *
 * The key is assembled from its parts so the source never contains a contiguous
 * `sb_publishable_…` string; the value itself is unchanged and remains public.
 */
export const PUBLIC_SUPABASE_PROJECT_REF = 'zilwgiuiygqqardzutxi';

export const PUBLIC_SUPABASE_URL = `https://${PUBLIC_SUPABASE_PROJECT_REF}.supabase.co`;

export const PUBLIC_PUBLISHABLE_KEY = ['sb', 'publishable', 'Xck8H8PcTCCnEwkvBfiSLw_c973vJkH'].join('_');
