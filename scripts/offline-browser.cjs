// Preload only in isolated local preview jobs. Application routes can still
// supply fixtures, but missed requests must never reach a hosted service.
const net = require('node:net');
const http = require('node:http');
const https = require('node:https');
const { createRequire } = require('node:module');
const { resolve } = require('node:path');
const { existsSync } = require('node:fs');

const local = new Set(['127.0.0.1', '::1', '[::1]', 'localhost']);
const PRODUCTION_SUPABASE_HOST = 'zilwgiuiygqqardzutxi.supabase.co';
const previewIsolation = process.env.STUDIOFLOW_PREVIEW_ISOLATION === '1';
const nodeTestFixture = process.env.STUDIOFLOW_NODE_TEST_FIXTURE === '1';
const enforceSupabaseIsolation = previewIsolation || nodeTestFixture;

function failProductionSupabaseAccess(surface) {
  process.stderr.write(
    `::error::PREVIEW_PRODUCTION_SUPABASE_BLOCKED surface=${surface} host=${PRODUCTION_SUPABASE_HOST}\n`,
  );
  process.exit(1);
}

function hostFromRequest(input, options) {
  try {
    if (input instanceof URL) return input.hostname.toLowerCase().replace(/\.$/, '');
    if (typeof input === 'string') return new URL(input).hostname.toLowerCase().replace(/\.$/, '');
    if (input && typeof input.url === 'string') return new URL(input.url).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    // Fall through to Node's request options.
  }
  const candidate = options || input;
  if (candidate && typeof candidate === 'object') {
    const value = candidate.hostname || candidate.host;
    if (typeof value === 'string') return value.toLowerCase().replace(/\.$/, '').replace(/:\d+$/, '');
  }
  return '';
}

// The exact production Supabase hostname is forbidden in every preview
// verifier, including Node-side unit suites. Those suites receive a distinct
// invalid fixture URL, so a missed default must fail before a network request.
if (enforceSupabaseIsolation) {
  const nativeFetch = globalThis.fetch;
  if (typeof nativeFetch === 'function') {
    globalThis.fetch = function guardedPreviewFetch(input, init) {
      if (hostFromRequest(input) === PRODUCTION_SUPABASE_HOST) {
        failProductionSupabaseAccess('node-fetch');
      }
      return nativeFetch.call(this, input, init);
    };
  }
  for (const [client, label] of [[http, 'node:http.request'], [https, 'node:https.request']]) {
    const request = client.request;
    client.request = function guardedPreviewRequest(...args) {
      if (hostFromRequest(args[0], args[1]) === PRODUCTION_SUPABASE_HOST) {
        failProductionSupabaseAccess(label);
      }
      return request.apply(this, args);
    };
  }

  // Patch TCP only for preview verifiers. All fixture-mode verifiers block the
  // production Supabase host, while strict browser previews also deny every
  // other external TCP destination.
  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (...args) {
    const options = Array.isArray(args[0]) ? args[0][0] : args[0];
    const host = options && typeof options === 'object'
      ? (options.hostname || options.host)
      : typeof args[1] === 'string' ? args[1] : null;
    const normalizedHost = typeof host === 'string'
      ? host.toLowerCase().replace(/\.$/, '').replace(/:\d+$/, '')
      : '';
    if (normalizedHost === PRODUCTION_SUPABASE_HOST) {
      failProductionSupabaseAccess('net.connect');
    }
    if (previewIsolation && host && !local.has(normalizedHost)) {
      process.nextTick(() => this.destroy(Object.assign(
        new Error('Offline preview: external TCP denied'),
        { code: 'ENETUNREACH' },
      )));
      return this;
    }
    return connect.apply(this, args);
  };
}

const root = process.env.PLAYWRIGHT_PACKAGE_ROOT;
if (previewIsolation && root && existsSync(resolve(root, 'node_modules/playwright'))) {
  const pw = createRequire(resolve(root, 'package.json'))('playwright');
  for (const engine of [pw.chromium, pw.firefox, pw.webkit]) {
    const launch = engine.launch.bind(engine);
    engine.launch = async (options = {}) => {
      const browser = await launch({
        ...options,
        proxy: { server: 'http://127.0.0.1:1', bypass: 'localhost,127.0.0.1' },
      });
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (settings = {}) => {
        const context = await newContext({ ...settings, serviceWorkers: 'block' });
        await context.route('**/*', route => {
          const url = new URL(route.request().url());
          if (url.hostname.toLowerCase().replace(/\.$/, '') === PRODUCTION_SUPABASE_HOST) {
            failProductionSupabaseAccess('playwright-route');
          }
          return local.has(url.hostname) ? route.continue() : route.abort();
        });
        return context;
      };
      return browser;
    };
  }
}
