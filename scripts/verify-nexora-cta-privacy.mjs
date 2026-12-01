import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = (await build({
  entryPoints: ['src/lib/nexoraFunnelTracking.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
})).outputFiles[0].text;
const url = 'data:text/javascript;base64,' + Buffer.from(bundle).toString('base64');
const dataLayer = [];
const emitted = [];
globalThis.CustomEvent = class CustomEvent {
  constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
};
globalThis.window = {
  dataLayer,
  gtag: (_command, name, payload) => emitted.push({ name, payload }),
  dispatchEvent: (event) => { emitted.push({ name: event.type, payload: event.detail }); return true; },
};
const { trackNexoraFunnel } = await import(url);

trackNexoraFunnel('cta_click', {
  cta_id: 'explore_16_templates',
  placement: 'homepage_hero',
  destination: '/tenant-specific-route',
});
assert.equal(emitted.length, 2);
assert.equal(emitted[0].payload.cta_id, 'explore_16_templates');
assert.equal(emitted[0].payload.placement, 'homepage_hero');
assert.equal(emitted[0].payload.destination, undefined, 'dynamic route strings never enter analytics');

globalThis.window.gtag = undefined;
trackNexoraFunnel('cta_click', {
  cta_id: 'preview_salon_template',
  placement: 'template_library',
});
assert.equal(dataLayer.length, 1);
assert.equal(dataLayer[0].cta_id, 'preview_salon_template');
assert.equal(dataLayer[0].placement, 'template_library');

console.log('PASS: approved homepage CTA identifiers and placements are retained; dynamic destinations are excluded.');
