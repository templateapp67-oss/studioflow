import assert from 'node:assert/strict';
import { build } from 'esbuild';

// Exercise the actual production helper against fake browser analytics sinks.
const bundle = (await build({
  entryPoints: ['src/lib/nexoraFunnelTracking.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
})).outputFiles[0].text;
const url = 'data:text/javascript;base64,' + Buffer.from(bundle).toString('base64');
const events = [];
const dataLayer = [];
const fakeWindow = {
  location: { pathname: '/salon-os/alice?email=alice@example.com' },
  dataLayer,
  gtag: (_command, name, payload) => events.push({ name, payload }),
  dispatchEvent: (event) => { events.push({ name: event.type, payload: event.detail }); return true; },
};
globalThis.window = fakeWindow;
globalThis.CustomEvent = class CustomEvent {
  constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
};
const { trackNexoraFunnel } = await import(url);

trackNexoraFunnel('form_submission', {
  form_type: 'account_signup',
  auth_method: 'email',
  plan_id: 'grow',
  email: 'alice@example.com',
  full_name: 'Alice Example',
  phone: '+919999999999',
  password: 'P@ssword-123',
  access_token: 'eyJ-secret',
  refresh_token: 'refresh-secret',
  verification_code: '123456',
  field: 'alice@example.com',
  page_path: '/salon/alice',
  arbitrary_free_text: 'sensitive text',
});
assert.equal(events.length, 2, 'gtag and local CustomEvent receive one event each');
const payloads = events.map(event => event.payload);
const serialized = JSON.stringify(payloads);
for (const secret of ['alice@example.com', 'Alice Example', '+919999999999', 'P@ssword-123', 'eyJ-secret', 'refresh-secret', '123456', 'sensitive text', '/salon/alice']) {
  assert.ok(!serialized.includes(secret), `analytics must not contain ${secret}`);
}
for (const key of ['email', 'full_name', 'phone', 'password', 'access_token', 'refresh_token', 'verification_code', 'page_path', 'arbitrary_free_text']) {
  assert.ok(!Object.hasOwn(payloads[0], key), `unapproved analytics key ${key} is dropped`);
}
assert.equal(payloads[0].form_type, 'account_signup');
assert.equal(payloads[0].auth_method, 'email');
assert.equal(payloads[0].plan_id, 'grow');
assert.equal(payloads[0].event_name, 'form_submission');

events.length = 0;
fakeWindow.gtag = undefined;
trackNexoraFunnel('booking_submission', {
  booking_surface: 'published_salon_website',
  service_count: 2,
  payment_method: 'online',
  service_name: 'Sensitive custom service',
  customer_id: 'customer-secret',
  amount: 999999,
});
assert.equal(dataLayer.length, 1, 'GTM dataLayer receives one event');
assert.equal(dataLayer[0].service_count, 2);
assert.equal(dataLayer[0].payment_method, 'online');
assert.ok(!JSON.stringify(dataLayer).includes('Sensitive custom service'));
assert.ok(!JSON.stringify(dataLayer).includes('customer-secret'));
assert.ok(!Object.hasOwn(dataLayer[0], 'amount'));

console.log('PASS NEXORA funnel analytics allowlist drops PII, free text, tokens, URL paths and unapproved fields from gtag, GTM and CustomEvent payloads.');
