import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { isAllowedSubscriptionOrigin } from '../supabase/functions/_shared/subscriptionEnvironment.mjs';

const subscriptionFunction = readFileSync(
  'supabase/functions/studioflow-subscriptions/index.ts',
  'utf8',
);
assert.ok(
  subscriptionFunction.includes('!isAllowedSubscriptionOrigin(origin)'),
  'subscription Edge Function must enforce the shared, scoped CORS origin policy',
);

for (const origin of [
  'https://nexorasalon.online',
  'https://www.nexorasalon.online',
  'https://studioflow-46unegzqk-templateapp67-oss-projects.vercel.app',
  'https://studioflow-preview-123-templateapp67-oss-projects.vercel.app',
]) {
  assert.equal(isAllowedSubscriptionOrigin(origin), true, `expected allowed origin: ${origin}`);
}

for (const origin of [
  'https://attacker.vercel.app',
  'https://studioflow-preview.attacker.vercel.app',
  'https://another-app-templateapp67-oss-projects.vercel.app',
  'http://studioflow-preview-123-templateapp67-oss-projects.vercel.app',
  'https://studioflow-preview-123-templateapp67-oss-projects.vercel.app.evil.test',
  'https://user@studioflow-preview-123-templateapp67-oss-projects.vercel.app',
  'https://studioflow-preview-123-templateapp67-oss-projects.vercel.app/path',
]) {
  assert.equal(isAllowedSubscriptionOrigin(origin), false, `expected rejected origin: ${origin}`);
}


const source = readFileSync(
  'supabase/functions/_shared/subscriptionTax.ts',
  'utf8',
);
const transpiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

const moduleUrl = 'data:text/javascript;base64,' +
  Buffer.from(transpiled, 'utf8').toString('base64');
const { calculateSubscriptionGst, formatPaise } = await import(moduleUrl);

const sameState = calculateSubscriptionGst(799000, 'intra_state', 1800);
assert.equal(sameState.grossPaise, 799000);
assert.equal(sameState.taxablePaise, 677119);
assert.equal(sameState.taxPaise, 121881);
assert.equal(sameState.cgstPaise, 60940);
assert.equal(sameState.sgstPaise, 60941);
assert.equal(sameState.igstPaise, 0);
assert.equal(
  sameState.taxablePaise + sameState.cgstPaise + sameState.sgstPaise,
  sameState.grossPaise,
);
assert.equal(formatPaise(sameState.taxablePaise), '6771.19');
assert.equal(formatPaise(sameState.grossPaise), '7990.00');

const otherState = calculateSubscriptionGst(1499000, 'inter_state', 1800);
assert.equal(otherState.taxablePaise, 1270339);
assert.equal(otherState.igstPaise, 228661);
assert.equal(otherState.cgstPaise, 0);
assert.equal(otherState.sgstPaise, 0);
assert.equal(otherState.taxablePaise + otherState.igstPaise, otherState.grossPaise);
assert.equal(formatPaise(otherState.igstPaise), '2286.61');

const annualPlan = calculateSubscriptionGst(4999000, 'intra_state', 1800);
assert.equal(
  annualPlan.taxablePaise + annualPlan.cgstPaise + annualPlan.sgstPaise,
  annualPlan.grossPaise,
);

for (const [gross, supply, rate] of [
  [0, 'intra_state', 1800],
  [-1, 'intra_state', 1800],
  [10000.5, 'intra_state', 1800],
  [10000, 'unknown', 1800],
  [10000, 'intra_state', 0],
  [10000, 'inter_state', 10001],
]) {
  assert.throws(() => calculateSubscriptionGst(gross, supply, rate));
}

assert.equal(formatPaise(0), '0.00');
assert.throws(() => formatPaise(-1), RangeError);
assert.throws(() => formatPaise(1.5), RangeError);

console.log('PASS: subscription Edge Function CORS allowlist, GST-inclusive calculations, state split, rounding and invalid-input validation.');
