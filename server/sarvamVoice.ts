import { timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { rateLimit } from './rateLimit.js';
import { safeLogger } from './safeLogger.js';
import { safeOutboundFetch } from './httpValidation.js';
import { isSarvamBrowserSdkReady, isVoiceProviderEnabled, isVoiceSalonAllowed, isVoiceSurfaceEnabled } from './voiceSessionGuard.js';
import { issueVoiceScopeToken } from './voiceScope.js';
import { applyVoiceToolLimit, executeSarvamVoiceTool } from './voiceToolGateway.js';

type JsonObject = Record<string, unknown>;
type RequestLike = Pick<Request, 'method' | 'url' | 'originalUrl' | 'headers' | 'body' | 'ip' | 'socket'>;
type ResponseLike = Pick<Response, 'status' | 'json' | 'send' | 'setHeader'>;

const APP_RUNTIME_BASE = 'https://apps.sarvam.ai/api/app-runtime/';
const SARVAM_CONFIG_LIMIT = rateLimit({ name: 'sarvam-config', windowMs: 60_000, max: 60 });
const SARVAM_RUNTIME_LIMIT = rateLimit({ name: 'sarvam-runtime', windowMs: 10 * 60_000, max: 12 });
const SAFE_SLUG = /^[a-z0-9][a-z0-9-]{1,79}$/;
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

function env(name: string): string {
  return (process.env[name] || '').trim().replace(/^['"]|['"]$/g, '');
}

function jsonBody(value: unknown): JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonObject
    : null;
}

function constantTimeEqual(expected: string, supplied: string): boolean {
  const left = Buffer.from(expected, 'utf8');
  const right = Buffer.from(supplied, 'utf8');
  return left.length === right.length && left.length > 0 && timingSafeEqual(left, right);
}

function readBearer(headers: RequestLike['headers']): string {
  const raw = headers.authorization;
  const value = Array.isArray(raw) ? raw[0] : raw;
  const match = typeof value === 'string' ? value.match(/^Bearer\s+([^\s]+)$/i) : null;
  return match?.[1] || '';
}

function getSarvamConfig() {
  const apiKey = env('SARVAM_API_KEY');
  const orgId = env('SARVAM_ORG_ID');
  const workspaceId = env('SARVAM_WORKSPACE_ID');
  const appId = env('SARVAM_APP_ID');
  const versionText = env('SARVAM_APP_VERSION');
  const version = versionText ? Number(versionText) : undefined;
  const identifiersValid = [orgId, workspaceId, appId].every((value) => SAFE_ID.test(value));
  const versionValid = version === undefined || (Number.isSafeInteger(version) && version > 0);
  const toolingConfigured = env('SARVAM_TOOL_API_KEY').length >= 32
    && env('NEXORA_TAWK_BOOKING_API_KEY').length >= 32;
  const enabled = isSarvamBrowserSdkReady() && isVoiceSurfaceEnabled('website') && isVoiceProviderEnabled('sarvam')
    && apiKey.length >= 24 && identifiersValid && versionValid && toolingConfigured;

  return {
    enabled,
    mode: 'test_only' as const,
    orgId,
    workspaceId,
    appId,
    version,
    toolingConfigured,
    apiKey,
  };
}

function requestPath(req: RequestLike): { pathname: string; search: string } {
  const value = req.originalUrl || req.url || '/';
  const url = new URL(value, 'http://studioflow.local');
  const marker = '/api/sarvam';
  const index = url.pathname.indexOf(marker);
  const pathname = index >= 0 ? url.pathname.slice(index + marker.length) : url.pathname;
  return { pathname: pathname || '/', search: url.search };
}

function cleanRuntimePath(pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const segments = decoded.split('/').filter(Boolean);
  if (!segments.length || segments.some((part) =>
    part === '.' || part === '..' || !/^[A-Za-z0-9._~-]+$/.test(part)
  )) return null;
  return segments.map(encodeURIComponent).join('/');
}

async function applyLimit(
  limiter: ReturnType<typeof rateLimit>,
  req: RequestLike,
  res: ResponseLike,
): Promise<boolean> {
  let allowed = false;
  await limiter(req as Request, res as Response, () => { allowed = true; });
  return allowed;
}

function sendNotConfigured(res: ResponseLike) {
  return res.status(503).json({
    ok: false,
    error: 'Sarvam voice assistant is not configured on this deployment.',
    code: 'sarvam_not_configured',
    mode: 'test_only',
  });
}

async function proxySarvamRuntime(
  req: RequestLike,
  res: ResponseLike,
  path: string,
  search: string,
) {
  const config = getSarvamConfig();
  if (!config.enabled) return sendNotConfigured(res);

  const relativePath = cleanRuntimePath(path);
  if (!relativePath) return res.status(404).json({ error: 'Unknown Sarvam runtime route.' });

  const method = String(req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Unsupported Sarvam runtime method.' });
  }

  const upstreamUrl = new URL(relativePath + search, APP_RUNTIME_BASE);
  const headers: Record<string, string> = {
    'X-API-Key': config.apiKey,
    Accept: 'application/json',
  };
  const init: RequestInit = {
    method,
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(20_000),
  };

  if (method === 'POST') {
    const body = jsonBody(req.body);
    if (!body) return res.status(400).json({ error: 'Sarvam runtime expects a JSON object.' });
    const serialized = JSON.stringify(body);
    if (Buffer.byteLength(serialized, 'utf8') > 64 * 1024) {
      return res.status(413).json({ error: 'Sarvam runtime request is too large.' });
    }
    headers['Content-Type'] = 'application/json';
    init.body = serialized;
  }

  try {
    const upstream = await safeOutboundFetch(upstreamUrl, init);
    const text = await upstream.text();
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
    if (upstream.status >= 300 && upstream.status < 400) {
      safeLogger.warn('[sarvam] runtime returned a redirect; response was not followed');
      return res.status(502).json({ error: 'Sarvam runtime returned an unexpected redirect.' });
    }
    return res.status(upstream.status).send(text);
  } catch (error) {
    safeLogger.warn('[sarvam] runtime request failed', error instanceof Error ? error.name : 'unknown');
    return res.status(502).json({
      error: 'Sarvam voice service is temporarily unavailable. Please try again.',
      code: 'sarvam_upstream_unavailable',
    });
  }
}

function authenticateToolRequest(req: RequestLike, res: ResponseLike): boolean {
  const expected = env('SARVAM_TOOL_API_KEY');
  if (expected.length < 32) {
    res.status(503).json({
      ok: false,
      error: 'Sarvam tools are not configured on this deployment.',
      code: 'sarvam_tools_not_configured',
    });
    return false;
  }
  if (!constantTimeEqual(expected, readBearer(req.headers))) {
    res.status(401).json({ ok: false, error: 'Unauthorized Sarvam tool request.' });
    return false;
  }
  return true;
}

async function handleSarvamTool(req: RequestLike, res: ResponseLike, path: string) {
  if (String(req.method || '').toUpperCase() !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, mode: 'test_only', error: 'POST required.' });
  }
  if (!authenticateToolRequest(req, res)) return;

  const body = jsonBody(req.body);
  if (!body || Buffer.byteLength(JSON.stringify(body), 'utf8') > 24 * 1024) {
    return res.status(400).json({ ok: false, mode: 'test_only', error: 'A small JSON object is required.' });
  }

  const scopeToken = typeof body.voice_scope_token === 'string'
    ? body.voice_scope_token
    : typeof body.scopeToken === 'string' ? body.scopeToken : '';
  if (!scopeToken) {
    return res.status(401).json({
      ok: false,
      mode: 'test_only',
      code: 'invalid_voice_scope',
      error: 'The signed salon TEST session scope is required.',
    });
  }

  if (path === '/tools/reschedule-appointment'
    || path === '/tools/cancel-appointment'
    || path === '/tools/send-reminder') {
    return res.status(409).json({
      ok: false,
      mode: 'test_only',
      code: 'live_action_disabled',
      error: 'This action is disabled in TEST mode.',
    });
  }

  const name = path === '/tools/catalogue'
    ? 'get_salon_catalogue'
    : path === '/tools/availability'
      ? 'check_availability'
      : path === '/tools/book-appointment' || path === '/tools/test-booking'
        ? 'create_test_booking'
        : null;
  if (!name) return res.status(404).json({ ok: false, mode: 'test_only', error: 'Unknown Sarvam tool.' });

  // The provider may not select or override its tenant. Tenant scope comes
  // only from the HMAC-signed per-session capability injected by Sarvam.
  if (Object.prototype.hasOwnProperty.call(body, 'slug')
    || Object.prototype.hasOwnProperty.call(body, 'salonSlug')
    || Object.prototype.hasOwnProperty.call(body, 'ownerId')
    || Object.prototype.hasOwnProperty.call(body, 'owner_id')) {
    return res.status(400).json({
      ok: false,
      mode: 'test_only',
      code: 'tenant_override_rejected',
      error: 'Salon and owner identifiers are bound to this TEST session and cannot be supplied by the model.',
    });
  }

  const args = jsonBody(body.arguments) || Object.fromEntries(
    Object.entries(body).filter(([key]) => !['voice_scope_token', 'scopeToken', 'requestId'].includes(key)),
  );
  const result = await executeSarvamVoiceTool(
    scopeToken,
    name,
    args,
    typeof body.requestId === 'string' ? body.requestId : undefined,
  );
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(result.status).json(result.body);
}

