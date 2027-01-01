import type { Request, Response } from 'express';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { rateLimit } from './rateLimit.js';
import { safeOutboundFetch } from './httpValidation.js';

type JsonRecord = Record<string, unknown>;
type AartiEnvironment = Record<string, string | undefined>;

interface AartiScope {
  version: 1;
  surface: 'website';
  salonSlug: string;
  sessionId: string;
  issuedAt: number;
  expiresAt: number;
}

const AARTI_RUNTIME_BASE = 'https://apps.sarvam.ai/api/app-runtime/';
const SAFE_SLUG = /^[a-z0-9][a-z0-9-]{1,79}$/;
const SAFE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HASH_SECRET_MIN = 32;
const AARTI_SCOPE_TTL_SECONDS = 10 * 60;
const CONFIG_LIMIT = rateLimit({ name: 'aarti-config', windowMs: 60_000, max: 30 });
const RUNTIME_LIMIT = rateLimit({ name: 'aarti-runtime', windowMs: 60_000, max: 80 });
const TOOL_LIMIT = rateLimit({ name: 'aarti-tools', windowMs: 60_000, max: 30 });

const readEnv = (env: AartiEnvironment, key: string): string =>
  (env[key] || '').trim().replace(/^['"]|['"]$/g, '');

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim().slice(0, max)
    : '';
}

function allowlistedSalon(slug: string, env: AartiEnvironment): boolean {
  if (!SAFE_SLUG.test(slug)) return false;
  return readEnv(env, 'NEXORA_AARTI_ALLOWED_SALON_SLUGS')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .includes(slug.toLowerCase());
}

function signingSecret(env: AartiEnvironment): string {
  return readEnv(env, 'NEXORA_AARTI_SCOPE_SIGNING_SECRET');
}

function signature(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

export function issueAartiScopeToken(
  salonSlug: string,
  env: AartiEnvironment = process.env,
  nowMs = Date.now(),
): { token: string; scope: AartiScope } | null {
  const secret = signingSecret(env);
  const slug = salonSlug.trim().toLowerCase();
  if (secret.length < HASH_SECRET_MIN || !allowlistedSalon(slug, env)) return null;

  const issuedAt = Math.floor(nowMs / 1000);
  const scope: AartiScope = {
    version: 1,
    surface: 'website',
    salonSlug: slug,
    sessionId: randomUUID(),
    issuedAt,
    expiresAt: issuedAt + AARTI_SCOPE_TTL_SECONDS,
  };
  const payload = Buffer.from(JSON.stringify(scope), 'utf8').toString('base64url');
  return { token: payload + '.' + signature(payload, secret), scope };
}

export function verifyAartiScopeToken(
  token: unknown,
  env: AartiEnvironment = process.env,
  nowMs = Date.now(),
): AartiScope | null {
  if (typeof token !== 'string' || token.length > 4096) return null;
  const [payload, suppliedSignature, extra] = token.split('.');
  const secret = signingSecret(env);
  if (!payload || !suppliedSignature || extra !== undefined || secret.length < HASH_SECRET_MIN) return null;
  if (!safeEqual(signature(payload, secret), suppliedSignature)) return null;

  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;

  const scope = value as Partial<AartiScope>;
  const now = Math.floor(nowMs / 1000);
  if (scope.version !== 1
    || scope.surface !== 'website'
    || typeof scope.salonSlug !== 'string'
    || !allowlistedSalon(scope.salonSlug, env)
    || typeof scope.sessionId !== 'string'
    || !SAFE_UUID.test(scope.sessionId)
    || !Number.isInteger(scope.issuedAt)
    || !Number.isInteger(scope.expiresAt)
    || (scope.issuedAt as number) > now + 30
    || (scope.expiresAt as number) <= now
    || (scope.expiresAt as number) - (scope.issuedAt as number) > AARTI_SCOPE_TTL_SECONDS
    || now - (scope.issuedAt as number) > AARTI_SCOPE_TTL_SECONDS) return null;

  return scope as AartiScope;
}

export function isAartiIsolatedSupabaseUrl(url: string, expectedRef: string): boolean {
  try {
    const parsed = new URL(url);
    const actualRef = parsed.hostname.endsWith('.supabase.co')
      ? parsed.hostname.slice(0, -'.supabase.co'.length)
      : '';
    // Never allow the Aarti TEST adapter to use the current production project.
    // A separately-created TEST Supabase project/branch must be explicitly named.
    return parsed.protocol === 'https:'
      && !parsed.username
      && !parsed.password
      && /^[a-z0-9]{20}$/.test(expectedRef)
      && actualRef === expectedRef
      && actualRef !== 'zilwgiuiygqqardzutxi';
  } catch {
    return false;
  }
}

function hasSupabaseFunctionConfig(env: AartiEnvironment): boolean {
  const url = readEnv(env, 'SUPABASE_URL');
  const expectedRef = readEnv(env, 'NEXORA_AARTI_TEST_SUPABASE_PROJECT_REF');
  const edgeKey = readEnv(env, 'NEXORA_TAWK_BOOKING_API_KEY');
  return isAartiIsolatedSupabaseUrl(url, expectedRef) && edgeKey.length >= HASH_SECRET_MIN;
}

function hasAartiToolConfig(env: AartiEnvironment): boolean {
  return readEnv(env, 'NEXORA_AARTI_TOOLS_ENABLED') === 'true'
    && readEnv(env, 'NEXORA_AARTI_TOOL_API_KEY').length >= HASH_SECRET_MIN
    && signingSecret(env).length >= HASH_SECRET_MIN
    && hasSupabaseFunctionConfig(env);
}

function hasAartiWebConfig(env: AartiEnvironment): boolean {
  return readEnv(env, 'NEXORA_AARTI_ENABLED') === 'true'
    && readEnv(env, 'NEXORA_AARTI_WEB_SDK_READY') === 'true'
    && readEnv(env, 'SARVAM_API_KEY').length >= 24
    && readEnv(env, 'SARVAM_ORG_ID').length > 0
    && readEnv(env, 'SARVAM_WORKSPACE_ID').length > 0
    && readEnv(env, 'SARVAM_AARTI_APP_ID').length > 0
    && hasAartiToolConfig(env);
}

async function applyLimit(limiter: ReturnType<typeof rateLimit>, req: Request, res: Response): Promise<boolean> {
  let allowed = false;
  await limiter(req, res, () => { allowed = true; });
  return allowed;
}

function sendJson(res: Response, status: number, body: unknown): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.status(status).json(body);
}

export async function aartiConfigHandler(req: Request, res: Response): Promise<void> {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    sendJson(res, 405, { enabled: false, error: 'GET required.' });
    return;
  }
  const preview = readEnv(process.env, 'NEXORA_AARTI_WIDGET_PREVIEW') === 'true';
  const webReady = hasAartiWebConfig(process.env);
  // A globally disabled, non-preview surface returns a constant public denial.
  // No tenant lookup, credentials, scope or upstream work happens here. Keep
  // rate limiting mandatory for all preview/enabled paths and all actual tools.
  if (!preview && !webReady) {
    sendJson(res, 200, { enabled: false, preview: false, mode: 'disabled' });
    return;
  }
  if (!(await applyLimit(CONFIG_LIMIT, req, res))) return;

  const url = new URL(req.originalUrl || req.url || '/', 'http://studioflow.local');
  const slug = (url.searchParams.get('slug') || '').trim().toLowerCase();
  if (!allowlistedSalon(slug, process.env)) {
    sendJson(res, 200, { enabled: false, preview: false, mode: 'disabled' });
    return;
  }

  if (!webReady) {
    sendJson(res, 200, {
      enabled: false,
      preview,
      mode: preview ? 'preview_only' : 'disabled',
      message: preview
        ? 'Aarti widget preview only. No microphone, Sarvam session, booking or payment is started.'
        : 'Aarti is not enabled for this salon.',
    });
    return;
  }

  const capability = issueAartiScopeToken(slug);
  if (!capability) {
    sendJson(res, 503, { enabled: false, mode: 'disabled', error: 'Aarti session scope is unavailable.' });
    return;
  }

  const appVersion = readEnv(process.env, 'SARVAM_AARTI_APP_VERSION');
  const version = appVersion ? Number(appVersion) : undefined;
  if (appVersion && (!Number.isSafeInteger(version) || (version ?? 0) < 1)) {
    sendJson(res, 503, { enabled: false, mode: 'disabled', error: 'Aarti app version is invalid.' });
    return;
  }

  sendJson(res, 200, {
    enabled: true,
    mode: 'test_only',
    baseUrl: '/api/aarti/runtime/',
    scopeToken: capability.token,
    agentConfig: {
      org_id: readEnv(process.env, 'SARVAM_ORG_ID'),
      workspace_id: readEnv(process.env, 'SARVAM_WORKSPACE_ID'),
      app_id: readEnv(process.env, 'SARVAM_AARTI_APP_ID'),
      ...(version ? { version } : {}),
      user_identifier_type: 'custom',
      user_identifier: 'nexora-web-' + capability.scope.sessionId,
      interaction_type: 'CALL',
      input_sample_rate: 16000,
      output_sample_rate: 16000,
      agent_variables: {
        salon_slug: capability.scope.salonSlug,
        studioflow_scope_token: capability.token,
        studioflow_channel: 'website',
        studioflow_mode: 'test_only',
      },
    },
    notice: 'TEST-only Aarti session. Booking tools are restricted to the configured TEST backend.',
  });
}

