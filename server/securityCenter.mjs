import { createHash } from 'node:crypto';
import { Resolver } from 'node:dns/promises';
import { domainToASCII } from 'node:url';
import { isIP } from 'node:net';
import { buildSecurityReportPdf } from './securityReportPdf.mjs';
import { PUBLIC_PUBLISHABLE_KEY, PUBLIC_SUPABASE_URL } from './publicProjectIdentity.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TICKET = /^[A-Za-z0-9_-]{3,64}$/;

/**
 * Public project identity already shipped to browsers by `src/lib/supabase.ts`,
 * shared through `server/publicProjectIdentity.js`. The Security Center reuses
 * it; no service-role key is ever required.
 */
const DEFAULT_SECURITY_SUPABASE_URL = PUBLIC_SUPABASE_URL;
const DEFAULT_SECURITY_PUBLISHABLE_KEY = PUBLIC_PUBLISHABLE_KEY;

const readSetting = (source, name) =>
  typeof source?.[name] === 'string' ? source[name].trim().replace(/^['"]|['"]$/g, '') : '';

/**
 * Resolves the Security Center runtime configuration.
 *
 * The endpoint used to require an undocumented `SECURITY_CENTER_ENABLED=true`
 * switch, so a deployment without that variable answered every request with
 * 404 and the UI could only say "Security Center access is unavailable".
 *
 * The switch is now derived: the center is on whenever the deployment has a
 * usable Supabase project identity, which every StudioFlow deployment already
 * has, and it can still be turned off explicitly with
 * `SECURITY_CENTER_ENABLED=false`. Enabling the endpoint does not weaken
 * authentication: every action still requires a verified Supabase session with
 * AAL2 plus an owner tenant or an admin grant, and the database denies direct
 * table access.
 *
 * DNS checks additionally need the restricted writer login and an approved
 * resolver list. When those are missing the read-only centre still works and the
 * DNS actions report `dns_unconfigured` instead of failing the whole screen.
 */
export function resolveSecurityCenterConfiguration(environment = process.env) {
  const flag = readSetting(environment, 'SECURITY_CENTER_ENABLED').toLowerCase();
  const supabaseUrl = readSetting(environment, 'SECURITY_CENTER_SUPABASE_URL')
    || readSetting(environment, 'SUPABASE_URL')
    || readSetting(environment, 'VITE_SUPABASE_URL')
    || DEFAULT_SECURITY_SUPABASE_URL;
  const supabaseKey = readSetting(environment, 'SECURITY_CENTER_SUPABASE_PUBLIC_KEY')
    || readSetting(environment, 'SUPABASE_PUBLISHABLE_KEY')
    || readSetting(environment, 'SUPABASE_ANON_KEY')
    || readSetting(environment, 'VITE_SUPABASE_PUBLISHABLE_KEY')
    || readSetting(environment, 'VITE_SUPABASE_ANON_KEY')
    || DEFAULT_SECURITY_PUBLISHABLE_KEY;

  // Legacy Supabase API keys are JWTs: the role is encoded, not visible in
  // the key string. Decode only for configuration classification (never as
  // authentication); require the legacy key's role to be explicitly anon.
  let privilegedKey = /^sb_secret_|service_role/i.test(supabaseKey);
  if (supabaseKey.split('.').length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(supabaseKey.split('.')[1], 'base64url').toString('utf8'));
      privilegedKey ||= !payload || payload.role !== 'anon';
    } catch {
      privilegedKey = true;
    }
  }
  const configured = Boolean(supabaseUrl && supabaseKey && !privilegedKey)
    && /^https:\/\/[a-z0-9.-]+$/i.test(supabaseUrl);
  const explicitlyOff = ['false', 'off', '0', 'no', 'disabled'].includes(flag);
  const explicitlyOn = ['true', 'on', '1', 'yes', 'enabled', 'auto'].includes(flag);
  const enabled = configured && !explicitlyOff && (explicitlyOn || flag === '');
  const resolvers = readSetting(environment, 'SECURITY_CENTER_DNS_RESOLVERS');
  const dnsChecks = configured && Boolean(readSetting(environment, 'SECURITY_CENTER_WRITER_DATABASE_URL'))
    && Boolean(resolvers);
  return {
    enabled,
    configured,
    supabaseUrl,
    supabaseKey,
    dnsChecks,
    resolvers,
    pentagi: {
      enabled: readSetting(environment, 'SECURITY_CENTER_PENTAGI_ENABLED') === 'true',
      autonomous: false,
    },
    reason: enabled ? null : explicitlyOff ? 'disabled_by_configuration' : 'not_configured',
  };
}

