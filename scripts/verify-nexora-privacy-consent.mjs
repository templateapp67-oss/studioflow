import assert from 'node:assert/strict';
import {
  NEXORA_ANALYTICS_CONSENT_STORAGE_KEY,
  applyNexoraAnalyticsConsent,
  hasNexoraAnalyticsConsent,
  readNexoraAnalyticsConsent,
  saveNexoraAnalyticsConsent,
} from '../src/lib/nexoraPrivacyConsent.ts';

const storage = new Map();
const appendedScripts = [];
const current = {
  location: { hostname: 'nexorasalon.online' },
  localStorage: {
    getItem: (key) => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => storage.set(key, String(value)),
  },
  dispatchEvent: () => true,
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

saveNexoraAnalyticsConsent('accepted');
assert.equal(storage.get(NEXORA_ANALYTICS_CONSENT_STORAGE_KEY), 'accepted');
assert.equal(hasNexoraAnalyticsConsent(), true);
assert.equal(appendedScripts.length, 1, 'acceptance loads the first-party Clarity loader once');
assert.equal(appendedScripts[0].src, '/clarity.js');
assert.ok(current.clarity?.q?.some((args) =>
  args[0] === 'consentv2' && args[1]?.analytics_Storage === 'granted' && args[1]?.ad_Storage === 'denied',
), 'acceptance grants analytics storage but never grants ad storage');

saveNexoraAnalyticsConsent('accepted');
assert.equal(appendedScripts.length, 1, 'repeated acceptance does not add duplicate Clarity loaders');

saveNexoraAnalyticsConsent('rejected');
assert.equal(storage.get(NEXORA_ANALYTICS_CONSENT_STORAGE_KEY), 'rejected');
assert.equal(hasNexoraAnalyticsConsent(), false);
assert.ok(current.clarity.q.some((args) =>
  args[0] === 'consentv2' && args[1]?.analytics_Storage === 'denied',
), 'withdrawal sends the Consent V2 denial');
assert.ok(current.clarity.q.some((args) => args[0] === 'consent' && args[1] === false),
  'withdrawal sends the Clarity cookie-revocation command');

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
applyNexoraAnalyticsConsent('accepted');
assert.equal(previewScripts.length, 0, 'preview hosts never load the production Clarity tag');

console.log('PASS: consent starts denied, Clarity loads only after acceptance, revocation is signalled and preview hosts do not load Clarity.');