/**
 * Shared Express/Vercel handler mounted at /api/sarvam.
 * The proxy only contacts Sarvam's fixed app-runtime host. SARVAM_API_KEY is
 * injected into the upstream X-API-Key header and is never returned to callers.
 */
export async function sarvamApiHandler(req: RequestLike, res: ResponseLike): Promise<void> {
  const { pathname, search } = requestPath(req);

  if (pathname === '/config' || pathname === '/config/') {
    if (!(await applyLimit(SARVAM_CONFIG_LIMIT, req, res))) return;
    if (String(req.method || 'GET').toUpperCase() !== 'GET') {
      res.setHeader('Allow', 'GET');
      res.status(405).json({ error: 'GET required.' });
      return;
    }
    const config = getSarvamConfig();
    if (!config.enabled) {
      res.status(200).json({
        enabled: false,
        mode: 'test_only',
        toolingConfigured: config.toolingConfigured,
      });
      return;
    }
    const url = new URL('http://studioflow.local' + (req.originalUrl || req.url || ''));
    const slug = (url.searchParams.get('slug') || '').trim().toLowerCase();
    const agentVariables: JsonObject = {};
    const capability = SAFE_SLUG.test(slug)
      ? issueVoiceScopeToken('sarvam', 'website', slug)
      : null;
    if (capability && isVoiceSalonAllowed(slug)) {
      agentVariables.salon_slug = slug;
      agentVariables.voice_scope_token = capability.token;
    } else {
      res.status(200).json({ enabled: false, mode: 'test_only', toolingConfigured: config.toolingConfigured });
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).json({
      enabled: true,
      mode: 'test_only',
      org_id: env('SARVAM_ORG_ID'),
      workspace_id: env('SARVAM_WORKSPACE_ID'),
      app_id: env('SARVAM_APP_ID'),
      version: config.version,
      baseUrl: '/api/sarvam/',
      interaction_type: 'CALL',
      input_sample_rate: 16000,
      output_sample_rate: 16000,
      user_identifier_type: 'custom',
      user_identifier: 'nexora-public-storefront',
      agent_variables: agentVariables,
      toolingConfigured: config.toolingConfigured,
    });
    return;
  }

  if (pathname.startsWith('/tools/')) {
    if (!isVoiceProviderEnabled('sarvam') || !isVoiceSurfaceEnabled('website')) {
      res.status(404).json({ ok: false, mode: 'test_only', code: 'voice_feature_disabled' });
      return;
    }
    if (!(await applyVoiceToolLimit(req, res))) return;
    await handleSarvamTool(req, res, pathname);
    return;
  }

  if (pathname.startsWith('/api/')) {
    res.status(404).json({ error: 'Unknown Sarvam runtime route.' });
    return;
  }

  if (!(await applyLimit(SARVAM_RUNTIME_LIMIT, req, res))) return;
  await proxySarvamRuntime(req, res, pathname, search);
}
