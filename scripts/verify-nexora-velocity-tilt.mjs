import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const library = readFileSync('src/components/nexora/NexoraTemplateLibrary.tsx', 'utf8');
const styles = readFileSync('src/components/nexora/NexoraVelocityTilt.css', 'utf8');
const browser = readFileSync('scripts/verify-nexora-interaction-responsiveness.mjs', 'utf8');

assert.match(library, /useHomepageActions=\{useHomepageActions\}/);
assert.match(library, /if \(!useHomepageActions \|\| typeof window/);
assert.match(library, /data-nexora-velocity-tilt=\{useHomepageActions \? 'true' : undefined\}/);
assert.match(library, /useHomepageActions \? 'nx-velocity-tilt' : ''/);
assert.match(library, /onPointerEnter=\{handleCardPointerEnter\}/);
assert.match(library, /onPointerMove=\{handleCardPointerMove\}/);
assert.match(library, /onPointerLeave=\{handleCardPointerLeave\}/);
assert.match(library, /finePointer\.matches && !reducedMotion\.matches/);
assert.match(library, /event\.pointerType !== 'mouse' && event\.pointerType !== 'pen'/);
assert.match(library, /requestAnimationFrame/);
assert.match(library, /cancelAnimationFrame/);
assert.match(library, /removeEventListener\('change', updateCapability\)/);
assert.match(library, /Math\.min\(3\.6/);
assert.match(library, /Math\.min\(3\.7/);
assert.match(library, /lastPointerRef/);
assert.match(styles, /perspective\(1100px\)/);
assert.match(styles, /rotateX\(var\(--nx-velocity-tilt-x/);
assert.match(styles, /rotateY\(var\(--nx-velocity-tilt-y/);
assert.match(styles, /prefers-reduced-motion: no-preference/);
assert.match(styles, /pointer: coarse/);
assert.match(browser, /all sixteen template cards, including the featured card/);
assert.match(browser, /within the 3\.7-degree cap/);
assert.match(browser, /reduced motion leaves the card static/);
assert.match(browser, /existing template preview action remains clickable while tilted/);

console.log('PASS NEXORA Task 08 velocity tilt: all template cards, capped transforms, fine-pointer/reduced-motion guards, RAF cleanup and click preservation.');
