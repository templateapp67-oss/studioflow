import { tsImport } from 'tsx/esm/api';
const { NEXORA_B2B_MARKETPLACE_URL, NEXORA_SALON_JOB_PORTAL_URL, NEXORA_GROWTH_PARTNER_NETWORK_URL } = await tsImport('../src/lib/nexoraPublicModules.ts', import.meta.url);
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { readFileSync, statSync } from 'node:fs';
const { NEXORA_WEBSITE_FAQ_CATEGORIES: categories } = await tsImport('../src/lib/nexoraWebsiteFaqs.ts', import.meta.url);
const { PRICING_PLANS, TRIAL_POLICY, MARKETPLACE_COMMISSION_MODEL, SUBSCRIPTION_COMMISSION_BPS } = await tsImport('../src/lib/nexoraPricing.ts', import.meta.url);

const read = file => readFileSync(file, 'utf8');
const spec = read(process.argv[2] || 'scripts/fixtures/nexora-website-prd.md').replaceAll('\r', '');
const record = read('docs/NEXORA_WEBSITE_ENHANCEMENT_IMPLEMENTATION.md');
const headings = [...spec.matchAll(/^## SECTION (\d+) — (.+)$/gm)];
assert.equal(headings.length, 17);
const rows = record.split('## Section checklist')[1].split('### Historical')[0].split('\n').filter(line => /^\| \d\d /.test(line));
assert.equal(rows.length, headings.length);
const evidence = process.argv.slice(3);
const passed = new Set(evidence);
const statuses = new Map();
for (const [i, row] of rows.entries()) {
  const cells = row.split('|').slice(1,-1).map(value => value.trim());
  assert.equal(cells.length, 8);
  assert.deepEqual(cells.slice(0,2), headings[i].slice(1));
  assert.ok(cells.every(Boolean));
  const [number, , files, , checks, result, issue, status] = cells;
  statuses.set(status, (statuses.get(status) ?? 0) + 1);
  const links = [...files.matchAll(/\]\((\.\.\/[^)]+)\)/g)];
  if (status !== 'NOT STARTED') assert.ok(links.length, number + ' missing component links');
  for (const [,file] of links) {
    assert.ok(statSync(resolve('docs', file)).isFile(), number + ' missing file ' + file);
  }
  if (status === 'BLOCKED') assert.ok(!/^(none|n\/a|-)$/i.test(issue), number + ' missing blocker');
  if (status === 'VERIFIED') {
    assert.equal(issue, 'None', number + ' has outstanding work');
    assert.match(result, /\bpassed\b/i, number + ' needs passing evidence');
    assert.doesNotMatch(result, /\b(failed|skipped|pending)\b/i, number + ' incomplete verification');
  }
  if (!['NOT STARTED', 'IN PROGRESS', 'IMPLEMENTED'].includes(status)) {
    const tests = checks.split(', ');
    assert.equal(new Set(tests).size, tests.length, number + ' duplicate test');
    for (const test of tests) {
      assert.match(test, /^[a-z0-9-]+$/);
      assert.ok(statSync('scripts/verify-' + test + '.mjs').isFile());
      if (passed.size) assert.ok(passed.has(test), number + ' missing passing check ' + test);
    }
  }
  assert.match(cells[7], /^(NOT STARTED|IN PROGRESS|BLOCKED|IMPLEMENTED|TESTED|VERIFIED)$/);
}
const faq = spec.slice(headings[12].index, headings[13].index);
const groups = faq.split(/^#### [A-H]\. /m).slice(1);
assert.equal(groups.length, 8);
assert.equal(categories.length, groups.length);
for (const [i, group] of groups.entries()) {
  assert.equal(categories[i].title, group.split('\n')[0].trim());
  assert.deepEqual(categories[i].questions.map(item => item.question), [...group.matchAll(/^\d+\. (.+)$/gm)].map(m => m[1].trim()));
  assert.ok(categories[i].questions.every(item => item.answer.trim().length > 0));
}
assert.equal(categories.flatMap(group => group.questions).length, 54);
const annual = [...spec.matchAll(/^\| (Lite|Grow|Standard|Premium) \| ₹([\d,]+) \| ₹([\d,]+) \|/gm)];
assert.equal(annual.length,4);
assert.deepEqual(PRICING_PLANS.map(plan => [plan.name,plan.annualTotal,plan.annualMonthlyEquivalent]),
  annual.map(([,name,total,monthly]) => [name,Number(total.replaceAll(',','')),Number(monthly.replaceAll(',',''))]));
assert.deepEqual([TRIAL_POLICY.days, TRIAL_POLICY.planId, TRIAL_POLICY.requiresCard, TRIAL_POLICY.autoCharge], [14,'standard',false,false]);
assert.deepEqual([SUBSCRIPTION_COMMISSION_BPS, MARKETPLACE_COMMISSION_MODEL.commissionBps, MARKETPLACE_COMMISSION_MODEL.enrollmentConfigured], [0,1000,false]);
const events = [...spec.slice(headings[16].index).matchAll(/^- `(\w+)`$/gm)];
assert.equal(events.length,14);
const tracking = read('src/lib/nexoraFunnelTracking.ts');
for (const [,event] of events) assert.ok(tracking.includes(event), event);
console.log('PASS: 17 section names and records, 8 categories, 54 ordered questions, 4 annual prices and equivalents, trial policy, commission settings and 14 event names.');

const ids = categories.flatMap(group => [group.id, ...group.questions.map(item => item.id)]);
assert.equal(new Set(ids).size, ids.length, 'FAQ anchors must be unique');
for (const [name, destination] of [
  ['B2B Beauty Marketplace', NEXORA_B2B_MARKETPLACE_URL],
  ['Salon Job Portal', NEXORA_SALON_JOB_PORTAL_URL],
  ['Growth Partner Network', NEXORA_GROWTH_PARTNER_NETWORK_URL],
]) {
  const reference = spec.slice(spec.indexOf('# 13. Reference Links')).split('\n').find(line => line.startsWith('- ' + name + ': '));
  assert.equal(reference?.slice(name.length + 4).trim(), destination, name);
}
console.log('PASS: unique FAQ targets and three external portal destinations match the PRD.');

console.log('Section counts', Object.fromEntries(statuses));
if (passed.size) console.log('PASS: all checks referenced by the section records have run evidence.');
