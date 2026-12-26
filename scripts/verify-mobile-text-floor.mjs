// Mobile text floor for the Partner Rewards, Growth Partner Rewards and
// onboarding surfaces: no rendered text below 12px at 320px/375px viewports.
//
// This is the offline half of that guarantee (the in-browser half is
// verify-qa-cross-browser / verify-nexora-responsive-browser in CI, which
// need browser binaries). It scans the exact stylesheets and components that
// ship those pages for the three ways sub-12px text creeps back in:
//   * CSS `font-size: 9px|10px|11px`
//   * CSS `font-size: clamp(9px|10px|11px, ...)` (a floor below 12px)
//   * Tailwind arbitrary `text-[9px|10px|11px]` utilities
// `text-xs` (0.75rem = 12px) and `clamp(12px, ...)` floors are allowed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS_FILES = [
  'src/components/nexora-landing/nexoraPartnerRewards.css',
  'src/components/nexora-landing/growth-rewards/growthRewards.css',
  'src/components/nexora-landing/ecosystem/nexoraEcosystemHero.css',
];

const TSX_FILES = [
  'src/components/OnboardingWizard.tsx',
  'src/components/TeamManagement.tsx',
  'src/components/SocialConnectivityStep.tsx',
  'src/components/PhotoGalleryManager.tsx',
  'src/components/vogue-noir/VogueNoirEditor.tsx',
  'src/components/bodhi-tree/BodhiTreeEditor.tsx',
  'src/components/prism-chroma/PrismChromaEditor.tsx',
  'src/components/nexora-landing/NexoraEcosystemPage.tsx',
  'src/components/nexora-landing/growth-rewards/RewardsHero.tsx',
];

const SUB_12_CSS = [
  /font-size:\s*(9|10|11)px\b/g,
  /font-size:[^;]*clamp\(\s*(9|10|11)px/g,
  /font-size:\s*0\.(5\d|6\d|7[0-4])rem\b/g,
];
const SUB_12_TSX = [
  /text-\[(9|10|11)(\.\d+)?px\]/g,
  /text-\[0\.(5\d|6\d|7[0-4])rem\]/g,
];

function scan(file, patterns) {
  const lines = readFileSync(file, 'utf8').split('\n');
  const hits = [];
  lines.forEach((line, index) => {
    if (patterns.some((pattern) => pattern.test(line))) {
      hits.push(`${file}:${index + 1}: ${line.trim()}`);
    }
    patterns.forEach((pattern) => { pattern.lastIndex = 0; });
  });
  return hits;
}

const violations = [
  ...CSS_FILES.flatMap((file) => scan(file, SUB_12_CSS)),
  ...TSX_FILES.flatMap((file) => scan(file, SUB_12_TSX)),
];

assert.deepEqual(
  violations,
  [],
  `Sub-12px text found on mobile rewards/onboarding surfaces:\n${violations.join('\n')}`,
);

console.log(`PASS: no sub-12px text in ${CSS_FILES.length} stylesheets and ${TSX_FILES.length} components behind Partner Rewards, Growth Partner Rewards, the salon-onboarding page and the owner onboarding wizard.`);
