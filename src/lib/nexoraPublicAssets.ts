import { NEXORA_PROJECT_HOST } from './nexoraEnv';

/**
 * Public storage helpers for marketing assets.
 *
 * These live outside `nexoraLandingData` because building a public URL needs no
 * database client. `nexoraLandingModel` only ever calls `publicAssetUrl`, and
 * importing that helper from the data module used to pull supabase-js into the
 * homepage entry chunk.
 */
export const NEXORA_PUBLIC_ASSET_BUCKET = 'nexora-public-assets';

/** Absolute URL for a file in the public marketing asset bucket. */
export function publicAssetUrl(path: string | null | undefined): string {
  if (!path) return '';
  if (path.startsWith('/') || /^https?:\/\//i.test(path)) return path;
  const env = (import.meta as any).env || {};
  const configured = typeof env.VITE_SUPABASE_URL === 'string' ? env.VITE_SUPABASE_URL.trim() : '';
  const origin = configured && /^https:\/\/[a-z0-9.-]+$/i.test(configured) && !configured.includes('[SENSITIVE]')
    ? configured.replace(/\/+$/, '')
    : `https://${NEXORA_PROJECT_HOST}`;
  return `${origin}/storage/v1/object/public/${NEXORA_PUBLIC_ASSET_BUCKET}/${path.replace(/^\/+/, '')}`;
}
