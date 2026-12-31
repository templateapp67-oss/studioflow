import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { resolve, join, sep } from 'node:path';
import { createRequire } from 'node:module';

// An intentionally offline browser audit of the built documents. The official
// host is simulated using route.fulfill; no requests reach NEXORA, Clarity,
// analytics receivers or a live backend. Third-party behavior is not verified.
const toolsRoot = process.env.BROWSER_TOOLS_ROOT;
assert.ok(toolsRoot, 'Set BROWSER_TOOLS_ROOT to a directory containing playwright-core');
const require = createRequire(join(toolsRoot, 'package.json'));
const { chromium } = require('playwright-core');
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
  args: ['--no-sandbox'],
  proxy: { server: 'http://127.0.0.1:1' },
});
const dist = resolve('dist');
const origin = 'https://nexorasalon.online';
const consentKey = 'nexora.analytics-consent.v1';
const requests = [];
const errors = [];
const context = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 1440, height: 1000 } });
await context.addInitScript(() => { window.dataLayer = []; });
await context.route('**/*', async route => {
  const url = new URL(route.request().url());
  requests.push(url.origin + url.pathname);
  if (url.hostname === 'www.clarity.ms' && url.pathname.startsWith('/tag/')) {
    // Do not execute external analytics. Preserve the real first-party queue.
    return route.fulfill({ status: 200, contentType: 'application/javascript', body: '/* offline Clarity fixture */' });
  }
  if (url.origin !== origin && url.origin !== 'https://preview.example.invalid') return route.abort();
  const path = resolve(dist, '.' + decodeURIComponent(url.pathname));
  if (path !== dist && !path.startsWith(dist + sep)) return route.abort();
  const candidates = [path, join(path, 'index.html'), path + '.html'];
  const file = candidates.find(candidate => existsSync(candidate) && statSync(candidate).isFile());
  if (!file) return route.fulfill({ status: 404, body: 'Offline fixture: not found' });
  return route.fulfill({ path: file });
});
const page = await context.newPage();
let activeRoute = '';
page.on('pageerror', error => errors.push(activeRoute + ': ' + error.message));
const analyticsRequests = () => requests.filter(url => url.includes('/clarity.js') || url.includes('www.clarity.ms/tag/'));
const goto = async (path, host = origin) => {
  activeRoute = path;
  const response = await page.goto(host + path, { waitUntil: 'domcontentloaded' });
  assert.equal(response?.status(), 200, path + ' loads built document');
  await page.locator('.nexora-privacy-controls, .nexora-privacy-controls__settings').first().waitFor({ state: 'visible', timeout: 20000 });
};
const choice = name => page.getByRole('button', { name, exact: true });
const openSettings = () => page.getByRole('button', { name: 'Open cookie and analytics settings' }).click();

