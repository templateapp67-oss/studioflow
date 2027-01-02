import assert from 'node:assert/strict';
import { existsSync, statSync, mkdirSync } from 'node:fs';
import { resolve, join, sep } from 'node:path';
import { createRequire } from 'node:module';

// Local built-document QA. The synthetic origin, fail-closed proxy, blocked
// service workers and route interception prevent any live provider or database
// interaction. Tests never submit forms or follow external links.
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
const origin = 'https://nexora-design.invalid';
const dist = resolve('dist');
const errors = [];
const blockedOrigins = new Set();
const missingFiles = new Set();
const screenshotRoot = process.env.NEXORA_DESIGN_SCREENSHOTS;
if (screenshotRoot) mkdirSync(screenshotRoot, { recursive: true });
const context = await browser.newContext({
  serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 375, height: 900 },
});
await context.addInitScript(() => localStorage.setItem('nexora.analytics-consent.v1', 'rejected'));
await context.route('**/*', async route => {
  const url = new URL(route.request().url());
  if (url.origin !== origin) {
    blockedOrigins.add(url.origin);
    return route.abort();
  }
  const path = resolve(dist, '.' + decodeURIComponent(url.pathname));
  if (path !== dist && !path.startsWith(dist + sep)) return route.abort();
  const file = [path, join(path, 'index.html'), path + '.html']
    .find(candidate => existsSync(candidate) && statSync(candidate).isFile());
  if (!file) {
    missingFiles.add(url.pathname);
    return route.fulfill({ status: 404, body: 'Offline fixture: not found' });
  }
  return route.fulfill({ path: file });
});
const page = await context.newPage();
let currentPath = '';
page.on('pageerror', () => errors.push(currentPath + ' uncaught exception'));
page.on('console', message => {
  if (message.type() !== 'error') return;
  const location = message.location();
  const source = URL.parse(location.url);
  // Chromium reports the deliberate offline network blocks as resource errors.
  if (source && blockedOrigins.has(source.origin) &&
      message.text().startsWith('Failed to load resource: net::ERR_FAILED')) return;
  // Keep message bodies, URL parameters and customer information out of reports.
  errors.push(currentPath + ' console error at line ' + location.lineNumber);
});
async function go(path) {
  currentPath = path;
  const response = await page.goto(origin + path, { waitUntil: 'domcontentloaded' });
  assert.equal(response?.status(), 200, path + ' loads');
  await page.getByRole('button', { name: 'Open cookie and analytics settings' }).waitFor();
  await page.locator('h1').first().waitFor({ state: 'visible' });
  await page.waitForTimeout(200);
  await page.evaluate(async () => {
    for (const image of document.images) image.loading = 'eager';
    await document.fonts.ready;
    await Promise.all([...document.images].map(img => img.decode().catch(() => undefined)));
  });
}
const routes = ['/', '/salon-os', '/pricing', '/salon-onboarding', '/faq', '/about',
  '/why-nexora', '/privacy', '/salon-growth', '/growth-partner-rewards', '/partner-rewards',
  '/b2b-beauty-marketplace', '/salon-job-portal', '/growth-partner-network'];
