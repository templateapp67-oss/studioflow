import assert from 'node:assert/strict';
import { build } from 'esbuild';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

const result = await build({
  entryPoints: ['src/components/nexora-landing/NexoraVoiceBookingInfo.tsx'],
  bundle: true, platform: 'node', format: 'cjs', packages: 'external', jsx: 'automatic', write: false,
});
const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);
const mod = { exports: {} };
new Function('require', 'module', 'exports', result.outputFiles[0].text)(require, mod, mod.exports);
const events = [];
let choice = 'accepted';
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.window = {
  location: { hostname: 'nexorasalon.online', pathname: '/salon-os' },
  localStorage: { getItem: () => choice },
  dataLayer: events,
};
let active;
globalThis.IntersectionObserver = class {
  constructor(cb) { this.callback = cb; }
  observe(node) { assert.equal(node.id, 'ai-voice-booking'); active = this; }
  disconnect() { active = null; }
};
for (choice of ['accepted', 'rejected']) {
  events.length = 0;
  let tree;
  await act(async () => {
    tree = renderer.create(React.createElement(mod.exports.NexoraVoiceBookingInfo), {
      createNodeMock: element => ({ id: element.props.id }),
    });
  });
  active.callback([{ isIntersecting: false }]);
  assert.equal(events.length, 0);
  active.callback([{ isIntersecting: true }]);
  assert.equal(active, null);
  assert.deepEqual(events.map(e => e.event), choice === 'accepted' ? ['voice_booking_page_view'] : []);
  await act(async () => tree.unmount());
}
console.log('PASS: voice section visibility, one view after consent, no view after rejection.');
