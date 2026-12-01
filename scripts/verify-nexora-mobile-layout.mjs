import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const landingCss = readFileSync('src/components/nexora-landing/nexoraLanding.css', 'utf8');
const homepageCss = readFileSync('src/components/publicHomepage.css', 'utf8');
const storefrontCss = readFileSync('src/components/storefrontMobile.css', 'utf8');
const actionBar = readFileSync('src/components/nexora-landing/sections/MobileActionBar.tsx', 'utf8');
const bookingModal = readFileSync('src/components/BookingModal.tsx', 'utf8');
const pricingDialog = readFileSync('src/components/nexora-landing/sections/PlanSummaryDialog.tsx', 'utf8');
const selectionDialog = readFileSync('src/components/nexora-pricing/sections/SelectionDialog.tsx', 'utf8');

assert.match(landingCss, /\.sl-page\s*\{[^}]*overflow-x:\s*clip/s, 'SalonOS root clips horizontal overflow');
assert.match(homepageCss, /\.public-homepage\s*\{[^}]*overflow-x:\s*clip/s, 'public homepage root clips horizontal overflow');
assert.match(storefrontCss, /\.sf-page\s*\{[^}]*overflow-x:\s*clip/s, 'published storefront root clips horizontal overflow');

for (const [name, css] of [['SalonOS', landingCss], ['public homepage', homepageCss], ['storefront', storefrontCss]]) {
  assert.match(css, /overscroll-behavior-inline:\s*contain/, `${name} horizontal rails contain inline overscroll`);
}
assert.match(landingCss, /\.sl-mobile-bar \.sl-btn\s*\{[^}]*min-height:\s*48px/s, 'the sticky action exceeds the 44px minimum touch target');
assert.match(landingCss, /env\(safe-area-inset-bottom/, 'the sticky action includes bottom safe-area padding');
assert.match(landingCss, /\.sl-page input[^}]*min-height:\s*44px/s, 'SalonOS form inputs retain minimum touch height');
assert.match(homepageCss, /\.nx-home-btn[\s\S]{0,500}min-height:\s*var\(--nx-action-height\)/, 'homepage buttons use the 44px token');
assert.match(storefrontCss, /\.sf-page \.sf-button,/, 'storefront styles the primary action as a touch target');
assert.match(storefrontCss, /min-height:\s*44px/, 'storefront controls meet the minimum touch height');

assert.match(actionBar, /window\.visualViewport/, 'sticky-bar keyboard logic observes the visual viewport');
assert.match(actionBar, /baselineHeightRef/, 'keyboard detection compares against the pre-keyboard viewport baseline');
assert.match(actionBar, /MutationObserver/, 'sticky bar responds when a modal is opened or removed');
assert.match(actionBar, /\[aria-modal="true"\]/, 'sticky bar hides while any modal is open');
assert.match(actionBar, /hidden=\{!visible \|\| keyboardOpen\}/, 'sticky bar stays hidden while the keyboard or modal is present');
assert.match(bookingModal, /visualViewport\?\.addEventListener\('resize'/, 'booking modal sizes against visual viewport changes');
assert.match(bookingModal, /--booking-viewport-height/, 'booking dialog uses visual viewport height instead of fixed 100vh');
assert.match(pricingDialog, /aria-modal="true"/, 'pricing summary is an accessible modal');
assert.match(selectionDialog, /aria-modal="true"/, 'plan selection is an accessible modal');

const browserAudit = readFileSync('scripts/verify-nexora-responsive-browser.mjs', 'utf8');
assert.ok(browserAudit.includes('for (const width of [390, 375, 360, 320])'), 'the real-browser no-script audit includes each requested 360/375/390px width');
assert.ok(browserAudit.includes('width: 360, height: 780'), 'the JavaScript-enabled responsive audit measures the 360px viewport');
assert.match(landingCss, /@media\s*\(max-width:\s*390px\)/, 'SalonOS has an explicit 360/375/390px breakpoint');
assert.match(homepageCss, /@media\s*\(max-width:\s*390px\)/, 'homepage has an explicit narrow-device breakpoint');
assert.match(storefrontCss, /@media\s*\(max-width:\s*390px\)/, 'storefront has an explicit narrow-device breakpoint');

console.log('PASS: mobile static layout guards cover the 390px breakpoint and the browser suite measures 360px, 375px and 390px, root overflow clipping, inline overscroll containment, 44px+ controls, safe-area spacing, visual-viewport keyboard detection and sticky-bar suppression under modals.');
