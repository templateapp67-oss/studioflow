import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync('public/dograh-widget-loader.js', 'utf8');

class FixedDate extends Date {
  constructor(...args) {
    super(...(args.length ? args : ['2026-12-23T19:00:00.000Z']));
  }
}

function executeLoader({ hostname, existingWidget = false, href, authKeys = [], sessionKeys = [], storageBlocked = false, tenantStorefront = false, publishedSlug = 'my-salon' } = {}) {
  const appended = [];
  const created = [];
  const location = new URL(href || `https://${hostname || 'nexorasalon.online'}/#temporary-secret`);
  const document = {
    getElementById(id) {
      if (id === 'nexora-published-site-data' && tenantStorefront) return {textContent:JSON.stringify({slug:publishedSlug})};
      return id === 'dograh-widget' && existingWidget ? { id } : null;
    },
    querySelector(selector) {
      assert.equal(selector, 'meta[name="nexora-public-tenant-storefront"][content="true"]');
      return tenantStorefront ? { content: 'true' } : null;
    },
    createElement(tag) {
      const element = {
        tagName: tag.toUpperCase(),
        attributes: {},
        style: {},
        setAttribute(name, value) {
          this.attributes[name] = value;
        },
        addEventListener(name, callback) { (this.listeners ||= {})[name] = callback; },
        appendChild(child) {
          (this.children ||= []).push(child);
        },
      };
      created.push(element);
      return element;
    },
    head: {
      appendChild(script) {
        appended.push(script);
      },
    },
    body: {
      appendChild(element) {
        appended.push(element);
      },
    },
  };
  const storage = keys => ({ length: keys.length, key: index => keys[index] });
  const window = { location, localStorage: storage(authKeys), sessionStorage: storage(sessionKeys), setTimeout() { return 1; } };
  if (storageBlocked) Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } });
  const context = {
    window,
    document,
    Date: FixedDate,
    Intl,
    JSON,
    URLSearchParams,
  };
  vm.runInNewContext(source, context, { filename: 'dograh-widget-loader.js' });
  return { appended, created, window };
}

{
  const { appended, created } = executeLoader({ hostname: 'NEXORASALON.ONLINE' });
  const scripts = created.filter(element => element.id === 'dograh-widget');
  assert.equal(scripts.length, 1, 'the canonical host creates exactly one Dograh script');
  const script = scripts[0];
  assert.equal(script.id, 'dograh-widget');
  const planButton = created.find(element => element.id === 'nexora-plan-assistant-button');
  assert.ok(planButton, 'the dedicated Hindi plan-assistant button is rendered on eligible public pages');
  assert.equal(planButton.type, 'button');
  assert.equal(planButton.disabled, true, 'the custom button waits until the Dograh API is ready');
  assert.match(planButton.textContent, /प्लान जानें/);
  const disclosure = created.find(element => element.id === 'nexora-dograh-disclosure');
  assert.ok(disclosure, 'the widget disclosure is rendered beside the launcher');
  assert.match(disclosure.children[0].textContent, /25% advance.*Confirmation follows verified payment/, 'disclosure states the real secure checkout boundary');
  assert.equal(created.find(element => element.id === 'nexora-ai-book-appointment').attributes.href, '/customer-app?tab=explore&voice_booking=1', 'marketing page opens the real directory');
  assert.equal(script.async, true);
  const widgetUrl = new URL(script.src);
  assert.equal(widgetUrl.origin, 'https://app.dograh.com');
  assert.equal(widgetUrl.pathname, '/embed/dograh-widget.js');
  assert.ok(widgetUrl.searchParams.get('token')?.startsWith('emb_'), 'the public embed token is present without printing it');
  assert.equal(widgetUrl.searchParams.get('environment'), 'production');
  assert.equal(widgetUrl.searchParams.get('apiEndpoint'), 'https://api.dograh.com');

  const context = JSON.parse(script.attributes['data-dograh-context']);
  assert.equal(context.page_url, 'https://nexorasalon.online/', 'private query and fragment data must not be sent to Dograh');
  assert.equal(context.today, '2026-12-24', 'the agent receives the India-local date, including the UTC day-boundary case');
  assert.ok(!JSON.stringify(context).includes('private@example.invalid'));
  assert.ok(!JSON.stringify(context).includes('temporary-secret'));
}

{
  const { appended, created } = executeLoader({ hostname: 'preview.nexorasalon.vercel.app' });
  assert.equal(created.filter(element => element.id === 'dograh-widget').length, 0, 'preview hosts must not create the Dograh script');
}

