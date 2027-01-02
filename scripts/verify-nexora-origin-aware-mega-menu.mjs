import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile('src/components/DeployPlatformHeaderLaneway.tsx', 'utf8');
const extract = (start, end) => {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, `source block exists: ${start}`);
  return source.slice(from, to);
};
const markup = extract('const MARKUP = String.raw`', '\n`\n\nexport default function DeployPlatformHeaderLaneway');
const css = extract('const CSS = String.raw`', '\n`\n\n/* static markup');
const mobileLogic = extract('/* ---------- accessible mobile navigation ---------- */', '/* ---------- tabs ---------- */');
const menuLogic = mobileLogic.slice(mobileLogic.indexOf('/* ---------- origin-aware desktop mega menu ---------- */'));
const desktopLinks = [
  ['Platform', '/salon-os#platform', 'platform'],
  ['Templates', '/#nexora-template-library', 'templates'],
  ['Booking &amp; POS', '/salon-os#platform', 'booking'],
  ['Pricing', '/pricing', null],
  ['Customer App', '/customer-app', null],
];
for (const [label, href, menuId] of desktopLinks) {
  assert.ok(markup.includes(`href="${href}"`), `${label} keeps its original destination`);
  if (menuId) {
    assert.ok(markup.includes(`data-mega-trigger="${menuId}"`), `${label} opens its own dropdown`);
    assert.ok(markup.includes(`data-mega-panel="${menuId}"`), `${label} has its own mega-menu panel`);
    assert.ok(markup.includes(`aria-controls="megaMenu" aria-expanded="false"`), `${label} exposes expanded and controlled state`);
  }
}
for (const href of ['/login', '/login?auth=signup']) {
  assert.ok(markup.includes(`href="${href}"`), `header preserves ${href}`);
}
assert.equal((markup.match(/id="megaMenu"/g) || []).length, 1, 'one shared menu surface prevents concurrent dropdowns');
assert.equal((markup.match(/data-mega-trigger=/g) || []).length, 3, 'exactly three desktop dropdown triggers are configured');
assert.equal((markup.match(/data-mega-panel=/g) || []).length, 3, 'each dropdown has one panel');
assert.match(css, /\.mega-menu\s*\{[^}]*position:\s*fixed/s, 'the menu is positioned independently from the header flow');
assert.match(css, /transform-origin:\s*var\(--mega-origin-x\)\s+var\(--mega-origin-y\)/, 'menu motion uses the clicked item as its origin');
assert.ok(css.includes('max-height: min(560px, calc(100vh - 24px))'), 'the menu has a viewport-height cap');
assert.ok(css.includes('@media (max-width: 1080px)') && css.includes('.hd-laneway .mega-menu { display: none !important; }'),
  'desktop position logic is disabled at the mobile drawer breakpoint');
assert.ok(mobileLogic.includes('window.innerWidth <= 1080'), 'mobile drawer logic matches the 1080px CSS breakpoint');
for (const eventName of ['pointerdown', 'focusin', 'keydown', 'resize', 'scroll']) {
  assert.ok(menuLogic.includes(`addEventListener('${eventName}'`), `mega-menu handles ${eventName}`);
}
assert.ok(menuLogic.includes('positionMegaMenu()') && menuLogic.includes('getBoundingClientRect()'),
  'the menu measures its trigger and panel at open, resize and scroll');
assert.ok(menuLogic.includes('const viewportHeight = window.innerHeight') && menuLogic.includes('const viewportWidth = window.innerWidth'), 'fixed menu bounds use the real browser viewport rather than the component-scoped document root');
assert.ok(menuLogic.includes('clearMegaCloseTimer') && menuLogic.includes('pointerenter'),
  'pointer travel between trigger and panel does not prematurely dismiss the menu');
assert.ok(menuLogic.includes('focusTarget') && menuLogic.includes("closeMegaMenu(true)"),
  'keyboard opening moves focus into the panel and Escape returns focus');
assert.ok(markup.includes('<nav class="mobile-menu" id="mobileMenu"') && markup.includes('aria-controls="mobileMenu" aria-expanded="false"'),
  'the existing mobile drawer remains the only mobile navigation');
console.log('PASS: NEXORA origin-aware menu structure, existing routes, responsive drawer contract, positioning, dismissal and accessibility hooks.');
