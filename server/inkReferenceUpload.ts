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
  const extension = EXTENSIONS[String(req.body?.contentType)];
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
  const site = await safeOutboundFetch(`${url}/rest/v1/studioflow_accounts?select=user_id&user_id=eq.${siteId}`, {
    headers, signal: AbortSignal.timeout(5_000),
  });
  const rows = site.ok ? await site.json() as unknown[] : [];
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