function readScopeBearer(req: Request): string {
  const value = req.headers.authorization;
  const header = Array.isArray(value) ? value[0] : value;
  const match = typeof header === 'string' ? header.match(/^Bearer\s+([^\s]+)$/i) : null;
  return match?.[1] || '';
}

function safeRuntimePath(req: Request): { relativePath: string; search: string } | null {
  const requestUrl = new URL(req.originalUrl || req.url || '/', 'http://studioflow.local');
  const marker = '/api/aarti/runtime/';
  const index = requestUrl.pathname.indexOf(marker);
  if (index < 0) return null;
  const raw = requestUrl.pathname.slice(index + marker.length);
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const segments = decoded.split('/').filter(Boolean);
  if (!segments.length || segments.some((part) => part === '.' || part === '..' || !/^[A-Za-z0-9._~-]+$/.test(part))) {
    return null;
  }
  return { relativePath: segments.map(encodeURIComponent).join('/'), search: requestUrl.search };
}

export async function aartiRuntimeProxyHandler(req: Request, res: Response): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    sendJson(res, 405, { error: 'Unsupported Aarti runtime method.' });
    return;
  }
  if (!(await applyLimit(RUNTIME_LIMIT, req, res))) return;

  const capability = verifyAartiScopeToken(readScopeBearer(req), process.env);
  if (!capability || !hasAartiWebConfig(process.env)) {
    sendJson(res, 404, { enabled: false, mode: 'disabled', error: 'Aarti runtime is not available.' });
    return;
  }

  const path = safeRuntimePath(req);
  if (!path) {
    sendJson(res, 404, { error: 'Unknown Aarti runtime route.' });
    return;
  }

  const apiKey = readEnv(process.env, 'SARVAM_API_KEY');
  const upstreamUrl = new URL(path.relativePath + path.search, AARTI_RUNTIME_BASE);
  const headers: Record<string, string> = {
    'X-API-Key': apiKey,
    Accept: 'application/json',
  };
  const init: RequestInit = {
    method: req.method,
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  };

  if (req.method === 'POST') {
    if (!isRecord(req.body)) {
      sendJson(res, 400, { error: 'A small JSON object is required.' });
      return;
    }
    const serialized = JSON.stringify(req.body);
    if (Buffer.byteLength(serialized, 'utf8') > 64 * 1024) {
      sendJson(res, 413, { error: 'Aarti runtime request is too large.' });
      return;
    }
    headers['Content-Type'] = 'application/json';
    init.body = serialized;
  }

  try {
    const upstream = await safeOutboundFetch(upstreamUrl, init);
    if (upstream.status >= 300 && upstream.status < 400) {
      sendJson(res, 502, { error: 'Sarvam runtime returned an unexpected redirect.' });
      return;
    }
    const body = await upstream.text();
    if (Buffer.byteLength(body, 'utf8') > 512 * 1024) {
      sendJson(res, 502, { error: 'Sarvam runtime response was too large.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
    res.status(upstream.status).send(body);
  } catch {
    sendJson(res, 502, { error: 'Aarti voice runtime is temporarily unavailable.' });
  }
}

function constantTimeEqual(expected: string, supplied: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(supplied, 'utf8');
  return a.length >= HASH_SECRET_MIN && a.length === b.length && timingSafeEqual(a, b);
}

function readEdgeActionInput(action: string, body: JsonRecord): JsonRecord | null {
  const raw = isRecord(body.arguments) ? body.arguments : body;
  const forbidden = ['slug', 'salonSlug', 'ownerId', 'owner_id'];
  if (forbidden.some((key) => Object.prototype.hasOwnProperty.call(raw, key))) return null;

  if (action === 'catalogue') return {};
  if (action === 'availability') {
    const serviceIds = Array.isArray(raw.serviceIds)
      ? raw.serviceIds.map((item) => cleanText(item, 120))
      : [];
    const date = cleanText(raw.date, 10);
    const stylistId = cleanText(raw.stylistId || 'any', 120) || 'any';
    const branchId = raw.branchId === undefined || raw.branchId === null || raw.branchId === ''
      ? undefined
      : cleanText(raw.branchId, 64);
    if (serviceIds.length < 1 || serviceIds.length > 10
      || serviceIds.some((id) => !id)
      || new Set(serviceIds).size !== serviceIds.length
      || !/^\d{4}-\d{2}-\d{2}$/.test(date)
      || (branchId !== undefined && !SAFE_UUID.test(branchId))) return null;
    return { serviceIds, date, stylistId, ...(branchId ? { branchId } : {}) };
  }
  if (action === 'test-booking') {
    const serviceIds = Array.isArray(raw.serviceIds)
      ? raw.serviceIds.map((item) => cleanText(item, 120))
      : [];
    const date = cleanText(raw.date, 10);
    const time = cleanText(raw.time, 5);
    const stylistId = cleanText(raw.stylistId, 120);
    const branchId = raw.branchId === undefined || raw.branchId === null || raw.branchId === ''
      ? undefined
      : cleanText(raw.branchId, 64);
    const requestId = cleanText(raw.requestId, 36);
    const customerName = cleanText(raw.customerName, 100);
    const customerPhone = cleanText(raw.customerPhone, 32).replace(/[^0-9+]/g, '');
    const notes = cleanText(raw.notes, 500);
    if (raw.customerConfirmed !== true
      || serviceIds.length < 1
      || serviceIds.length > 10
      || serviceIds.some((id) => !id)
      || new Set(serviceIds).size !== serviceIds.length
      || !/^\d{4}-\d{2}-\d{2}$/.test(date)
      || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)
      || !stylistId
      || !SAFE_UUID.test(requestId)
      || customerName.length < 2
      || !/^\+?\d{10,15}$/.test(customerPhone)
      || (branchId !== undefined && !SAFE_UUID.test(branchId))) return null;

    const testPhones = readEnv(process.env, 'NEXORA_AARTI_TEST_PHONE_ALLOWLIST')
      .split(',')
      .map((item) => item.replace(/[^0-9+]/g, ''))
      .filter(Boolean);
    if (!testPhones.includes(customerPhone)) return null;
    return {
      serviceIds,
      date,
      time,
      stylistId,
      requestId,
      customerName,
      customerPhone,
      customerConfirmed: true,
      ...(branchId ? { branchId } : {}),
      ...(notes ? { notes } : {}),
    };
  }
  return null;
}

function safeEdgeResponse(action: string, input: unknown): JsonRecord {
  const body = isRecord(input) ? input : {};
  if (body.ok !== true) {
    return {
      ok: false,
      mode: 'test_only',
      error: cleanText(body.error, 220) || 'The StudioFlow TEST tool could not complete this request.',
      ...(body.requiresBranch === true ? { requiresBranch: true } : {}),
      ...(body.refreshAvailability === true ? { refreshAvailability: true } : {}),
    };
  }
  if (action === 'test-booking') {
    const record = isRecord(body.testBooking) ? body.testBooking : {};
    return {
      ok: true,
      mode: 'test_only',
      idempotentRetry: body.idempotentRetry === true,
      testBooking: {
        id: cleanText(record.id, 80),
        status: cleanText(record.status, 30) || 'test_only',
        startsAt: cleanText(record.starts_at, 40),
        endsAt: cleanText(record.ends_at, 40),
      },
      calendarReserved: false,
      paymentCreated: false,
      message: cleanText(body.customerMessage, 240)
        || 'Test request saved only. This is not a confirmed appointment.',
    };
  }
  return {
    ok: true,
    mode: 'test_only',
    ...(action === 'catalogue'
      ? {
          salon: isRecord(body.salon) ? {
            slug: cleanText(body.salon.slug, 80),
            name: cleanText(body.salon.name, 120),
            city: cleanText(body.salon.city, 80),
          } : null,
          services: Array.isArray(body.services) ? body.services.slice(0, 100) : [],
          specialists: Array.isArray(body.specialists) ? body.specialists.slice(0, 100) : [],
          branches: Array.isArray(body.branches) ? body.branches.slice(0, 30) : [],
        }
      : {
          salon: cleanText(body.salon, 120),
          date: cleanText(body.date, 10),
          durationMinutes: Number.isFinite(Number(body.durationMinutes)) ? Number(body.durationMinutes) : null,
          totalPriceINR: Number.isFinite(Number(body.totalPriceINR)) ? Number(body.totalPriceINR) : null,
          slots: Array.isArray(body.slots) ? body.slots.slice(0, 100) : [],
        }),
    notice: cleanText(body.notice, 240) || 'TEST-only data. No live appointment or payment was created.',
  };
}

async function callStudioFlowTestAction(action: string, payload: JsonRecord): Promise<{ status: number; body: unknown }> {
  const supabaseUrl = readEnv(process.env, 'SUPABASE_URL');
  const edgeKey = readEnv(process.env, 'NEXORA_TAWK_BOOKING_API_KEY');
  const url = new URL('/functions/v1/studioflow-whatsapp-booking/' + action, supabaseUrl);
  const upstream = await safeOutboundFetch(url, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + edgeKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  });
  const result = await upstream.json().catch(() => null);
  if (upstream.status >= 300 && upstream.status < 400) {
    return { status: 502, body: { ok: false, error: 'StudioFlow TEST backend returned an unexpected redirect.' } };
  }
  return { status: upstream.status, body: result };
}

