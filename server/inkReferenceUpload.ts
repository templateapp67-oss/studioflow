import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { resolveServiceRoleConfiguration } from './distributedRateLimit.js';
import { safeOutboundFetch } from './httpValidation.js';
import { safeLogger } from './safeLogger.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/**
 * Issues a signed upload token for one guest reference photo. The object name is
 * chosen here; the bucket enforces size and MIME limits.
 */
export async function inkReferenceUploadHandler(req: Request, res: Response): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  const siteId = typeof req.body?.siteId === 'string' ? req.body.siteId : '';
  const mime = req.body?.contentType;
  const extension = typeof mime === 'string' && Object.hasOwn(EXTENSIONS, mime) ? EXTENSIONS[mime] : null;
  if (!UUID.test(siteId) || !extension) {
    res.status(400).json({ error: 'Request body failed validation.' });
    return;
  }
  const { url, serviceKey, configured } = resolveServiceRoleConfiguration();
  if (!configured) {
    res.status(503).json({ error: 'Uploads are temporarily unavailable.' });
    return;
  }
  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' };
  // Issue a guest token only for an existing, published tattoo studio.
  const lookup = new URL('/rest/v1/studioflow_websites', url);
  lookup.searchParams.set('select', 'owner_id');
  lookup.searchParams.set('owner_id', `eq.${siteId}`);
  lookup.searchParams.set('content->profile->>businessType', 'eq.tattoo_studio');
  lookup.searchParams.set('published_at', `lte.${new Date().toISOString()}`);
  lookup.searchParams.set('limit', '1');
  const site = await safeOutboundFetch(lookup, { headers, signal: AbortSignal.timeout(5_000) });
  if (!site.ok) {
    res.status(502).json({ error: 'Uploads are temporarily unavailable.' });
    return;
  }
  const rows = await site.json() as Array<{ owner_id?: string }>;
  if (!Array.isArray(rows) || rows[0]?.owner_id !== siteId) {
    res.status(404).json({ error: 'Request could not be completed.' });
    return;
  }
  const path = `${siteId}/${randomUUID()}.${extension}`;
  const signed = rows.length
    ? await safeOutboundFetch(`${url}/storage/v1/object/upload/sign/ink-references/${path}`, {
      method: 'POST', headers, body: '{}', signal: AbortSignal.timeout(5_000),
    })
    : null;
  const data = signed?.ok ? await signed.json() as { url?: string } : null;
  const token = data?.url ? new URL(data.url, url).searchParams.get('token') : null;
  if (!token) {
    safeLogger.warn('[ink-reference-upload] could not issue an upload token');
    res.status(rows.length ? 502 : 404).json({ error: 'Request could not be completed.' });
    return;
  }
  res.status(200).json({ path, token });
}
