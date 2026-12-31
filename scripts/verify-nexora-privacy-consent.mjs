import assert from 'node:assert/strict';
import {
  NEXORA_ANALYTICS_CONSENT_STORAGE_KEY,
  applyNexoraAnalyticsConsent,
  hasNexoraAnalyticsConsent,
  readNexoraAnalyticsConsent,
  saveNexoraAnalyticsConsent,
} from '../src/lib/nexoraPrivacyConsent.ts';
import { trackNexoraFunnel, trackNexoraMarketingEvent } from '../src/lib/nexoraFunnelTracking.ts';

const storage = new Map();
const appendedScripts = [];
const current = {
  location: { hostname: 'nexorasalon.online', pathname: '/' },
  dataLayer: [],
  dispatched: [],
  localStorage: {
    getItem: (key) => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => storage.set(key, String(value)),
  },
  dispatchEvent: (event) => { current.dispatched.push(event); return true; },
};
const fakeDocument = {
  head: { appendChild: (node) => { appendedScripts.push(node); return node; } },
  createElement: (tag) => ({ tagName: tag.toUpperCase(), id: '', src: '', async: false }),
  getElementById: (id) => appendedScripts.find((node) => node.id === id) ?? null,
};
globalThis.window = current;
globalThis.document = fakeDocument;
globalThis.CustomEvent = class CustomEvent {
  constructor(type, options = {}) { this.type = type; this.detail = options.detail; }
};

assert.equal(readNexoraAnalyticsConsent(), null, 'new visitors have no analytics consent');
assert.equal(hasNexoraAnalyticsConsent(), false, 'analytics is denied by default');
assert.equal(appendedScripts.length, 0, 'Clarity is not loaded before a choice');
trackNexoraMarketingEvent('homepage_cta_click', { placement: 'hero', email: 'private@example.com', phone: '+911234567890', booking_reference: 'private-ref' });
assert.equal(current.dataLayer.length, 0, 'marketing events are not sent before consent');
assert.equal(current.dispatched.length, 0, 'local analytics events are not emitted before consent');

saveNexoraAnalyticsConsent('accepted');
assert.equal(storage.get(NEXORA_ANALYTICS_CONSENT_STORAGE_KEY), 'accepted');
assert.equal(hasNexoraAnalyticsConsent(), true);
assert.equal(appendedScripts.length, 1, 'acceptance loads the first-party Clarity loader once');
assert.equal(appendedScripts[0].src, '/clarity.js');
trackNexoraMarketingEvent('homepage_cta_click', { placement: 'hero', plan_id: 'standard', email: 'private@example.com', phone: '+911234567890', booking_reference: 'private-ref', private_notes: 'sensitive' });
const acceptedEvent = current.dataLayer.at(-1);
assert.equal(acceptedEvent.event, 'homepage_cta_click');
assert.equal(acceptedEvent.placement, 'hero');
assert.equal(acceptedEvent.plan_id, 'standard');
assert.equal('email' in acceptedEvent, false, 'email is removed from the analytics event');
assert.equal('phone' in acceptedEvent, false, 'phone is removed from the analytics event');
assert.equal('booking_reference' in acceptedEvent, false, 'booking references are removed from the analytics event');
assert.equal('private_notes' in acceptedEvent, false, 'free-form private notes are removed from the analytics event');
const afterAcceptedEventCount = current.dataLayer.length;
const analyticsDispatches = () => current.dispatched.filter(event => event.type === 'nexora:marketing' || event.type === 'nexora:funnel');
const afterAcceptedDispatchCount = analyticsDispatches().length;
assert.equal(afterAcceptedDispatchCount, 1, 'the local marketing event is emitted after consent');
assert.equal(analyticsDispatches()[0].type, 'nexora:marketing');
assert.ok(current.dispatched.some(event => event.type === 'nexora:privacy-consent-changed'), 'consent notification is distinct from analytics');
assert.ok(current.clarity?.q?.some((args) =>
  args[0] === 'consentv2' && args[1]?.analytics_Storage === 'granted' && args[1]?.ad_Storage === 'denied',
), 'acceptance grants analytics storage but never grants ad storage');

saveNexoraAnalyticsConsent('accepted');
assert.equal(appendedScripts.length, 1, 'repeated acceptance does not add duplicate Clarity loaders');

saveNexoraAnalyticsConsent('rejected');
assert.equal(storage.get(NEXORA_ANALYTICS_CONSENT_STORAGE_KEY), 'rejected');
assert.equal(hasNexoraAnalyticsConsent(), false);
trackNexoraFunnel('form_completion', { form_id: 'demo', completion_state: 'accepted', email: 'private@example.com' });
assert.equal(current.dataLayer.length, afterAcceptedEventCount, 'funnel network events stop after consent is withdrawn');
assert.equal(analyticsDispatches().length, afterAcceptedDispatchCount, 'local funnel events stop after consent is withdrawn');
assert.ok(current.clarity.q.some((args) =>
  args[0] === 'consentv2' && args[1]?.analytics_Storage === 'denied',
), 'withdrawal sends the Consent V2 denial');
assert.ok(!current.clarity.q.some((args) => args[0] === 'consent'),
  'the deprecated Clarity Consent v1 API is not used');

// Clearing persisted data must not resurrect the previous in-memory grant.
saveNexoraAnalyticsConsent('accepted');
storage.delete(NEXORA_ANALYTICS_CONSENT_STORAGE_KEY);
assert.equal(readNexoraAnalyticsConsent(), null, 'cleared settings require a new choice');
assert.equal(hasNexoraAnalyticsConsent(), false);

// Some browsers allow reads but block writes. A rejected preference must not be
// replaced with an earlier persisted acceptance when analytics is checked.
saveNexoraAnalyticsConsent('accepted');
const writeStorage = current.localStorage.setItem;
current.localStorage.setItem = () => { throw new Error('storage blocked'); };
saveNexoraAnalyticsConsent('rejected');
assert.equal(storage.get(NEXORA_ANALYTICS_CONSENT_STORAGE_KEY), 'accepted');
assert.equal(readNexoraAnalyticsConsent(), 'rejected');
assert.equal(hasNexoraAnalyticsConsent(), false, 'session withdrawal overrides stale stored acceptance');
current.localStorage.setItem = writeStorage;
saveNexoraAnalyticsConsent('rejected');

const previewScripts = [];
const previewWindow = {
  location: { hostname: 'studioflow-preview.example' },
  localStorage: { getItem: () => null, setItem: () => undefined },
  dispatchEvent: () => true,
};
globalThis.window = previewWindow;
globalThis.document = {
  head: { appendChild: (node) => { previewScripts.push(node); return node; } },
  createElement: (tag) => ({ tagName: tag.toUpperCase(), id: '', src: '', async: false }),
  getElementById: () => null,
};
saveNexoraAnalyticsConsent('accepted');
assert.equal(previewScripts.length, 0, 'preview hosts never load the production Clarity tag');
assert.equal(hasNexoraAnalyticsConsent(), false, 'preview hosts cannot send analytics even after a local Accept choice');

console.log('PASS: consent starts denied, Clarity loads only after acceptance, revocation is signalled and preview hosts do not load Clarity.');
