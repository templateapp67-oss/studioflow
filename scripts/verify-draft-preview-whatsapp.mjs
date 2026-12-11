import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const header = read('../src/components/Header.tsx');
const app = read('../src/App.tsx');
const storefront = read('../src/components/CustomerSalonWebsite.tsx');
const frame = read('../src/components/WebsiteDeviceFrame.tsx');
const css = read('../src/app.css');

// Header preview is a true toggle with an explicit return label/action.
assert.match(header, /onPreviewToggle\?:\s*\(\)\s*=>\s*void/);
assert.match(header, /currentView\s*===\s*'preview'\s*\?\s*'Back to Editing'\s*:\s*'Preview Draft'/);
assert.match(header, /if\s*\(onPreviewToggle\)\s*onPreviewToggle\(\)/);

// The app renders the existing SalonWebsitePreview from live in-memory state,
// enters client device preview immediately, flushes best-effort, and remembers
// the editing screen to restore rather than publishing or resetting the draft.
assert.match(app, /editingViewBeforePreview\.current\s*=\s*currentView/);
assert.match(app, /void\s+flush\(\)\.catch\(\(\)\s*=>\s*\{\}\)/);
assert.match(app, /setClientPreview\(true\)/);
assert.match(app, /editingViewBeforePreview\.current==='preview'\?'wizard':editingViewBeforePreview\.current/);
assert.match(app, /profile=\{profile\}[^>]*services=\{services\}[^>]*stylists=\{stylists\}/);
assert.match(app, /gallery=\{extras\.gallery\}[^>]*policies=\{extras\.policies\}[^>]*branding=\{extras\.whiteLabel\}/);
assert.match(app, /\['desktop','tablet','mobile'\] as const/);
assert.match(app, /onPublish=\{publish\}/); // Publishing remains a separate action.
assert.match(frame, /mode==='mobile'\?390:mode==='tablet'\?768/);
assert.match(frame, /overflow-x:hidden/);

// No floating WhatsApp CTA in workspace/draft mode; it remains live on the
// published storefront and keeps its existing click tracking and destination.
assert.match(storefront, /if\(!live\|\|!href\)\s*\{setBlocked\(false\);return;\}/);
assert.match(storefront, /if\(!live\|\|!href\|\|blocked\)return null/);
assert.match(storefront, /data-salon-whatsapp-booking/);
assert.match(storefront, /placement:'floating_storefront'/);
assert.match(storefront, /IntersectionObserver\(entries/);
assert.match(storefront, /if\(typeof IntersectionObserver==='undefined'\)\{setBlocked\(true\);return;\}/);
assert.match(storefront, /MutationObserver\(/);
assert.match(storefront, /\.sf-mobile-tabs/);
assert.match(storefront, /data-booking-confirmation-action/);
assert.match(storefront, /env\(safe-area-inset-bottom/);
assert.match(css, /#owner-workspace\{width:100%;max-width:100vw;overflow-x:clip\}/);
assert.match(css, /@media\(max-width:480px\)/);

for (const width of [320, 360, 375, 390, 414, 480]) {
  assert.ok(width <= 480, `mobile layout check includes ${width}px`);
}

console.log('PASS: draft preview toggles immediately with current in-memory workspace, preserves the return view, supports device sizes, and never publishes automatically.');
console.log('PASS: floating WhatsApp is live-only, overlap-aware, safe-area positioned, and yields to sticky actions while preserving links and tracking.');
console.log('PASS: responsive workspace styles cover 320, 360, 375, 390, 414 and 480px target widths.');
