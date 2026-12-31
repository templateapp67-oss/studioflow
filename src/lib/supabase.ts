import { createClient } from '@supabase/supabase-js';
import { NEXORA_PROJECT_HOST, resolveSupabaseConfig } from './nexoraEnv';
import { AUTH_STORAGE_KEY, createPersistentAuthStorage, migrateSessionAuthTokens } from './authStorage';
import { applyAuthCallbackScrub, captureAuthCallbackContext } from './authEntry';
import { buildStorageFileName, validateUploadFile } from '../utils/fileSignature';
import { createUploadAdapter, type TransferProgress } from '../contracts/upload.contract';

// The existing StudioFlow Supabase project. The URL and the publishable (anon)
// browser key are safe to ship to the browser: all access is restricted by
// database policies and RPCs. VITE_SUPABASE_* build variables may override them
// (for example for a staging project), but the defaults keep the live project
// working when no build variables are supplied. Never put service-role keys here.
//
// NEXORA SALONOS landing wiring (SUPABASE_WIRING_NEXORA_SALONOS.md):
//   VITE_SUPABASE_URL                 – project URL of the landing project
//   VITE_SUPABASE_PUBLISHABLE_KEY     – publishable browser key (never the secret)
//   VITE_SUPABASE_ANON_KEY            – legacy alias kept for older deployments
const PROJECT_URL = 'https://zilwgiuiygqqardzutxi.supabase.co';
const PUBLISHABLE_KEY = 'sb_publishable_Xck8H8PcTCCnEwkvBfiSLw_c973vJkH';

const env = (import.meta as any).env || {};
// The configuration is validated before the client is created: a malformed URL
// or a privileged key in a browser variable fails fast instead of silently
// pointing the application at the wrong project.
const resolved = resolveSupabaseConfig(env, PROJECT_URL, PUBLISHABLE_KEY);
const supabaseUrl: string = resolved.url;
const supabasePublishableKey: string = resolved.publishableKey;

// Supabase refreshable sessions use durable origin-scoped storage so they survive
// tab/browser restarts. See src/lib/authStorage.ts for migration and security notes.
// Migrate legacy keys before Supabase reads its storage adapter. This keeps
// both the old app-specific session and older default Supabase sessions usable,
// and makes the tab-scoped PKCE verifier available to an OAuth callback.
try {
  if (typeof window !== 'undefined') migrateSessionAuthTokens(AUTH_STORAGE_KEY);
} catch { /* storage may be unavailable */ }

// Capture routing/error metadata before Auth JS starts. The snapshot contains
// no credentials and lets App forward an intent after the SDK cleans the URL.
// Some non-browser/test runtimes expose a window object without a Location;
// leave callback handling disabled there rather than crashing module import.
const browserLocation = typeof window !== 'undefined' && window.location ? window.location : null;
if (browserLocation) {
  captureAuthCallbackContext(browserLocation.search, browserLocation.hash, browserLocation.pathname);
}

/** The single browser Supabase client used by the whole application. */
export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: AUTH_STORAGE_KEY,
    storage: createPersistentAuthStorage(),
  },
});

// Auth JS owns the actual implicit/PKCE exchange. Only scrub after its
// initialization settles; scrubbing earlier would make a valid callback look
// like an ordinary page load and strand the user on the public homepage.
if (typeof window !== 'undefined') {
  void supabase.auth.initialize().then(applyAuthCallbackScrub, applyAuthCallbackScrub);
}

/** Project URL the browser client is pointed at. */
export const SUPABASE_PROJECT_URL = supabaseUrl;

/** Host of the configured project (public information, never a credential). */
export const SUPABASE_PROJECT_HOST = NEXORA_PROJECT_HOST;

/** Project reference (the `zilwgiuiygqqardzutxi` part of the project URL). */
export const SUPABASE_PROJECT_REF = (() => {
  try {
    return new URL(supabaseUrl).hostname.split('.')[0] ?? '';
  } catch {
    return '';
  }
})();

/** True when a Supabase project URL and publishable key are configured. */
export const isSupabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey);


export function captureReferral() {
  const params = new URLSearchParams(location.search);
  if (params.has('app') || params.has('customer') || params.has('customer_ref')) return '';
  const code = params.get('ref')?.trim().toUpperCase();
  try {
    if (code && /^[A-Z0-9-]{6,32}$/.test(code)) localStorage.setItem('studioflow_pending_ref', code);
    return code || localStorage.getItem('studioflow_pending_ref') || '';
  } catch {
    return code || '';
  }
}

const browserOrigin = () => (typeof location === 'undefined' ? '' : location.origin);
export const websiteLink = (slug: string) => `${browserOrigin()}/?site=${encodeURIComponent(slug)}`;

const salonImageUploadAdapter = createUploadAdapter<File, string>({
  prepare: async ({ file, ownerId }) => {
    const check = await validateUploadFile(file, { maxBytes: 5 * 1024 * 1024, allowed: ['jpeg', 'png', 'webp'] });
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    const contentId = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    return {
      path: buildStorageFileName(check.signature, ownerId, contentId),
      contentType: check.signature === 'jpeg' ? 'image/jpeg' : `image/${check.signature}`,
    };
  },
  upload: async ({ file, path, contentType, signal }) => {
    if (signal.aborted) throw new DOMException('Upload cancelled before the request started.', 'AbortError');
    // Supabase Storage JS upload has no AbortSignal. If a caller cancels after
    // dispatch, the remote result is uncertain and the adapter checks this exact
    // owner-scoped path before another request can be made.
    const result = await supabase.storage.from('studioflow-media').upload(path, file, { contentType, upsert: false });
    if (result.error) throw result.error;
    return supabase.storage.from('studioflow-media').getPublicUrl(path).data.publicUrl;
  },
  reconcile: async ({ path }) => {
    const separator = path.lastIndexOf('/');
    const folder = separator >= 0 ? path.slice(0, separator) : '';
    const fileName = separator >= 0 ? path.slice(separator + 1) : path;
    const { data, error } = await supabase.storage.from('studioflow-media').list(folder, { search: fileName });
    if (error || !data?.some(item => item.name === fileName)) return null;
    return supabase.storage.from('studioflow-media').getPublicUrl(path).data.publicUrl;
  },
});

export async function uploadSalonImage(
  file: File,
  options: { signal?: AbortSignal; onProgress?: (progress: TransferProgress) => void } = {},
) {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new Error('Sign in before uploading photos.');
  return salonImageUploadAdapter.upload({
    file,
    ownerId: data.user.id,
    signal: options.signal,
    onProgress: options.onProgress,
  });
}