{
  const { appended, created } = executeLoader({ hostname: 'nexorasalon.online.evil.example' });
  assert.equal(created.filter(element => element.id === 'dograh-widget').length, 0, 'hostname suffix lookalikes must not load the widget');
}

{
  const { appended, created } = executeLoader({ hostname: 'nexorasalon.online', existingWidget: true });
  assert.equal(created.filter(element => element.id === 'dograh-widget').length, 0, 'an existing Dograh script must prevent duplicate injection');
}

{
  const { created, window } = executeLoader({ href: 'https://nexorasalon.online/pricing' });
  const script = created.find(element => element.id === 'dograh-widget');
  const button = created.find(element => element.id === 'nexora-plan-assistant-button');
  let statusListener;
  let starts = 0;
  let ends = 0;
  window.DograhWidget = {
    onStatusChange(callback) { statusListener = callback; },
    onError() {},
    start() { starts += 1; },
    end() { ends += 1; },
  };
  script.listeners.load();
  assert.equal(button.disabled, false, 'button enables after Dograh API is ready');
  button.listeners.click();
  assert.equal(starts, 1, 'first click starts the voice assistant');
  statusListener('connecting');
  button.listeners.click();
  assert.equal(ends, 1, 'click while connecting ends the voice session');
  statusListener('connected');
  button.listeners.click();
  assert.equal(ends, 2, 'click while connected ends the voice session');
  statusListener('failed');
  button.listeners.click();
  assert.equal(starts, 2, 'click after failure retries the voice session');
}

for (const path of [
  '/pricing',
  '/salon-os',
  '/about',
  '/salon-onboarding',
  '/salon-growth',
  '/partner-rewards',
  '/growth-partner-rewards',
  '/privacy',
]) {
  const { created } = executeLoader({ href: `https://nexorasalon.online${path}` });
  assert.equal(created.filter(element => element.id === 'dograh-widget').length, 1, `public marketing route ${path} must include the website assistant`);
  assert.ok(created.some(element => element.id === 'nexora-plan-assistant-button'), `public marketing route ${path} must show the dedicated assistant button`);
}

for (const href of [
  'https://nexorasalon.online/#access_token=private',
  'https://nexorasalon.online/#error=private',
  'https://nexorasalon.online/?owner=1',
  'https://nexorasalon.online/?site=private',
  'https://nexorasalon.online/?app=customer',
  'https://nexorasalon.online/owner',
  'http://nexorasalon.online/',
]) {
  assert.equal(executeLoader({ href }).created.filter(element => element.id === 'dograh-widget').length, 0, 'private or non-public document must not load Dograh');
}

for (const href of [
  'https://nexorasalon.online/?utm_source=google&utm_campaign=winter',
  'https://nexorasalon.online/?ref=partner-123',
]) {
  assert.equal(executeLoader({ href }).created.filter(element => element.id === 'dograh-widget').length, 1, 'public campaign and referral URLs must retain the widget');
}

for (const options of [
  { authKeys: ['studioflow_supabase_session'] },
  { authKeys: ['sb-example-auth-token.0'] },
  { sessionKeys: ['studioflow_supabase_session-code-verifier'] },
  { storageBlocked: true },
]) {
  assert.equal(executeLoader(options).created.filter(element => element.id === 'dograh-widget').length, 0, 'auth state or unknown storage must prevent Dograh');
}

{
  const { created } = executeLoader({ href: 'https://nexorasalon.online/my-salon', tenantStorefront: true });
  assert.equal(created.filter(element => element.id === 'dograh-widget').length, 1, 'published tenant SSR marker enables the widget on a public salon page');
  assert.equal(created.find(element => element.id === 'nexora-ai-book-appointment').attributes.href, '/customer-app?site=my-salon&voice_booking=1', 'published salon opens its own secure booking checkout');
}
{
  const { created } = executeLoader({ href: 'https://nexorasalon.online/customer-app?tab=bookings', tenantStorefront: true });
  assert.equal(created.filter(element => element.id === 'dograh-widget').length, 0, 'customer routes remain excluded even if a marker is present');
}
{
  const { created } = executeLoader({ href: 'https://nexorasalon.online/my-salon', tenantStorefront: true, publishedSlug: 'https://evil.example' });
  assert.equal(created.find(element => element.id === 'nexora-ai-book-appointment').attributes.href, '/customer-app?tab=explore&voice_booking=1', 'invalid SSR slug cannot redirect off-site');
}
console.log('PASS: Dograh loader is canonical-host-only, public-tenant-scoped, idempotent, preview-isolated and does not forward URL query or fragment data.');