/** Never expose credentials; only the booleans an operator needs. */
export function describeSecurityCenterConfiguration(configuration) {
  return {
    enabled: configuration.enabled,
    configured: configuration.configured,
    dns_checks: configuration.dnsChecks,
    pentagi: { enabled: configuration.pentagi.enabled, autonomous: configuration.pentagi.autonomous },
    reason: configuration.reason,
  };
}
const ACTION_FIELDS = {
  list: [], claim: ['hostname'], verify: ['id'], revoke: ['id'], request: ['id', 'request_key'],
  cancel: ['id'], report: ['id'], inventory: ['ticket'], approve: ['id', 'ticket'],
  admin_cancel: ['id', 'ticket'], admin_report: ['id', 'ticket'], audit: ['ticket'],
  stop: ['stopped', 'ticket'],
  capabilities: [], platform_list: ['ticket'], platform_audit: ['ticket'], platform_next: ['ticket','before_id'],
  platform_create: ['ticket','title','summary','category','severity'],
  platform_transition: ['ticket','id','state','version'],
  platform_report: ['ticket','id'],
  dns_alerts: [], dns_admin_alerts: ['ticket'], dns_ack: ['id','kind'],
};

export function normalizeHostname(value) {
  if (typeof value !== 'string' || value.length > 253 || /[\s/\\:@?#%*\[\]]/u.test(value)) return null;
  const hostname = domainToASCII(value.replace(/\.$/, '')).toLowerCase();
  const labels = hostname.split('.');
  const suffix = labels.at(-1);
  if (hostname.length > 230 || !labels.every(label => LABEL.test(label)) ||
      labels.length < 2 || !/^[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(suffix) ||
      ['local', 'internal', 'localhost', 'onion', 'invalid', 'test', 'example', 'arpa'].includes(suffix)) return null;
  return hostname;
}

export function sha256(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export async function observeProof(hostname, hash, resolveTxt) {
  if (normalizeHostname(hostname) !== hostname || !/^[0-9a-f]{64}$/.test(hash)) return 'unavailable';
  try {
    const records = await resolveTxt('_nexora-security.' + hostname + '.');
    if (!Array.isArray(records) || records.length > 64) return 'unavailable';
    return records.some(parts => {
      const token = parts.join('');
      return /^nexora-v1=[0-9a-f]{64}$/.test(token) && sha256(token) === hash;
    }) ? 'present' : 'missing';
  } catch (error) {
    return ['ENODATA', 'ENOTFOUND'].includes(error?.code) ? 'missing' : 'unavailable';
  }
}

export function trustedResolver(environment, method = 'resolveTxt') {
  const addresses = (environment.SECURITY_CENTER_DNS_RESOLVERS ?? '').split(',').map(value => value.trim());
  if (addresses.length === 0 || addresses.length > 3 || addresses.some(value => !isIP(value))) {
    throw new Error('Trusted DNS resolvers required');
  }
  return async hostname => {
    const resolver = new Resolver({ timeout: 1800, tries: 1 });
    resolver.setServers(addresses);
    const timer = setTimeout(() => resolver.cancel(), 4000);
    try {
      return await resolver[method](hostname);
    } finally {
      clearTimeout(timer);
    }
  };
}

function validateAction(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      typeof body.action !== 'string' || !Object.hasOwn(ACTION_FIELDS, body.action)) return null;
  const { action, format = 'json', ...data } = body;
  if (!['json','pdf'].includes(format) ||
      (Object.hasOwn(body,'format') && !['report','admin_report','platform_report'].includes(action))) return null;
  const fields = ACTION_FIELDS[action];
  if (Object.keys(data).length !== fields.length || !fields.every(key => Object.hasOwn(data, key))) return null;
  for (const field of fields) {
    const value = data[field];
    if (field === 'hostname') {
      data.hostname = normalizeHostname(value);
      if (!data.hostname) return null;
    } else if (field === 'stopped') {
      if (typeof value !== 'boolean') return null;
    } else if (field === 'version') {
      if (!Number.isInteger(value) || value < 1 || value > 50) return null;
    } else if (field === 'title' || field === 'summary') {
      if (typeof value !== 'string' || value.length < 5 ||
          value.length > (field === 'title' ? 120 : 1500) || /[\x00-\x1f\x7f]/u.test(value)) return null;
    } else if (field === 'category' || field === 'severity' || field === 'state' || field === 'kind') {
      const allowed = {
        category: ['website','api','infrastructure','privacy','other'],
        severity: ['info','low','medium','high','critical'],
        state: ['triaged','remediating','review','closed','cancelled'],
        kind: ['renew_soon','proof_missing','delegation_changed','resolver_unavailable','expired'],
      };
      if (!allowed[field].includes(value)) return null;
    } else if (typeof value !== 'string' || !(field === 'ticket' ? TICKET : UUID).test(value)) {
      return null;
    }
  }
  return { action, format, data };
}

const STATUS = {
  bad_request: 400, forbidden: 403, not_found: 404, proof_missing: 409,
  hostname_unavailable: 409, revoke_before_renewal: 409, idempotency_conflict: 409,
  rate_limited: 429, unavailable: 503, case_changed: 409, case_exists: 409, invalid_transition: 409,
  not_provisioned: 503, dns_unconfigured: 503,
};

async function makeResultWriter(environment) {
  const connectionString = environment.SECURITY_CENTER_WRITER_DATABASE_URL;
  const url = new URL(connectionString);
  if (!['postgresql:', 'postgres:'].includes(url.protocol) || url.search || url.hash ||
      !url.hostname || !url.username || !url.password) throw new Error('Invalid writer configuration');
  const { Pool } = await import('pg');
  const pool = new Pool({
    connectionString, max: 1, connectionTimeoutMillis: 2500, idleTimeoutMillis: 5000,
    ssl: {
      rejectUnauthorized: true,
      ...(environment.SECURITY_CENTER_DATABASE_CA ? { ca: environment.SECURITY_CENTER_DATABASE_CA } : {}),
    },
    options: '-c role=nexora_security_writer -c statement_timeout=3000 -c lock_timeout=1800',
  });
  pool.on('error', () => {});
  return async (action, id, outcome) => {
    const response = await pool.query({
      text: 'select public.nexora_sec_result($1,$2,$3) as answer',
      values: [action, id, outcome], query_timeout: 3500,
    });
    return response.rows[0].answer;
  };
}

/**
 * Headers on every Security Center response.
 *
 * The envelope is an API that can also return an attachment (`report` with
 * `format=pdf|json`), so it pins the same defensive set as the rest of the
 * hardened surface: never cached (the body depends on the bearer token), never
 * sniffed, never framed, never treated as a cross-site resource, and never a
 * referrer source. `Vary: Authorization` keeps a shared cache — if one is ever
 * put in front of this route by mistake — from serving one caller's report to
 * another.
 */
const SECURITY_CENTER_HEADERS = Object.freeze({
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy': "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
  'Vary': 'Authorization',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-Permitted-Cross-Domain-Policies': 'none',
});

/** Applies the response envelope before any branch can answer. */
export function applySecurityCenterHeaders(res) {
  for (const [name, value] of Object.entries(SECURITY_CENTER_HEADERS)) res.setHeader(name, value);
  return res;
}

/**
 * @param {object} [options]
 * @param {(actorId: string) => Promise<{allowed: boolean, retryAfterSeconds: number} | null>} [options.userBudget]
 *   Claims one attempt for the authenticated session. The address budget is
 *   enforced by the route middleware (`server/rateLimit.ts`); this ceiling
 *   bounds the session itself, so one leaked token cannot drive the proxy from
 *   many addresses. `null` (the default) means no shared store is available —
 *   local development and unit tests — and only the address budget applies.
 * @param {number} [options.userBudgetLimit]  Advertised ceiling, for the
 *   `RateLimit-*` headers on a 429.
 */
export function makeSecurityCenterHandler({
  environment = process.env, fetchImpl = fetch, resolverFactory = trustedResolver,
  writerFactory = makeResultWriter, userBudget = null, userBudgetLimit = 60,
} = {}) {
  let writer;
  return async (req, res) => {
    applySecurityCenterHeaders(res);
    const configuration = resolveSecurityCenterConfiguration(environment);

    // Read-only diagnostics for operators and the owner UI. It returns booleans
    // only — never a URL, a key or a connection string — so it is safe to expose
    // and makes "why is the Security Center unavailable?" answerable in one call.
    if (req.method === 'GET' || req.method === 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD, POST');
      return res.status(200).json(describeSecurityCenterConfiguration(configuration));
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, HEAD, POST');
      return res.status(405).json({ error: 'method_not_allowed' });
    }
    if (!configuration.enabled) {
      res.setHeader('X-Security-Center', 'disabled');
      return res.status(404).json({
        error: 'disabled',
        reason: configuration.reason,
        ...describeSecurityCenterConfiguration(configuration),
      });
    }
    const authorization = req.headers.authorization;
    if (typeof authorization !== 'string' || !/^Bearer [A-Za-z0-9_.-]{20,8192}$/.test(authorization)) {
      return res.status(401).json({ error: 'authentication_required' });
    }
    if (typeof req.headers['content-type'] !== 'string' ||
        req.headers['content-type'].split(';')[0].trim().toLowerCase() !== 'application/json') {
      return res.status(415).json({ error: 'json_required' });
    }

    try {
      if (typeof req.body === 'string' && Buffer.byteLength(req.body) > 4096) {
        return res.status(413).json({ error: 'payload_too_large' });
      }
      let body;
      try {
        body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      } catch {
        return res.status(400).json({ error: 'bad_request' });
      }
      if (Buffer.byteLength(JSON.stringify(body) ?? '') > 4096) {
        return res.status(413).json({ error: 'payload_too_large' });
      }
      const parsed = validateAction(body);
      if (!parsed) return res.status(400).json({ error: 'bad_request' });

      const origin = new URL(configuration.supabaseUrl);
      const publicKey = configuration.supabaseKey;
      if (origin.protocol !== 'https:' || origin.href !== origin.origin + '/' || !publicKey) {
        return res.status(503).json({ error: 'not_configured', reason: configuration.reason });
      }

      const authResponse = await fetchImpl(new URL('/auth/v1/user', origin), {
        headers: { apikey: publicKey, Authorization: authorization },
        signal: AbortSignal.timeout(3500), redirect: 'error',
      });
      if (authResponse.status === 401 || authResponse.status === 403) {
        return res.status(401).json({ error: 'authentication_required' });
      }
      if (!authResponse.ok) return res.status(503).json({ error: 'unavailable', retryable: true });
      const actor = (await authResponse.json()).id;
      if (!UUID.test(actor)) return res.status(401).json({ error: 'authentication_required' });

      // Per-user ceiling. The global `rateLimit()` middleware already bounds the
      // caller's address, but a verified session can move between addresses; this
      // claim bounds the session itself before it reaches PostgREST. A configured
      // store that cannot answer fails closed (503), like every other
      // cost-bearing route in the app — never "unlimited because the limiter
      // blinked".
      if (userBudget) {
        let decision;
        try {
          decision = await userBudget(actor);
        } catch {
          res.setHeader('Retry-After', '30');
          return res.status(503).json({
            error: 'rate_limit_unavailable', code: 'rate_limit_unavailable',
            retryable: true, retryAfterSeconds: 30,
          });
        }
        if (decision && decision.allowed === false) {
          const retryAfter = Math.max(1, Math.ceil(Number(decision.retryAfterSeconds) || 60));
          res.setHeader('RateLimit-Limit', String(userBudgetLimit));
          res.setHeader('RateLimit-Remaining', '0');
          res.setHeader('RateLimit-Reset', String(retryAfter));
          res.setHeader('Retry-After', String(retryAfter));
          return res.status(429).json({
            error: 'rate_limited', code: 'rate_limited',
            retryable: true, retryAfterSeconds: retryAfter,
          });
        }
      }

      async function rpc(name, data) {
        const response = await fetchImpl(new URL('/rest/v1/rpc/' + name, origin), {
          method: 'POST',
          headers: { apikey: publicKey, Authorization: authorization,
                     'Content-Type': 'application/json' },
          body: JSON.stringify(data), signal: AbortSignal.timeout(3500), redirect: 'error',
        });
        if (!response.ok) {
          // PostgREST answers 404 when the RPC itself is absent, which is a
          // deployment/provisioning problem rather than a permission problem.
          if (response.status === 404) return { error: 'not_provisioned' };
          if (response.status === 429) return { error: 'rate_limited' };
          return { error: [401, 403].includes(response.status) ? 'forbidden' : 'unavailable' };
        }
        return response.json();
      }

      const { action, data, format } = parsed;
      const resolvesDns = action === 'verify' || action === 'request';
      const isPlatform = action === 'capabilities' || action.startsWith('platform_');
      const isInbox = action.startsWith('dns_');
      const inboxActions = { dns_alerts: 'list', dns_admin_alerts: 'admin_list', dns_ack: 'ack' };
      let rpcAction = action === 'verify' ? 'verify_input' : action;
      if (isPlatform && action !== 'capabilities') rpcAction = action === 'platform_next' ? 'list' : action.slice(9);
      if (isInbox) rpcAction = inboxActions[action];

      // The capability probe is the screen's boot call. It reports deployment
      // state alongside the caller's permissions so the UI can offer the right
      // next step instead of a single generic failure.
      if (action === 'capabilities') {
        const capabilities = await rpc('nexora_sec_platform', { p_action: 'capabilities', p_data: data });
        if (capabilities.error) {
          return res.status(STATUS[capabilities.error] ?? 503).json({
            error: capabilities.error,
            retryable: capabilities.error === 'unavailable',
            ...describeSecurityCenterConfiguration(configuration),
          });
        }
        return res.status(200).json({
          ...capabilities,
          dns_checks: configuration.dnsChecks,
          pentagi: configuration.pentagi,
        });
      }

      // DNS actions need the restricted writer login and an approved resolver.
      // Without them, say so precisely instead of returning a generic outage.
      if (resolvesDns && !configuration.dnsChecks) {
        return res.status(503).json({ error: 'dns_unconfigured', retryable: false });
      }

      const resolveTxt = resolvesDns ? resolverFactory(environment) : undefined;
      const initial = await rpc(isPlatform ? 'nexora_sec_platform' : isInbox ? 'nexora_sec_dns_inbox' : 'nexora_sec_request', {
        p_action: rpcAction, p_data: data,
      });
      if (initial.error) {
        return res.status(STATUS[initial.error] ?? 503).json({
          error: initial.error, retryable: ['unavailable', 'rate_limited'].includes(initial.error),
        });
      }
      if (resolvesDns && initial.hostname && initial.proof_hash) {
        writer ??= Promise.resolve(writerFactory(environment)).catch(error => {
          writer = undefined;
          throw error;
        });
        const writeResult = await writer;
        const outcome = await observeProof(initial.hostname, initial.proof_hash, resolveTxt);
        const result = await writeResult(action === 'verify' ? 'verify' : 'complete', initial.id, outcome);
        if (result.error) return res.status(STATUS[result.error] ?? 503).json({ error: result.error });
        return res.status(200).json(result);
      }
      if (['report','admin_report','platform_report'].includes(action)) {
        const kind = action === 'platform_report' ? 'platform' : 'dns';
        res.setHeader('Content-Disposition', 'attachment; filename="nexora-' + kind + '-report.' + format + '"');
        if (format === 'pdf') {
          const pdf = buildSecurityReportPdf(initial, kind);
          res.setHeader('Content-Type', 'application/pdf');
          return res.status(200).end(pdf);
        }
      }
      return res.status(200).json(initial);
    } catch {
      return res.status(503).json({ error: 'unavailable', retryable: true });
    }
  };
}