try {
  await goto('/faq');
  assert.equal(analyticsRequests().length, 0, 'fresh visitor sends no Clarity requests');
  await choice('Reject analytics cookies').click();
  assert.equal(await page.evaluate(key => localStorage.getItem(key), consentKey), 'rejected');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Open cookie and analytics settings' }).waitFor();
  assert.equal(analyticsRequests().length, 0, 'returning rejected visitor sends no Clarity requests');
  await openSettings();
  await choice('Accept optional analytics').click();
  await page.waitForFunction(() => window.clarity?.q?.some(args => args[0] === 'consentv2' && args[1].analytics_Storage === 'granted'));
  await page.waitForFunction(() => Boolean(document.querySelector('#nexora-clarity-consent-loader')));
  await page.waitForTimeout(300);
  assert.equal(analyticsRequests().filter(url => url.endsWith('/clarity.js')).length, 1, 'acceptance loads first-party Clarity script exactly once');
  assert.equal(analyticsRequests().filter(url => url.includes('www.clarity.ms/tag/')).length, 1, 'acceptance requests the provider tag, intercepted locally');
  const search = page.locator('input[type=search]');
  await search.fill('trial');
  await search.press('Enter');
  await page.waitForFunction(() => window.dataLayer.some(event => event.event === 'faq_search'));
  assert.equal(await page.evaluate(() => window.dataLayer.find(event => event.event === 'faq_search').query_length), 5);
  const secondTab = await context.newPage();
  await secondTab.goto(origin + '/faq', { waitUntil: 'domcontentloaded' });
  await secondTab.getByRole('button', { name: 'Open cookie and analytics settings' }).waitFor({ timeout: 20000 });
  await openSettings();
  await choice('Reject analytics cookies').click();
  for (const tab of [page, secondTab]) {
    await tab.waitForFunction(() => window.clarity?.q?.at(-1)?.[1]?.analytics_Storage === 'denied');
  }
  const before = await page.evaluate(() => window.dataLayer.length);
  await search.fill('booking');
  await search.press('Enter');
  assert.equal(await page.evaluate(() => window.dataLayer.length), before, 'withdrawal stops application events');
  await secondTab.close();
  console.log('PASS: browser consent, first-party/provider request gating, FAQ analytics, withdrawal and cross-tab revocation (provider intercepted).');

  const routes = ['/', '/salon-os', '/pricing', '/salon-onboarding', '/faq', '/privacy', '/about', '/salon-growth', '/growth-partner-rewards', '/partner-rewards', '/b2b-beauty-marketplace', '/salon-job-portal', '/growth-partner-network'];
  const responsive = new Set(['/', '/pricing', '/salon-onboarding', '/faq', '/privacy', '/b2b-beauty-marketplace', '/salon-job-portal', '/growth-partner-network']);
  for (const width of [1440, 768, 375]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const path of (width === 1440 ? routes : routes.filter(route => responsive.has(route)))) {
      await goto(path);
      const metrics = await page.evaluate(() => ({
        h1: document.querySelectorAll('h1').length,
        width: document.documentElement.scrollWidth,
        viewport: innerWidth,
        canonical: document.querySelector('link[rel=canonical]')?.href,
      }));
      assert.equal(metrics.h1, 1, path + ' has one H1');
      assert.equal(metrics.canonical, origin + path, path + ' canonical matches route');
      assert.ok(metrics.width <= metrics.viewport + 2, path + ' at ' + width + 'px has no horizontal overflow: ' + metrics.width);
      if (path === '/salon-onboarding') {
        assert.equal(await page.locator('#templates img[data-registry-cover]').count(), 16, 'all 16 catalogue cards render');
        const links = await page.locator('#templates a[href^="/template-pages/"]').evaluateAll(nodes => nodes.map(node => node.getAttribute('href')));
        assert.equal(new Set(links).size, 16);
        for (const link of links) assert.ok(existsSync(resolve(dist, '.' + link)), link + ' is a built document');
      }
    }
    console.log('PASS: ' + width + 'px public route headings, canonicals, layout widths and template links.');
  }

  await goto('/privacy');
  await page.locator('summary[aria-label="Contact NEXORA support options"]').click();
  assert.ok(await page.getByText('Live Chat is provided by Tawk.to', { exact: false }).isVisible());
  assert.ok(await page.locator('#nexora-support-panel').getByRole('link', { name: 'WhatsApp Support' }).isVisible());
  assert.ok(await page.locator('#nexora-support-panel').getByRole('link', { name: 'Help Centre' }).isVisible());
  console.log('PASS: support options and provider disclosure (no message sent).');

  const beforePreview = analyticsRequests().length;
  await goto('/faq', 'https://preview.example.invalid');
  // The previous prerenderer retained only the first entry CSS link. Assert
  // the actual panel is positioned and the overlapping mobile launcher hidden
  // before clicking; do not force-click through an overlay.
  await page.waitForFunction(() => {
    const panel = document.querySelector('.nexora-privacy-controls');
    const support = document.querySelector('.nexora-support');
    return panel && support && getComputedStyle(panel).position === 'fixed'
      && getComputedStyle(support).visibility === 'hidden';
  }, undefined, { timeout: 10000 });
  await choice('Accept optional analytics').click();
  await page.waitForTimeout(250);
  assert.equal(analyticsRequests().length, beforePreview, 'preview host cannot load production analytics');
  assert.deepEqual(errors, [], 'no uncaught page errors in audited routes');
  console.log('PASS: preview analytics isolation and no uncaught page errors.');
} finally {
  await browser.close();
}
