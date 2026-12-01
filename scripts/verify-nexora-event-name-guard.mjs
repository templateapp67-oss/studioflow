import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = (await build({
  entryPoints: ['src/lib/nexoraFunnelTracking.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
})).outputFiles[0].text;
const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(bundle).toString('base64');
const emitted = [];
globalThis.CustomEvent = class CustomEvent {
  constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
};
globalThis.window = {
  dataLayer: [],
  gtag: (_command, name, payload) => emitted.push({ name, payload }),
  dispatchEvent: (event) => { emitted.push({ name: event.type, payload: event.detail }); return true; },
};
const { trackNexoraFunnel } = await import(moduleUrl);
trackNexoraFunnel('form_submission', { form_type: 'account_signup', auth_method: 'email' });
assert.equal(emitted.length, 2);
const expectedCount = emitted.length;
trackNexoraFunnel('invalid' + '_event_name', { form_type: 'account_signup' });
assert.equal(emitted.length, expectedCount, 'an unknown event name is rejected before reaching analytics sinks');
console.log('PASS: unknown runtime funnel event names are rejected.');
