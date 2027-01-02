// Preload only in isolated local preview jobs. Application routes can still
// supply fixtures, but missed requests must never reach a hosted service.
const net = require('node:net');
const { createRequire } = require('node:module');
const { resolve } = require('node:path');
const local = new Set(['127.0.0.1', '::1', '[::1]', 'localhost']);
// Check the logical fetch destination too: a localhost HTTP proxy can
// otherwise tunnel external requests without an external TCP peer.
if (typeof globalThis.fetch === 'function') {
  const originalFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async function (input, init) {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if ((url.protocol === 'http:' || url.protocol === 'https:') && !local.has(url.hostname)) {
      return Promise.reject(new TypeError('Offline preview: external fetch denied', {
        cause: Object.assign(new Error('Offline preview: external TCP denied'), { code: 'ENETUNREACH' })
      }));
    }
    return originalFetch(input, init);
  };
}
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const o = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof o === 'object' ? o.host : typeof args[1] === 'string' ? args[1] : null;
  if (host && !local.has(host)) {
    process.nextTick(() => this.destroy(Object.assign(new Error('Offline preview: external TCP denied'), {code: 'ENETUNREACH'})));
    return this;
  }
  return connect.apply(this, args);
};
const root = process.env.PLAYWRIGHT_PACKAGE_ROOT;
if (root && /verify-.*(browser|interaction-responsiveness)/.test(process.argv[1])) {
  const pw = createRequire(resolve(root, 'package.json'))('playwright');
  for (const engine of [pw.chromium, pw.firefox, pw.webkit]) {
    const launch = engine.launch.bind(engine);
    engine.launch = async (options = {}) => {
      // Fail closed even for popups, workers and requests outside page.route.
      const proxy = { server: 'http://127.0.0.1:1', bypass: 'localhost,127.0.0.1' };
      const browser = await launch({ ...options, proxy });
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (settings = {}) => {
        const context = await newContext({ ...settings, serviceWorkers: 'block' });
        await context.route('**/*', route => {
          const url = new URL(route.request().url());
          return local.has(url.hostname) ? route.continue() : route.abort();
        });
        return context;
      };
      return browser;
    };
  }
}