const narrowRoutes = ['/', '/salon-os', '/pricing', '/salon-onboarding', '/faq', '/why-nexora'];
let count = 0;
try {
  for (const width of [320, 375, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of width === 320 ? narrowRoutes : routes) {
      await go(path);
      if (path === '/') {
        const guidance = page.locator('.hd-laneway .booking-help');
        assert.ok(await guidance.isVisible());
        assert.match(await guidance.innerText(), /Never say your code aloud/);
        assert.equal(await guidance.getByText('AI Voice Booking').getAttribute('href'), '/salon-os#ai-voice-booking');
        assert.equal(await guidance.getByText('WhatsApp OTP').getAttribute('href'), '/faq#otp-voice');
        const assetWidth = width <= 480 ? 480 : width <= 800 ? 760 : 1080;
        const photoPath = '/templates/aura-unisex/about-interior-' + assetWidth + '.webp';
        const photo = page.locator('.hd-laneway .salon-photo');
        assert.equal(await photo.evaluate(img => img.currentSrc), origin + photoPath);
        assert.ok(statSync(join(dist, photoPath)).size < 60 * 1024);
        assert.equal(await page.locator('.hd-laneway canvas, .hd-laneway video').count(), 0);
        assert.ok(await photo.isVisible());
        assert.equal(await page.locator('.hero-actions a:visible').count(), 2);
      }
      // Existing CTA links retain size and native semantics; the shared skin
      // must actually reach both dark hero and light marketing surfaces.
      const tactileSelector = {
        '/': '.hd-laneway .hero-actions a.sbtn-amber',
        '/pricing': '.sl-btn--primary:not(:disabled)',
        '/faq': '.nwf-button--primary',
        '/about': '.nxh-btn--primary',
        '/growth-partner-network': 'a.nx-tactile',
      }[path];
      if (tactileSelector) {
        const control = page.locator(tactileSelector).first();
        assert.ok(await control.isVisible(), path + ' native CTA visible');
        assert.match(await control.evaluate(el => getComputedStyle(el).boxShadow), /inset/, path + ' tactile rim applied');
        assert.equal(await control.evaluate(el => getComputedStyle(el).scale), 'none', path + ' reduced motion has no applied scale');
        if (path === '/') {
          assert.equal(await control.evaluate(el => getComputedStyle(el, '::after').animationName), 'none', 'reduced motion disables sheen');
        }
      }
      const metrics = await page.evaluate(() => ({
        h1: document.querySelectorAll('h1').length,
        overflow: document.documentElement.scrollWidth - innerWidth,
        broken: [...document.images].filter(i => i.complete && !i.naturalWidth).map(i => i.getAttribute('src')),
        missingAlt: [...document.images].filter(i => !i.hasAttribute('alt')).map(i => i.getAttribute('src')),
      }));
      assert.equal(metrics.h1, 1, path + ' single H1');
      assert.ok(metrics.overflow <= 2, path + ' at ' + width + 'px horizontal overflow ' + metrics.overflow);
      assert.deepEqual(metrics.broken, [], path + ' image load at ' + width + 'px');
      assert.deepEqual(metrics.missingAlt, [], path + ' image alt attributes');
      // Real commercial terms and preview disclosures must remain legible. The
      // miniature workspace artwork has its own accessible description; do not
      // expand unrelated illustrative micro-labels or redesign that artwork.
      const readableLabels = {
        '/salon-os': ['.sl-workspace__title small', '.sl-workspace__badge', '.sl-workspace__note', '.sl-compact-card__cycle', '.sl-compact-card__total', '.sl-compact-card__discount', '.sl-compact-card__ribbon', '.sl-customer-app__live-label', '.sl-customer-app__step-number', '.sl-customer-app__preview-note'],
        '/pricing': ['.nx-planhead__equivalent', '.nx-planhead__flag'],
        '/why-nexora': ['.why-options label small', '.why-cost-tiles small'],
        '/growth-partner-rewards': ['.ngr-card__kicker', '.ngr-card__unit'],
      }[path] ?? [];
      for (const selector of readableLabels) {
        const sizes = await page.locator(selector).evaluateAll(nodes => nodes
          .filter(node => node.getBoundingClientRect().width > 1 && node.getBoundingClientRect().height > 1 && getComputedStyle(node).visibility === 'visible')
          .map(node => parseFloat(getComputedStyle(node).fontSize)));
        assert.ok(sizes.length > 0, `${path} at ${width}px renders ${selector}`);
        assert.ok(sizes.every(size => size >= 12), `${path} at ${width}px ${selector} remains at least 12px (${sizes.join(', ')})`);
      }
      if (path === '/salon-onboarding') assert.equal(await page.locator('#templates img[data-registry-cover]').count(), 16);
      if (width === 1440) {
        const compactHeader = page.locator('.nexora-site-header--compact.has-compact-action');
        if (await compactHeader.count()) {
          const aligned = await compactHeader.first().evaluate(el => {
            const row = el.querySelector('.nexora-site-header__inner').getBoundingClientRect();
            const toggle = el.querySelector('.nexora-site-header__toggle').getBoundingClientRect();
            return row.right - toggle.right < 12;
          });
          assert.ok(aligned, path + ' compact menu aligned to the right');
        }
      }
      if (width === 320) {
        const launchers = await page.evaluate(() => {
          const support = document.querySelector('.nexora-support__trigger').getBoundingClientRect();
          const privacy = document.querySelector('.nexora-privacy-controls__settings').getBoundingClientRect();
          return { supportRight: support.right, privacyLeft: privacy.left };
        });
        assert.ok(launchers.supportRight <= launchers.privacyLeft, path + ' independent launchers on a narrow phone');
      }
      if (screenshotRoot && [375, 1440].includes(width) && narrowRoutes.includes(path)) {
        await page.screenshot({ path: join(screenshotRoot, (path === '/' ? 'home' : path.slice(1)) + '-' + width + '.png'), animations: 'disabled' });
      }
      count++;
    }
    console.log('PASS: ' + width + ' px, ' + (width === 320 ? narrowRoutes.length : routes.length) + ' routes — headings, responsive widths and image assets.');
  }

  await page.setViewportSize({ width: 375, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await go('/');
  await page.locator('.hd-laneway[data-laneway-controls-ready]').waitFor();
  await page.locator('.hd-laneway .salon-photo').waitFor();
  assert.equal(await page.locator('.hero-actions a').count(), 2);
  assert.equal(await page.getByRole('link', { name: 'Start Free Forever', exact: true }).first().getAttribute('href'), '/login?auth=signup&pricing_entry=free');
  assert.equal(await page.locator('.hero-actions a').nth(1).getAttribute('href'), '/salon-onboarding#templates');
  assert.equal(await page.locator('#cmdInput').count(), 0, 'no simulated developer command');
  const tabs = page.locator('.hd-laneway [role=tab]');
  assert.equal(await tabs.count(), 4);
  for (let i = 0; i < 4; i++) {
    await tabs.nth(i).click();
    assert.equal(await tabs.nth(i).getAttribute('aria-selected'), 'true');
    assert.ok(await page.locator('#laneway-panel-' + i).isVisible());
  }
  await tabs.nth(0).click();
  await page.waitForTimeout(6500);
  assert.equal(await tabs.nth(0).getAttribute('aria-selected'), 'true', 'tour stays on selected tab instead of autoplaying');
  const menu = page.getByRole('button', { name: 'Open navigation menu' });
  await menu.click();
  await page.getByRole('button', { name: 'Close navigation menu' }).waitFor();
  await page.keyboard.press('Escape');
  await menu.waitFor();
  assert.equal(await menu.getAttribute('aria-expanded'), 'false');
  await page.locator('.public-skip-link').focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'title');
  console.log('PASS: homepage true CTA links, keyboard skip/menu/tabs, mobile static background and stable feature tour.');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('.booking-help a[href="/faq#otp-voice"]').click();
  await page.locator('#otp-voice[open] summary:focus').waitFor();
  assert.match(await page.locator('#otp-voice .nwf-question__answer').innerText(), /must never ask for or accept your OTP/);
  await go('/');
  await page.locator('.booking-help a[href="/salon-os#ai-voice-booking"]').click();
  await page.waitForURL(origin + '/salon-os#ai-voice-booking');
  await page.locator('#ai-voice-booking').waitFor();
  assert.match(await page.locator('#ai-voice-booking').innerText(), /cannot check live slots or create/);
  console.log('PASS: hero voice and OTP links, booking limits and code safety.');
  await go('/salon-onboarding');
  const header = page.locator('.nexora-site-header');
  const brand = header.locator('.nxh-nav__brand');
  assert.ok(await brand.isVisible());
  const background = await header.evaluate(el => getComputedStyle(el.parentElement).backgroundColor);
  assert.equal(background, 'rgb(25, 19, 35)', 'light ecosystem wordmark has its existing dark brand surface');
  const toggle = page.getByRole('button', { name: 'Open navigation menu' });
  await toggle.click();
  await page.getByRole('button', { name: 'Close navigation menu' }).waitFor();
  assert.ok(await header.getByRole('navigation', { name: 'Primary navigation' }).isVisible());
  await page.keyboard.press('Escape');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  console.log('PASS: template navigation contrast surface and mobile navigation.');

  await go('/salon-os');
  const actionBar = page.getByRole('navigation', { name: 'Quick actions' });
  await actionBar.waitFor({ state: 'visible' });
  const bounds = await page.evaluate(() => {
    const box = sel => document.querySelector(sel).getBoundingClientRect().toJSON();
    return { bar: box('.sl-mobile-bar'), help: box('.nexora-support__trigger'), privacy: box('.nexora-privacy-controls__settings') };
  });
  assert.ok(bounds.bar.bottom <= Math.min(bounds.help.top, bounds.privacy.top), 'fixed conversion bar does not overlap support or cookie controls');
  await page.getByRole('button', { name: 'Open cookie and analytics settings' }).click();
  await actionBar.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Reject analytics cookies' }).click();
  await actionBar.waitFor({ state: 'visible' });
  await page.locator('summary[aria-label="Contact NEXORA support options"]').click();
  await actionBar.waitFor({ state: 'hidden' });
  await page.locator('summary[aria-label="Contact NEXORA support options"]').click();
  await actionBar.waitFor({ state: 'visible' });
  console.log('PASS: SalonOS CTA separate from support/privacy; suppressed while a panel is open.');

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await go('/');
  const tactileHero = page.locator('.hd-laneway .hero-actions a.sbtn-amber');
  const originalHref = await tactileHero.getAttribute('href');
  await tactileHero.hover();
  assert.equal(await tactileHero.evaluate(el => getComputedStyle(el, '::after').animationName), 'nx-tactile-sheen', 'desktop hover activates the single-pass sheen');
  assert.equal(await tactileHero.getAttribute('href'), originalHref, 'decoration preserves native destination');
  await page.mouse.move(0, 0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 375, height: 900 });
  console.log('PASS: theme-aware tactile controls, reduced-motion and desktop hover-only sheen.');

  await go('/pricing');
  const staffQuestion = page.getByRole('button', { name: 'How many staff seats are included?', exact: true });
  await staffQuestion.click();
  const staffAnswer = page.locator('#' + await staffQuestion.getAttribute('aria-controls'));
  await staffAnswer.waitFor({ state: 'visible' });
  assert.equal(await staffQuestion.getAttribute('aria-expanded'), 'true');
  const staffText = staffAnswer.locator('p');
  await staffText.waitFor({ state: 'visible' });
  const staffContent = (await staffText.textContent()).replace(/\s+/g, ' ').trim();
  for (const term of ['Free Forever 1', 'Lite 4', 'Grow 8', 'Standard 15', 'Premium Unlimited', 'include the salon owner', 'Additional-seat add-ons are not currently available']) {
    assert.ok(staffContent.includes(term), 'Opened pricing FAQ displays ' + term + ': ' + staffContent);
  }
  console.log('PASS: Pricing FAQ exposes configured owner-inclusive seat counts without promising extra seats.');
  await page.getByText('Read planned payment terms', { exact: true }).click();
  assert.ok(await page.getByText('Enrollment is not open. These terms are shown for information only.').isVisible());
  assert.equal(await page.locator('#marketplace-partner-agreement form').count(), 0);
  console.log('PASS: closed Marketplace Partner programme exposes terms but no enrollment form.');

  await go('/faq');
  const brandingQuestion = page.locator('#custom-app-branding');
  await brandingQuestion.locator('summary').click();
  assert.ok(await brandingQuestion.locator('.nwf-question__answer').isVisible());
  assert.match(await brandingQuestion.locator('.nwf-question__answer').innerText(), /not automatically included in the listed enquiry price/);
  console.log('PASS: Android branding FAQ discloses separately scoped deliverables.');
  const search = page.getByRole('searchbox');
  await search.fill('trial');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  assert.match(await page.locator('.nwf-result-count').innerText(), /Showing [1-9]\d* of 54 questions/);
  const category = page.locator('.nwf-categories button').first();
  assert.ok((await category.boundingBox()).height >= 44);
  await page.locator('.nwf-question summary').first().click();
  assert.ok(await page.locator('.nwf-question[open]').first().isVisible());
  console.log('PASS: FAQ search, accessible touch sizing and answer disclosure.');
  await search.fill('');
  await page.locator('.nwf-question').nth(53).waitFor({ state: 'attached' });
  await search.fill('14 day standard trial');
  await search.press('Enter');
  await page.locator('#trial-included').waitFor();
  await page.evaluate(() => { location.hash = 'otp-not-received'; });
  await page.locator('#otp-not-received[open] summary:focus').waitFor();
  assert.equal(await search.inputValue(), '');
  assert.equal(await page.locator('.nwf-question').count(), 54);
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#otp-not-received[open]').count(), 0);
  for (const [from, id] of [
    ['/salon-os', 'otp-not-received'], ['/pricing', 'direct-commission'],
    ['/b2b-beauty-marketplace', 'b2b-marketplace'], ['/salon-job-portal', 'job-find-talent'],
    ['/growth-partner-network', 'growth-partner-qualify'],
  ]) {
    await go(from);
    await page.locator('a[href="/faq#' + id + '"]').first().click();
    await page.waitForURL(origin + '/faq#' + id);
    await page.locator('#' + id + '[open] summary:focus').waitFor();
    assert.ok(await page.locator('#' + id + ' .nwf-question__answer').isVisible());
  }
  console.log('PASS: FAQ reset, spacing, keyboard and five contextual links open the right answers.');
  // The expandable search must work from actual prerendered routes, including
  // the FAQ-specific header. Use the existing offline document guard.
  for (const width of [320, 375, 768, 1440]) {
    await page.setViewportSize({width,height:900});
    for (const path of ['/', '/pricing', '/faq', '/salon-onboarding']) {
      await go(path);
      const trigger = page.getByRole('button', {name:'Search NEXORA',exact:true});
      if (await trigger.isVisible()) await trigger.click();
      else await page.keyboard.press('Control+k');
      const dialog=page.getByRole('dialog',{name:'Search NEXORA'});
      await dialog.waitFor();
      const input=dialog.getByRole('searchbox');
      await dialog.locator('.nx-find-list a').first().waitFor();
      assert.equal(await input.evaluate(el=>el===document.activeElement),true);
      await input.fill('pricng');
      assert.equal(await dialog.locator('.nx-find-list a').first().getAttribute('href'),'/pricing#pricing');
      await input.fill('ओटीपी');
      await dialog.locator('.nx-find-list a[href^="/faq#"]').first().waitFor();
      await input.fill('zzqnonexistent');
      assert.match(await dialog.getByRole('status').innerText(),/No matches/i);
      await dialog.getByRole('button',{name:'Clear search'}).click();
      assert.equal(await input.inputValue(),'');
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
    }
  }
  await go('/pricing');
  await page.keyboard.press('Control+k');
  const palette=page.getByRole('dialog',{name:'Search NEXORA'});
  await palette.getByRole('searchbox').fill('About NEXORA');
  await palette.locator('.nx-find-list a[href="/about"]').waitFor();
  await page.keyboard.press('Enter');
  await page.waitForURL(origin+'/about');
  await page.getByRole('heading',{level:1}).waitFor();
  console.log('PASS: shared search panel on 16 route/viewport combinations, Hindi queries, typo suggestions, clear and close, and keyboard navigation.');
  assert.deepEqual(errors, [], 'no console errors or uncaught exceptions');
  assert.deepEqual([...missingFiles], [], 'no missing local asset requests');
  console.log('PASS: ' + count + ' page/viewport combinations, targeted interactions and zero unexpected console errors, uncaught exceptions or missing local requests.');
} finally {
  await browser.close();
}