export async function aartiToolsHandler(req: Request, res: Response): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, { ok: false, error: 'POST required.' });
    return;
  }
  if (!(await applyLimit(TOOL_LIMIT, req, res))) return;

  if (!hasAartiToolConfig(process.env)) {
    sendJson(res, 503, { ok: false, mode: 'test_only', code: 'aarti_tools_not_configured' });
    return;
  }
  const expected = readEnv(process.env, 'NEXORA_AARTI_TOOL_API_KEY');
  const supplied = req.headers.authorization?.replace(/^Bearer\s+/i, '').trim() || '';
  if (!constantTimeEqual(expected, supplied)) {
    sendJson(res, 401, { ok: false, mode: 'test_only', error: 'Unauthorized.' });
    return;
  }

  if (!isRecord(req.body) || Buffer.byteLength(JSON.stringify(req.body), 'utf8') > 24 * 1024) {
    sendJson(res, 400, { ok: false, mode: 'test_only', error: 'A small JSON object is required.' });
    return;
  }
  const scopeToken = typeof req.body.studioflow_scope_token === 'string'
    ? req.body.studioflow_scope_token
    : typeof req.body.scopeToken === 'string' ? req.body.scopeToken : '';
  const scope = verifyAartiScopeToken(scopeToken);
  if (!scope) {
    sendJson(res, 401, { ok: false, mode: 'test_only', code: 'invalid_aarti_scope' });
    return;
  }

  const action = cleanText(req.params.action, 32);
  if (!['catalogue', 'availability', 'test-booking'].includes(action)) {
    sendJson(res, 404, { ok: false, mode: 'test_only', error: 'Unknown Aarti tool.' });
    return;
  }
  if (action === 'test-booking' && readEnv(process.env, 'NEXORA_AARTI_TEST_BOOKING_ENABLED') !== 'true') {
    sendJson(res, 409, { ok: false, mode: 'test_only', code: 'test_booking_disabled' });
    return;
  }

  const args = readEdgeActionInput(action, req.body);
  if (!args) {
    sendJson(res, 400, { ok: false, mode: 'test_only', error: 'Tool arguments are invalid or outside the TEST allowlist.' });
    return;
  }

  try {
    const upstream = await callStudioFlowTestAction(action, { ...args, slug: scope.salonSlug });
    const safeBody = safeEdgeResponse(action, upstream.body);
    sendJson(res, upstream.status >= 200 && upstream.status < 300 ? upstream.status : upstream.status, safeBody);
  } catch {
    sendJson(res, 503, { ok: false, mode: 'test_only', error: 'StudioFlow TEST backend is unavailable. No action was confirmed.' });
  }
}
