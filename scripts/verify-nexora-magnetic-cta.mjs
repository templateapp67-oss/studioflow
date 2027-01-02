import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(path, 'utf8');
const [wrapper, css, homepage, hero, finalCta, pricing, browser] = await Promise.all([
  read('src/components/nexora-landing/NexoraMagneticWrap.tsx'),
  read('src/components/nexora-landing/nexoraMagneticWrap.css'),
  read('src/components/PublicHomepage.tsx'),
  read('src/components/nexora-landing/sections/HeroSection.tsx'),
  read('src/components/nexora-landing/sections/FinalCtaSection.tsx'),
  read('src/components/nexora-landing/sections/PricingPlansSection.tsx'),
  read('scripts/verify-nexora-interaction-responsiveness.mjs'),
]);

assert.ok(wrapper.includes('event.pointerType !== \'mouse\''), 'only mouse pointers can move a CTA');
assert.ok(wrapper.includes('event.buttons !== 0'), 'dragging/click-held pointer movement resets the effect');
assert.ok(wrapper.includes('navigator.maxTouchPoints > 0'), 'touch-capable devices disable magnetic movement');
assert.ok(wrapper.includes('(hover: hover) and (pointer: fine)'), 'the effect requires a fine hover pointer');
assert.ok(wrapper.includes('(prefers-reduced-motion: reduce)'), 'reduced-motion is checked before enabling the effect');
assert.ok(wrapper.includes("finePointer?.addEventListener?.('change', onMotionPreferenceChange)"), 'live pointer capability changes are observed after mount');
assert.ok(wrapper.includes('Math.min(10, Math.max(0, maxOffset))'), 'maximum offset is capped at 10px');
assert.ok(wrapper.includes('Math.min(40, Math.max(0, activationRadius))'), 'activation hotspot is bounded');
assert.ok(wrapper.includes('requestAnimationFrame(applyPending)'), 'pointer updates are coalesced into one animation frame');
for (const listener of ['pointermove', 'pointerdown', 'scroll', 'resize']) {
  assert.ok(wrapper.includes(`addEventListener('${listener}'`), `the effect listens for ${listener}`);
  assert.ok(wrapper.includes(`removeEventListener('${listener}'`), `the effect cleans up ${listener}`);
}
assert.ok(wrapper.includes('removeEventListener(\'scroll\', onScroll, true)'), 'capture-phase scroll listener is removed with matching options');
assert.ok(wrapper.includes('removeProperty(\'--nx-magnetic-x\')') && wrapper.includes('removeProperty(\'--nx-magnetic-y\')'),
  'unmount cleans inline transform variables');
assert.ok(css.includes('transition: transform 190ms cubic-bezier'), 'return movement uses a smooth CSS transition');
assert.ok(css.includes('scale(1.012)'), 'the active CTA uses only subtle scale feedback');
assert.ok(css.includes('@media (hover: none), (pointer: coarse), (prefers-reduced-motion: reduce)'),
  'touch/coarse pointer and reduced motion CSS suppress movement');

for (const [source, name, target] of [
  [homepage, 'homepage-explore-templates', 'homepage Explore 16 Templates'],
  [homepage, 'homepage-create-website', 'homepage Create My Salon Website'],
  [hero, 'salonos-hero-create-website', 'product hero conversion CTA'],
  [finalCta, 'salonos-final-create-website', 'product closing conversion CTA'],
]) {
  assert.ok(source.includes(`target="${name}"`), `${target} opts in to the selected effect`);
}
assert.ok(pricing.includes('target={`pricing-plan-${plan.id}`} block'),
  'each existing pricing plan selection button is selectively magnetic');
assert.ok(homepage.includes('href={PRIMARY_CTA_HREF}') && homepage.includes('href={signupHref}'),
  'homepage destinations stay bound to the original CTA variables');
assert.ok(hero.includes('href={primaryHref ?? cta.signup}'), 'product hero keeps its original signup destination');
assert.ok(finalCta.includes('href={cta.signup}'), 'product closing CTA keeps its original signup destination');
const landingStyles = await read('src/components/nexora-landing/nexoraLanding.css');
assert.ok(landingStyles.includes('.sl-hero__actions > .nx-magnetic-wrap') && landingStyles.includes('.sl-final__actions > .nx-magnetic-wrap > .nx-star-border-wrap'), 'mobile hero and final conversion CTAs retain their original full-width layout');
assert.ok(pricing.includes('onClick={() => onSelect(plan)}'), 'pricing buttons keep their original plan-selection handler');
assert.ok(browser.includes('configured 8px bound') && browser.includes('touch navigation does not enable magnetic movement')
  && browser.includes('reduced motion prevents magnetic pointer movement'),
  'browser audit covers mouse, bounds, reduced-motion and touch behaviour');

console.log('PASS: selective NEXORA magnetic targets, mouse/touch/reduced-motion guards, bounded offsets, cleanup, and unchanged CTA destinations/handlers.');
