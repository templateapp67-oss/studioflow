import assert from 'node:assert/strict';
import { collectBrowserDiagnostics, writeBrowserDiagnostics } from './browser-failure-details.mjs';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { responsiveDiagnostic, writeResponsiveReport } from './responsive-audit-diagnostics.mjs';

const toolsRoot = process.env.BROWSER_TOOLS_ROOT;
if (!toolsRoot) throw new Error('Set BROWSER_TOOLS_ROOT to a directory containing playwright-core.');
const require = createRequire(join(toolsRoot, 'package.json'));
const { chromium: playwrightChromium } = require('playwright-core');

// Prefer the project's existing serverless Chromium bundle when present.
// GitHub Actions can instead use the Chromium binary installed by Playwright.
let chromiumPackage = null;
try {
  chromiumPackage = require('@sparticuz/chromium');
} catch {
  // Optional: standard Playwright-managed Chromium is supported below.
}
const chromium = chromiumPackage?.default ?? chromiumPackage;
const libraryArchive = join(toolsRoot, 'node_modules/@sparticuz/chromium/bin/al2023.tar.br');
const libraryDirectory = join(tmpdir(), 'al2023', 'lib');
if (chromiumPackage?.inflate && existsSync(libraryArchive) && !existsSync(join(libraryDirectory, 'libnspr4.so'))) {
  await chromiumPackage.inflate(libraryArchive);
}
if (chromiumPackage && existsSync(join(libraryDirectory, 'libnspr4.so'))) {
  process.env.LD_LIBRARY_PATH = [libraryDirectory, process.env.LD_LIBRARY_PATH]
    .filter(Boolean)
    .join(':');
}
const origin = new URL(process.env.PREVIEW_URL ?? 'http://127.0.0.1:4174').origin;
const supabaseOrigin = new URL(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || 'https://zilwgiuiygqqardzutxi.supabase.co').origin;
const vercelBypassSecret = (process.env.VERCEL_AUTOMATION_BYPASS_SECRET ?? '').trim();
const launchOptions = { headless: true };
if (chromium) {
  launchOptions.args = chromium.args.filter(
    (arg) => arg !== '--single-process' && arg !== '--disable-web-security',
  );
  launchOptions.executablePath = process.env.CHROMIUM_EXECUTABLE ?? await chromium.executablePath();
} else if (process.env.CHROMIUM_EXECUTABLE) {
  launchOptions.executablePath = process.env.CHROMIUM_EXECUTABLE;
}
const browser = await playwrightChromium.launch(launchOptions);

async function routeToPreview(route) {
  let requestUrl;
  try {
    requestUrl = new URL(route.request().url());
  } catch {
    return route.abort();
  }

  if (requestUrl.origin === supabaseOrigin) {
    const corsHeaders = {
      'access-control-allow-origin': origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'access-control-allow-headers': 'apikey, authorization, content-type, x-client-info, x-supabase-api-version, accept, accept-profile, content-profile, range, prefer',
      'access-control-max-age': '86400',
      'vary': 'Origin',
    };

    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: corsHeaders });
    }

    if (requestUrl.pathname === '/auth/v1/user') {
      return route.fulfill({
        status: 200,
        headers: { ...corsHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({
          id: 'audit-owner',
          aud: 'authenticated',
          role: 'authenticated',
          email: 'owner-audit@example.invalid',
          app_metadata: { provider: 'email', providers: ['email'] },
          user_metadata: { role: 'owner' },
          created_at: '2026-12-12T00:00:00.000Z',
        }),
      });
    }

    if (requestUrl.pathname === '/auth/v1/factors/assurance/aal') {
      return route.fulfill({
        status: 200,
        headers: { ...corsHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({ currentLevel: 'aal1', nextLevel: 'aal1' }),
      });
    }

    return route.abort();
  }

  if (requestUrl.origin !== origin) return route.abort();

  const headers = { ...route.request().headers() };
  if (vercelBypassSecret) {
    headers['x-vercel-protection-bypass'] = vercelBypassSecret;
    headers['x-vercel-set-bypass-cookie'] = 'true';
  }
  return route.continue({ headers });
}
const pageErrors = [];
const hydrationErrors = [];
let activeRoute = '';
let auditPage;
let detailedEvents = [];

function headerMeasurementDetails(waitForMatch = false) {
  const header = document.querySelector('.nexora-site-header');
  const inner = header?.querySelector('.nexora-site-header__inner');
  const brand = header?.querySelector('.nexora-site-header__brand');
  const measuredRow = header?.querySelector('.nexora-site-header__measure');
  const compactAction = header?.querySelector('.nexora-site-header__compact-primary');
  const toggle = header?.querySelector('.nexora-site-header__toggle');
  if (!header || !inner || !brand || !measuredRow || !compactAction || !toggle
    || !header.classList.contains('has-measured-layout') || inner.clientWidth <= 0) return null;

  const style = window.getComputedStyle(inner);
  const rowGap = Number.parseFloat(style.getPropertyValue('--nsh-row-gap'))
    || Number.parseFloat(style.columnGap)
    || 0;
  const compactGap = Number.parseFloat(style.getPropertyValue('--nsh-compact-gap')) || rowGap;
  const brandWidth = brand.getBoundingClientRect().width;
  const measuredRowWidth = measuredRow.getBoundingClientRect().width;
  const compactActionWidth = compactAction.getBoundingClientRect().width;
  const toggleWidth = Number.parseFloat(window.getComputedStyle(toggle).width) || toggle.getBoundingClientRect().width;
  const shouldBeCompact = brandWidth + measuredRowWidth + rowGap > inner.clientWidth + 0.5;
  const shouldShowCompactAction = shouldBeCompact
    && Boolean(header.querySelector('.nexora-site-header__measure-actions .nexora-site-header__primary'))
    && brandWidth + compactActionWidth + toggleWidth + (2 * compactGap) <= inner.clientWidth + 0.5;
  const details = {
    viewportWidth: window.innerWidth,
    innerWidth: inner.clientWidth,
    brandWidth,
    measuredRowWidth,
    compactActionWidth,
    toggleWidth,
    rowGap,
    compactGap,
    actualCompact: header.classList.contains('nexora-site-header--compact'),
    expectedCompact: shouldBeCompact,
    actualCompactAction: header.classList.contains('has-compact-action'),
    expectedCompactAction: shouldShowCompactAction,
  };
  if (waitForMatch && (
    details.actualCompact !== details.expectedCompact
    || details.actualCompactAction !== details.expectedCompactAction
  )) return null;
  return details;
}

try {
  auditPage = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: 'reduce',
  });
  const page = auditPage;
  detailedEvents = collectBrowserDiagnostics(page);
  await page.route('**/*', routeToPreview);
  page.on('pageerror', (error) => pageErrors.push(`${activeRoute}: ${error.message}`));
  page.on('console', (message) => {
    const text = message.text();
    if ((message.type() === 'error' || message.type() === 'warning')
      && /hydration|server html|did not match|text content does not match|react error #(?:418|423|424|425)/i.test(text)) {
      hydrationErrors.push(`${activeRoute}: ${text}`);
    }
  });

  // The root homepage intentionally uses the Laneway floating navbar,
  // while the other marketing routes keep the shared SiteHeader.
  const homepageVersionCheck = page.waitForResponse((response) => {
    try { return new URL(response.url()).pathname === '/app-version.json'; }
    catch { return false; }
  }, { timeout: 10000 });
  const homepageResponse = await page.goto(new URL('/', origin).toString(), { waitUntil: 'domcontentloaded' });
  assert.equal(homepageResponse?.status(), 200, '/ returns HTTP 200');
  assert.equal((await homepageVersionCheck).status(), 200,
    'the app-update manager still polls its version endpoint after homepage hydration');
  // Decide consent before positioning controls against the viewport edge.
  await page.getByRole('button', { name: 'Reject analytics cookies', exact: true }).click();
  await page.locator('.hd-laneway .nav').waitFor({ state: 'visible', timeout: 10000 });
  await page.evaluate(() => document.fonts?.ready);
  const homepageDesktop = await page.evaluate(() => {
    const laneway = document.querySelector('.hd-laneway');
    const stage = laneway?.querySelector('.stage');
    const sky = laneway?.querySelector('.sky-wrap');
    const nav = laneway?.querySelector('.nav');
    const logo = nav?.querySelector('.logo');
    const rail = nav?.querySelector('.rail');
    const actions = nav?.querySelector('.actions');
    const navRect = nav?.getBoundingClientRect();
    const logoRect = logo?.getBoundingClientRect();
    const railRect = rail?.getBoundingClientRect();
    const actionsRect = actions?.getBoundingClientRect();
    const links = [...(rail?.querySelectorAll('a') ?? [])];
    return {
      stageTop: stage?.getBoundingClientRect().top ?? -1,
      skyTop: sky?.getBoundingClientRect().top ?? -1,
      navCount: document.querySelectorAll('.hd-laneway header.nav').length,
      duplicateHeaderCount: document.querySelectorAll('.nexora-site-header').length,
      navPosition: nav ? window.getComputedStyle(nav).position : '',
      bannerLandmarks: document.querySelectorAll('[role="banner"]').length,
      navTop: navRect?.top ?? -1,
      navLeft: navRect?.left ?? -1,
      navRight: navRect?.right ?? -1,
      logoRight: logoRect?.right ?? 0,
      railLeft: railRect?.left ?? 0,
      railRight: railRect?.right ?? 0,
      actionsLeft: actionsRect?.left ?? 0,
      links: links.map((link) => link.textContent?.trim()),
      navScrollWidth: rail?.scrollWidth ?? 0,
      navClientWidth: rail?.clientWidth ?? 0,
      h1s: document.querySelectorAll('h1').length,
      breadcrumbs: document.querySelectorAll('.nx-breadcrumbs[aria-label="Breadcrumb"]').length,
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      loginActions: nav?.querySelectorAll('.actions a[href="/login"]').length ?? 0,
      joinActions: nav?.querySelectorAll('.actions a.cta[href="/login?auth=signup"]').length ?? 0,
      loginInRail: nav?.querySelectorAll('.rail a[href="/login"]').length ?? 0,
    };
  });
  assert.equal(homepageDesktop.navCount, 1, 'homepage renders one floating hero navbar');
  assert.equal(homepageDesktop.duplicateHeaderCount, 0, 'homepage does not render the duplicate light SiteHeader');
  assert.equal(homepageDesktop.navPosition, 'fixed', 'homepage navbar remains fixed to the viewport');
  assert.equal(homepageDesktop.bannerLandmarks, 1, 'homepage keeps one page banner landmark on its hero navbar');
  assert.ok(homepageDesktop.stageTop >= -1 && homepageDesktop.stageTop <= 1, 'homepage hero begins at the top edge');
  assert.ok(homepageDesktop.skyTop >= -1 && homepageDesktop.skyTop <= 1, 'hero background begins at the top edge with no white gap');
  assert.equal(homepageDesktop.links.join('|'), 'Platform|Templates|AI Tools|Pricing|Customer App|Partner Rewards',
    'desktop links appear in the requested center order');
  assert.ok(homepageDesktop.logoRight < homepageDesktop.railLeft, 'desktop navigation begins after the left-side brand');
  assert.ok(homepageDesktop.railRight < homepageDesktop.actionsLeft, 'desktop actions stay to the right of the centered links');
  assert.ok(homepageDesktop.navScrollWidth <= homepageDesktop.navClientWidth + 1, 'desktop navigation links fit on one row');
  assert.equal(homepageDesktop.loginActions, 1, 'desktop navbar has one Login action');
  assert.equal(homepageDesktop.joinActions, 1, 'desktop navbar has one Join Nexora action');
  assert.equal(homepageDesktop.loginInRail, 0, 'Login is not duplicated inside the center navigation');
  assert.equal(homepageDesktop.h1s, 1, 'homepage has one H1');
  assert.equal(homepageDesktop.breadcrumbs, 1, 'homepage keeps one labeled breadcrumb navigation');
  const homepageSkip = page.locator('.public-skip-link');
  assert.equal(await homepageSkip.count(), 1, 'homepage preserves one keyboard skip link');
  const homepageSkipTarget = await homepageSkip.getAttribute('href');
  assert.ok(homepageSkipTarget?.startsWith('#') && await page.locator(homepageSkipTarget).count() === 1,
    'homepage skip link targets the main content');

  for (const width of [390, 375, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const compact = await page.evaluate(() => {
      const nav = document.querySelector('.hd-laneway .nav');
      const rail = nav?.querySelector('.rail');
      const burger = nav?.querySelector('.burger');
      const actions = nav?.querySelector('.actions');
      const menu = nav?.querySelector('.mobile-menu');
      const navRect = nav?.getBoundingClientRect();
      const burgerRect = burger?.getBoundingClientRect();
      return {
        railDisplay: rail ? window.getComputedStyle(rail).display : '',
        burgerDisplay: burger ? window.getComputedStyle(burger).display : '',
        burgerWidth: burgerRect?.width ?? 0,
        burgerHeight: burgerRect?.height ?? 0,
        navLeft: navRect?.left ?? -1,
        navRight: navRect?.right ?? -1,
        navTop: navRect?.top ?? -1,
        navPosition: nav ? window.getComputedStyle(nav).position : '',
        menuHidden: menu?.hidden ?? true,
        loginVisible: actions?.querySelector('.signin') ? window.getComputedStyle(actions.querySelector('.signin')).display !== 'none' : true,
        joinVisible: actions?.querySelector('.cta') ? window.getComputedStyle(actions.querySelector('.cta')).display !== 'none' : true,
        documentWidth: document.documentElement.scrollWidth,
      };
    });
    assert.equal(compact.railDisplay, 'none', width + 'px hides desktop center links');
    assert.notEqual(compact.burgerDisplay, 'none', width + 'px exposes the hamburger inside the same navbar');
    assert.ok(compact.burgerWidth >= 44 && compact.burgerHeight >= 44, width + 'px hamburger keeps a 44px target');
    assert.equal(compact.navPosition, 'fixed', width + 'px navbar stays fixed');
    assert.ok(compact.navLeft >= 0 && compact.navRight <= width + 1, width + 'px navbar fits viewport');
    assert.ok(compact.navTop >= 0 && compact.navTop <= 12, width + 'px navbar stays near the top edge');
    assert.equal(compact.menuHidden, true, width + 'px menu starts closed');
    assert.equal(compact.loginVisible, false, width + 'px Login action moves into menu');
    assert.equal(compact.joinVisible, false, width + 'px Join action moves into menu');
    assert.ok(compact.documentWidth <= width + 1, width + 'px homepage has no horizontal overflow');

    const menuButton = page.locator('.hd-laneway .burger');
    const menu = page.locator('.hd-laneway #mobileMenu');
    await menuButton.click();
    await page.waitForFunction(() => document.querySelector('.hd-laneway #mobileMenu')?.hidden === false);
    for (const [label, href] of [['Platform','/salon-os#platform'], ['Templates','/salon-onboarding#templates'], ['AI Tools','/salon-os#ai-tools'], ['Pricing','/pricing'], ['Customer App','/customer-app'], ['Partner Rewards','/growth-partner-rewards']]) {
      const link = menu.getByRole('link', { name: label, exact: true });
      assert.equal(await link.count(), 1, 'mobile menu contains ' + label);
      assert.equal(await link.getAttribute('href'), href, 'mobile menu routes ' + label + ' correctly');
    }
    assert.equal(await menu.getByRole('link', { name: 'Login', exact: true }).count(), 1, 'mobile menu has one Login action');
    assert.equal(await menu.getByRole('link', { name: /Join Nexora/ }).count(), 1, 'mobile menu has one Join Nexora action');
    const actionBoxes = await menu.locator('a').evaluateAll((links) => links.map((link) => ({
      height: link.getBoundingClientRect().height,
      right: link.getBoundingClientRect().right,
    })));
    const menuViewportWidth = await page.evaluate(() => window.innerWidth);
    assert.ok(actionBoxes.every((box) => box.height >= 44 && box.right <= menuViewportWidth + 1),
      width + 'px mobile menu keeps every link reachable inside the viewport');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('.hd-laneway #mobileMenu')?.hidden === true);
    assert.equal(await menuButton.getAttribute('aria-expanded'), 'false', 'Escape closes the floating navbar menu');
    assert.ok(await menuButton.evaluate((node) => document.activeElement === node),
      'Escape returns focus to the navbar menu button');
    if (width === 390) {
      await menuButton.click();
      await menu.getByRole('link', { name: 'Templates', exact: true }).click();
      await page.waitForURL(url => url.pathname.replace(/\/$/, '') === '/salon-onboarding' && url.hash === '#templates');
      await page.locator('#templates').waitFor({ state: 'visible' });
      await page.goBack();
      await menuButton.waitFor({ state: 'visible' });
    }
    await page.evaluate(() => window.scrollTo(0, 1000));
    await page.waitForTimeout(80);
    const scrolledTop = await page.locator('.hd-laneway .nav').evaluate((node) => node.getBoundingClientRect().top);
    assert.ok(scrolledTop >= 0 && scrolledTop <= 12, width + 'px navbar stays visible during page scroll');
  }

  await page.setViewportSize({ width: 1440, height: 1000 });
  const galleryLink = page.locator('.hd-laneway .rail a[href="/salon-onboarding#templates"]');
  assert.equal(await galleryLink.isVisible(), true);
  const directHash = await page.goto(new URL('/salon-onboarding#templates', origin).toString(), { waitUntil: 'domcontentloaded' });
  assert.equal(directHash?.status(), 200, 'the template section URL loads directly');
  await page.locator('#templates').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#templates article').count(), 16);

  const marketingRoutes = [
    '/salon-os/',
    '/pricing/',
    '/privacy/',
    '/salon-onboarding/',
    '/salon-growth/',
    '/growth-partner-rewards/',
    '/partner-rewards/',
  ];
  for (const routePath of marketingRoutes) {
    activeRoute = routePath;
    await page.setViewportSize({ width: 1440, height: 1000 });
    const updateCheck = routePath === '/'
      ? page.waitForResponse((response) => {
          try { return new URL(response.url()).pathname === '/app-version.json'; }
          catch { return false; }
        }, { timeout: 10000 })
      : null;
    const response = await page.goto(new URL(routePath, origin).toString(), { waitUntil: 'domcontentloaded' });
    assert.equal(response?.status(), 200, `${routePath} returns HTTP 200`);
    if (updateCheck) {
      assert.equal((await updateCheck).status(), 200, 'the app-update manager still polls its version endpoint after homepage hydration');
    }
    await page.waitForSelector('.nexora-site-header[role="banner"]');
    await page.evaluate(() => document.fonts?.ready);
    // The header switches between full and compact navigation after hydration
    // and a ResizeObserver measurement. Do not inspect the pre-measurement
    // desktop DOM (which temporarily contains the full nav) on slower routes.
    await page.locator('.nexora-site-header.has-measured-layout').waitFor({
      state: 'attached',
      timeout: 15000,
    });
    await page.waitForTimeout(80);

    const desktop = await page.evaluate(() => {
      const header = document.querySelector('.nexora-site-header');
      const inner = header?.querySelector('.nexora-site-header__inner');
      const crumb = document.querySelector('.nx-breadcrumbs');
      const sectioning = new Set(['ARTICLE', 'ASIDE', 'MAIN', 'NAV', 'SECTION']);
      const banners = [...document.querySelectorAll('header, [role="banner"]')].filter((node) =>
        node.getAttribute('role') === 'banner'
        || (node.tagName === 'HEADER' && !node.parentElement?.closest([...sectioning].map((name) => name.toLowerCase()).join(','))),
      );
      return {
        banners: banners.length,
        h1s: document.querySelectorAll('h1').length,
        breadcrumbs: document.querySelectorAll('.nx-breadcrumbs[aria-label="Breadcrumb"]').length,
        compact: header?.classList.contains('nexora-site-header--compact'),
        innerWidth: inner?.clientWidth ?? 0,
        innerScrollWidth: inner?.scrollWidth ?? 0,
        crumbRight: crumb?.getBoundingClientRect().right ?? 0,
        viewportWidth: window.innerWidth,
        documentWidth: document.documentElement.scrollWidth,
      };
    });
    assert.equal(desktop.banners, 1, `${routePath} has exactly one banner landmark`);
    assert.equal(desktop.h1s, 1, `${routePath} has one H1`);
    assert.equal(desktop.breadcrumbs, 1, `${routePath} has one labeled breadcrumb navigation`);
    const skipLink = page.locator('.public-skip-link, .sl-skip, .ngr-skip, .nexora-site-skip');
    assert.equal(await skipLink.count(), 1, `${routePath} provides one keyboard skip link`);
    const skipTarget = await skipLink.getAttribute('href');
    assert.ok(skipTarget?.startsWith('#') && await page.locator(skipTarget).count() === 1, `${routePath} skip link resolves to a real content target`);
    assert.ok(desktop.innerScrollWidth <= desktop.innerWidth + 1, `${routePath} desktop header has no horizontal overflow: ${JSON.stringify(desktop)}`);
    assert.ok(desktop.documentWidth <= desktop.viewportWidth + 1, `${routePath} desktop document has no horizontal overflow`);
    assert.ok(desktop.crumbRight <= desktop.viewportWidth + 1, `${routePath} desktop breadcrumb stays inside the viewport`);

    if (routePath === '/') {
      // At widths where the full navigation row cannot fit, the "More" disclosure
      // lives inside the compact drawer. Open the actual drawer before testing it;
      // never click a hidden summary from the collapsed menu.
      if (desktop.compact) {
        const desktopToggle = page.locator('.nexora-site-header__toggle');
        assert.equal(await desktopToggle.isVisible(), true, 'a compact desktop header exposes its menu toggle');
        await desktopToggle.click();
        await page.waitForFunction(() => document.querySelector('.nexora-site-header__toggle')?.getAttribute('aria-expanded') === 'true');
      }
      const more = page.locator('.nexora-site-header__overflow-disclosure');
      const summary = more.locator('summary');
      await summary.click();
      await page.waitForFunction(() => document.querySelector('.nexora-site-header__overflow-disclosure')?.open === true);
      assert.equal(await more.locator('a[href="/salon-growth"]').isVisible(), true, 'the native More disclosure exposes its grouped route links');
      await summary.focus();
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => document.querySelector('.nexora-site-header__overflow-disclosure')?.open === false);
      await page.waitForFunction(() => document.activeElement === document.querySelector('.nexora-site-header__overflow-toggle'));
      assert.ok(await summary.evaluate((node) => document.activeElement === node), 'Escape closes More and restores focus to its summary');
      if (desktop.compact) {
        await page.locator('.nexora-site-header__toggle').click();
        await page.waitForFunction(() => document.querySelector('.nexora-site-header__toggle')?.getAttribute('aria-expanded') === 'false');
      }
    }

    await page.setViewportSize({ width: 390, height: 844 });
    const layoutHandle = await page.waitForFunction(headerMeasurementDetails, true, { timeout: 10000 });
    const headerLayout = await layoutHandle.jsonValue();
    assert.equal(headerLayout.actualCompact, headerLayout.expectedCompact,
      `${routePath} measured responsive collapse: ${JSON.stringify(headerLayout)}`);
    assert.equal(headerLayout.actualCompactAction, headerLayout.expectedCompactAction,
      `${routePath} measured compact action: ${JSON.stringify(headerLayout)}`);
    const expectedCompactAt390 = await page.evaluate(() => {
      const header = document.querySelector('.nexora-site-header');
      const inner = header?.querySelector('.nexora-site-header__inner');
      const brand = header?.querySelector('.nexora-site-header__brand');
      const measuredRow = header?.querySelector('.nexora-site-header__measure');
      if (!inner || !brand || !measuredRow) return false;
      const style = window.getComputedStyle(inner);
      const rowGap = Number.parseFloat(style.getPropertyValue('--nsh-row-gap'))
        || Number.parseFloat(style.columnGap)
        || 0;
      const requiredWidth = brand.getBoundingClientRect().width + measuredRow.getBoundingClientRect().width + rowGap;
      return requiredWidth > inner.clientWidth + 0.5;
    });
    if (expectedCompactAt390) {
      await page.waitForFunction(() => document.querySelector('.nexora-site-header')?.classList.contains('nexora-site-header--compact'));
    }
    const mobile = await page.evaluate(() => {
      const header = document.querySelector('.nexora-site-header');
      const inner = header?.querySelector('.nexora-site-header__inner');
      const crumb = document.querySelector('.nx-breadcrumbs');
      return {
        compact: header?.classList.contains('nexora-site-header--compact') ?? false,
        innerWidth: inner?.clientWidth ?? 0,
        innerScrollWidth: inner?.scrollWidth ?? 0,
        crumbRight: crumb?.getBoundingClientRect().right ?? 0,
        viewportWidth: window.innerWidth,
        documentWidth: document.documentElement.scrollWidth,
      };
    });
    assert.equal(mobile.compact, expectedCompactAt390, `${routePath} header collapses when its measured row cannot fit at 390px`);
    assert.ok(mobile.innerScrollWidth <= mobile.innerWidth + 1, `${routePath} header has no horizontal overflow at 390px`);
    assert.ok(mobile.documentWidth <= mobile.viewportWidth + 1, `${routePath} mobile document has no horizontal overflow`);
    assert.ok(mobile.crumbRight <= mobile.viewportWidth + 1, `${routePath} mobile breadcrumb stays inside the viewport`);
    if (routePath === '/salon-onboarding/') {
      // This route renders its dedicated OnboardingLanding hero, not the shared
      // .nxh-hero markup used by /salon-growth and the rewards pages.
      const primary = page.locator('main a[href="#templates"]').first();
      await primary.waitFor({ state: 'attached' });
      assert.ok((await primary.textContent())?.includes('Explore Salon Designs'),
        'the onboarding hero links to the actual salon-template section');
      assert.equal(await primary.getAttribute('href'), '#templates');
      assert.equal(await page.locator('#templates').count(), 1, 'the onboarding hero CTA resolves to its template section');
    }
    if (routePath === '/salon-growth/') {
      const primary = page.locator('.nxh-hero__actions .nxh-btn--primary');
      assert.ok((await primary.textContent())?.includes('Explore Salon Growth'));
      assert.equal(await primary.getAttribute('href'), '#growth');
      assert.equal(await page.locator('#growth').count(), 1, 'the salon-growth hero CTA resolves to its growth section');
    }
    if (routePath === '/growth-partner-rewards/') {
      const actions = page.locator('.ngr-hero__actions');
      const partnerRegistration = actions.locator('.ngr-btn--gold');
      assert.equal(await partnerRegistration.getAttribute('href'), 'https://nexora-beauty-network.templateapp67.chatgpt.site');
      assert.equal(await partnerRegistration.getAttribute('target'), '_blank');
      assert.match(await partnerRegistration.getAttribute('rel') ?? '', /\bnoopener\b/);
      assert.match(await partnerRegistration.getAttribute('rel') ?? '', /\bnoreferrer\b/);
      assert.ok((await actions.locator('.ngr-btn--gold').textContent())?.includes('Become a Nexora Growth Partner'));
      assert.equal(await actions.getByRole('link', { name: 'Explore Reward Milestones' }).getAttribute('href'), '#reward-journey');
      assert.equal(await actions.getByRole('link', { name: 'How Partner Earnings Work' }).getAttribute('href'), '#partner-earnings');
      assert.equal(await page.locator('#reward-journey').count(), 1, 'the rewards CTA resolves to its journey');
    }
    if (routePath === '/partner-rewards/') {
      const actions = page.locator('.npa-hero-actions');
      assert.equal(await actions.locator('.npa-button-gold').getAttribute('href'), '#npa-registration');
      assert.equal(await actions.locator('.npa-button-outline').getAttribute('href'), '#npa-rewards');
      assert.equal(await page.locator('#npa-registration').count(), 1, 'the awards CTA resolves to registration');
      assert.equal(await page.locator('#npa-rewards').count(), 1, 'the rewards CTA resolves to the rewards section');
    }
    if (routePath === '/salon-onboarding/') {
      // Onboarding uses its own full-bleed hero, not the shared .nxh-hero
      // component. Its copy is the first grid column and its preview card is
      // deliberately hidden below the lg breakpoint.
      const onboardingLayout = await page.evaluate(() => {
        const heading = document.querySelector('#nxe-hero-title');
        const copy = heading?.parentElement;
        const grid = copy?.parentElement;
        const preview = grid?.children[1] ?? null;
        const breadcrumb = document.querySelector('.nx-breadcrumbs');
        const pageShell = document.querySelector('.min-h-screen.bg-white');
        return {
          viewportWidth: window.innerWidth,
          copyWidth: copy?.getBoundingClientRect().width ?? 0,
          previewDisplay: preview ? window.getComputedStyle(preview).display : 'missing',
          breadcrumbColor: breadcrumb ? window.getComputedStyle(breadcrumb).color : '',
          breadcrumbBackground: pageShell ? window.getComputedStyle(pageShell).backgroundColor : '',
        };
      });
      assert.ok(onboardingLayout.copyWidth >= onboardingLayout.viewportWidth - 80,
        `${routePath} onboarding copy uses the full mobile column: ${JSON.stringify(onboardingLayout)}`);
      assert.equal(onboardingLayout.previewDisplay, 'none',
        'The desktop-only phone preview stays hidden on mobile onboarding');
      const channels = (value) => value.match(/\d+(?:\.\d+)?/g)?.slice(0, 3).map(Number) ?? [];
      const luminance = (rgb) => rgb.map((channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      }).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
      const foreground = channels(onboardingLayout.breadcrumbColor);
      const background = channels(onboardingLayout.breadcrumbBackground);
      assert.equal(background.length, 3, 'Onboarding breadcrumb page background is measurable');
      assert.equal(foreground.length, 3, 'Onboarding breadcrumb text color is measurable');
      const contrast = (Math.max(luminance(foreground), luminance(background)) + 0.05)
        / (Math.min(luminance(foreground), luminance(background)) + 0.05);
      assert.ok(contrast >= 4.5,
        `${routePath} breadcrumb meets WCAG AA against its actual light page background (${contrast.toFixed(2)}:1)`);
    }
    if (routePath === '/salon-growth/') {
      const ecosystemLayout = await page.evaluate(() => {
        const copy = document.querySelector('.nxh-hero__copy');
        const visual = document.querySelector('.nxh-hero__visual');
        const breadcrumb = document.querySelector('.nxh-hero .nx-breadcrumbs');
        return {
          viewportWidth: window.innerWidth,
          copyWidth: copy?.getBoundingClientRect().width ?? 0,
          copyBottom: copy?.getBoundingClientRect().bottom ?? 0,
          visualTop: visual?.getBoundingClientRect().top ?? 0,
          breadcrumbColor: breadcrumb ? window.getComputedStyle(breadcrumb).color : '',
        };
      });
      assert.ok(ecosystemLayout.copyWidth >= ecosystemLayout.viewportWidth - 80,
        `${routePath} ecosystem hero copy uses the full mobile column`);
      assert.ok(ecosystemLayout.visualTop >= ecosystemLayout.copyBottom - 1,
        `${routePath} ecosystem preview stacks below, not beside, the copy on phones`);
      const textColor = ecosystemLayout.breadcrumbColor.match(/\d+(?:\.\d+)?/g)?.slice(0, 3).map(Number) ?? [];
      const luminance = (rgb) => rgb.map((channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      }).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
      assert.equal(textColor.length, 3, 'Salon growth breadcrumb text color is measurable');
      const contrast = (luminance(textColor) + 0.05) / (luminance([36, 26, 56]) + 0.05);
      assert.ok(contrast >= 4.5,
        `${routePath} dark-hero breadcrumb text meets WCAG AA contrast (${contrast.toFixed(2)}:1)`);
    }

    // 375px is the width most paid social traffic actually lands on (iPhone SE /
    // 13 mini logical width), so the phone contract is asserted here as well
    // instead of relying on 320 and 390 alone. Every measurement below is
    // structural: numbers, tag names and truncated class lists, never page text.
    await page.setViewportSize({ width: 375, height: 812 });
    const phoneLayoutHandle = await page.waitForFunction(headerMeasurementDetails, true, { timeout: 10000 });
    const phoneLayout = await phoneLayoutHandle.jsonValue();
    assert.equal(phoneLayout.actualCompact, phoneLayout.expectedCompact,
      `${routePath} measured responsive collapse at 375px: ${JSON.stringify(phoneLayout)}`);
    assert.equal(phoneLayout.actualCompactAction, phoneLayout.expectedCompactAction,
      `${routePath} measured compact action at 375px: ${JSON.stringify(phoneLayout)}`);
    const phone = await page.evaluate(() => {
      const VIEWPORT = window.innerWidth;
      const TEXT_FLOOR_PX = 12;
      const REACH_FLOOR_PX = 44;
      const AA_FLOOR_PX = 24;
      // Design-system actions whose CSS declares a 44px minimum height.
      const ACTION_44 = [
        'a[class*="nx-home-btn"]', '.nx-home-icon-btn',
        '.nexora-site-header__toggle', '.nexora-site-header__primary',
        '.nexora-site-header__secondary', '.nexora-site-header__login',
        '.nexora-site-header__compact-primary', '.npa-button', '.ngr-btn',
        '.npa-form input:not([type="checkbox"])', '.npa-form select', '.npa-form textarea',
        'input[type="search"]',
      ].join(',');
      const STRICT_TARGETS = ACTION_44;
      // Every other component target: WCAG 2.2 AA minimum target size.
      const COMPONENT_24 = 'button, [role="button"], .nxh-btn, a[class*="npa-button"], a[class*="ngr-btn"]';

      const isVisible = (element) => {
        if (!element) return false;
        const rect = element.getBoundingClientRect();
        if (rect.width <= 1 || rect.height <= 1) return false;
        const style = window.getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
        if (style.clipPath !== 'none') return false;
        if (Number(style.opacity) === 0) return false;
        if (element.closest('[inert], [aria-hidden="true"]')) return false;
        return true;
      };
      const describe = (element) => {
        const className = typeof element.className === 'string'
          ? element.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.')
          : '';
        return element.tagName.toLowerCase() + (className ? '.' + className : '');
      };
      const measureText = (root) => {
        if (!root) return { min: null, below: 0, counted: 0, worst: '' };
        let min = Infinity;
        let below = 0;
        let counted = 0;
        let worst = '';
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
          acceptNode: (node) => (node.nodeValue && node.nodeValue.trim()
            ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
        });
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const element = node.parentElement;
          if (!element || !isVisible(element)) continue;
          const size = Number.parseFloat(window.getComputedStyle(element).fontSize) || 0;
          if (!size) continue;
          counted += 1;
          if (size < min) {
            min = size;
            worst = describe(element);
          }
          if (size < TEXT_FLOOR_PX) below += 1;
        }
        return { min: Number.isFinite(min) ? Number(min.toFixed(2)) : null, below, counted, worst };
      };
      const measureTargets = (selector) => {
        let checked = 0;
        const below44 = [];
        const below24 = [];
        let smallest = null;
        for (const element of document.querySelectorAll(selector)) {
          if (!isVisible(element)) continue;
          const rect = element.getBoundingClientRect();
          checked += 1;
          const side = Math.min(rect.width, rect.height);
          smallest = smallest === null ? Number(side.toFixed(2)) : Math.min(smallest, Number(side.toFixed(2)));
          if (side < REACH_FLOOR_PX - 0.5 && below44.length < 5) {
            below44.push({ element: describe(element), width: Math.round(rect.width), height: Math.round(rect.height) });
          }
          if (side < AA_FLOOR_PX - 0.5 && below24.length < 5) {
            below24.push({ element: describe(element), width: Math.round(rect.width), height: Math.round(rect.height) });
          }
        }
        return { checked, smallest, below44, below24 };
      };

      const header = document.querySelector('.nexora-site-header');
      const inner = header?.querySelector('.nexora-site-header__inner');
      const crumb = document.querySelector('.nx-breadcrumbs');
      const compactAction = header?.querySelector('.nexora-site-header__compact-primary');
      const compactActionVisible = Boolean(header?.classList.contains('has-compact-action'))
        && isVisible(compactAction);
      const headerActions = [...(header?.querySelectorAll('.nexora-site-header__inner a, .nexora-site-header__inner button') ?? [])]
        .filter(isVisible)
        .map((element) => {
          const rect = element.getBoundingClientRect();
          return {
            element: describe(element),
            left: Number(rect.left.toFixed(2)),
            right: Number(rect.right.toFixed(2)),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          };
        });
      const headerPrimary = header?.querySelector('a.nexora-site-header__primary') ?? null;
      const headerPrimaryInMenu = Boolean(header?.querySelector('.nexora-site-header__menu a.nexora-site-header__primary'));

      const banner = header;
      const headerShell = ['.nx-breadcrumbs', '.public-skip-link', '.sl-skip', '.ngr-skip', '.nexora-site-skip']
        .map((selector) => document.querySelector(selector))
        .filter(Boolean);
      const shellText = [banner, ...headerShell].reduce((acc, root) => {
        const stats = measureText(root);
        if (stats.min === null) return acc;
        return {
          min: acc.min === null ? stats.min : Math.min(acc.min, stats.min),
          below: acc.below + stats.below,
          counted: acc.counted + stats.counted,
          worst: acc.min === null || stats.min < acc.min ? stats.worst : acc.worst,
        };
      }, { min: null, below: 0, counted: 0, worst: '' });

      const main = document.querySelector('main') || document.body;
      const heroAction = [...document.querySelectorAll(
        '.nxh-hero__actions a, .npa-hero-actions a, .ngr-hero__actions a, main a.nx-home-btn, main .nx-home-btn--primary',
      )].find(isVisible) || null;
      const heroActionRect = heroAction?.getBoundingClientRect() ?? null;

      const poster = document.querySelector('img[src*="top-salon-jaipur-awards"]');
      const posterRect = poster?.getBoundingClientRect() ?? null;

      return {
        viewportWidth: VIEWPORT,
        documentWidth: document.documentElement.scrollWidth,
        innerWidth: inner?.clientWidth ?? 0,
        innerScrollWidth: inner?.scrollWidth ?? 0,
        crumbRight: crumb?.getBoundingClientRect().right ?? 0,
        compact: Boolean(header?.classList.contains('nexora-site-header--compact')),
        toggleVisible: isVisible(header?.querySelector('.nexora-site-header__toggle')),
        compactActionVisible,
        compactActionRight: compactActionVisible ? compactAction.getBoundingClientRect().right : null,
        headerActions,
        headerPrimary: headerPrimary
          ? { visible: isVisible(headerPrimary), reachableInMenu: headerPrimaryInMenu }
          : null,
        headerPrimaryRight: headerPrimary && isVisible(headerPrimary)
          ? Number(headerPrimary.getBoundingClientRect().right.toFixed(2)) : null,
        heroAction: heroActionRect
          ? { element: describe(heroAction), right: Number(heroActionRect.right.toFixed(2)) }
          : null,
        targets44: measureTargets(ACTION_44),
        targets24: measureTargets(COMPONENT_24),
        recordedTargets: (() => {
          let checked = 0;
          let smallest = null;
          let below44 = 0;
          for (const element of document.querySelectorAll('a, button, input, select, textarea, [role="button"], summary')) {
            if (element.matches(STRICT_TARGETS) || !isVisible(element)) continue;
            const rect = element.getBoundingClientRect();
            const side = Math.min(rect.width, rect.height);
            checked += 1;
            smallest = smallest === null ? Number(side.toFixed(2)) : Math.min(smallest, Number(side.toFixed(2)));
            if (side < REACH_FLOOR_PX - 0.5) below44 += 1;
          }
          return { checked, smallest, below44 };
        })(),
        shellText,
        mainText: measureText(main),
        poster: posterRect
          ? {
              width: Number(posterRect.width.toFixed(2)),
              right: Number(posterRect.right.toFixed(2)),
              left: Number(posterRect.left.toFixed(2)),
              containerWidth: poster.parentElement?.clientWidth ?? 0,
              declaredWidth: Number(poster.getAttribute('width')) || 0,
            }
          : null,
      };
    });

    // 1 · No horizontal scroll, and the header row and breadcrumb stay inside it.
    assert.equal(phone.viewportWidth, 375, `${routePath} 375px viewport is applied`);
    assert.ok(phone.documentWidth <= phone.viewportWidth + 1,
      `${routePath} 375px document has no horizontal overflow (document ${phone.documentWidth}px vs viewport ${phone.viewportWidth}px)`);
    assert.ok(phone.innerScrollWidth <= phone.innerWidth + 1,
      `${routePath} 375px header has no horizontal overflow (inner ${phone.innerScrollWidth}px vs ${phone.innerWidth}px)`);
    assert.ok(phone.crumbRight <= phone.viewportWidth + 1,
      `${routePath} 375px breadcrumb stays inside the viewport (right ${Math.round(phone.crumbRight)}px vs ${phone.viewportWidth}px)`);

    // 2 · The header and its call to action stay reachable at the ad width.
    assert.equal(phone.toggleVisible || !phone.compact, true,
      `${routePath} 375px header exposes either its menu toggle or its inline navigation`);
    // Every header control that is on screen at this width must sit inside it;
    // a route whose header has no primary action simply contributes fewer items.
    const headerOutside = phone.headerActions.filter((item) =>
      item.left < -1 || item.right > phone.viewportWidth + 1);
    assert.deepEqual(headerOutside, [],
      `${routePath} 375px header controls stay inside the viewport (${JSON.stringify(headerOutside)})`);
    assert.ok(phone.headerActions.length >= 1, `${routePath} 375px header keeps at least one reachable control`);
    if (phone.headerPrimary) {
      // Visible in the top row, or present in the menu the toggle opens.
      assert.equal(phone.headerPrimary.visible || phone.headerPrimary.reachableInMenu, true,
        `${routePath} 375px header primary action is visible or reachable from the menu`);
      if (phone.headerPrimary.visible) {
        assert.ok(phone.headerPrimaryRight <= phone.viewportWidth + 1,
          `${routePath} 375px header primary action stays inside the viewport (right ${Math.round(phone.headerPrimaryRight)}px vs ${phone.viewportWidth}px)`);
      }
    }
    if (phone.compactActionVisible) {
      assert.ok(phone.compactActionRight <= phone.viewportWidth + 1,
        `${routePath} 375px compact header action stays inside the viewport (right ${Math.round(phone.compactActionRight)}px vs ${phone.viewportWidth}px)`);
    }
    if (phone.heroAction) {
      assert.ok(phone.heroAction.right <= phone.viewportWidth + 1,
        `${routePath} 375px hero action stays inside the viewport (${phone.heroAction.element} right ${phone.heroAction.right}px vs ${phone.viewportWidth}px)`);
    }

    // 3 · Tap targets: the design-system actions keep their 44px minimum, and no
    // component target drops below the WCAG 2.2 AA minimum of 24px.
    // A text-only page (the privacy notice, for example) can legitimately carry no
    // action at this width; the homepage must measure its header, hero and card
    // actions, so the strict set cannot silently become empty where it matters.
    if (routePath === '/') {
      assert.ok(phone.targets44.checked >= 3,
        `/ 375px measures the header, hero and card actions (${phone.targets44.checked} found)`);
    }
    if (phone.targets44.checked === 0) {
      console.log(JSON.stringify({ width: 375, route: routePath, note: 'no design-system action at this width', compact: phone.compact }));
    }
    assert.equal(phone.targets44.below44.length, 0,
      `${routePath} 375px design-system actions keep a 44px target (${JSON.stringify(phone.targets44.below44)})`);
    assert.equal(phone.targets24.below24.length, 0,
      `${routePath} 375px component targets keep a 24px minimum (${JSON.stringify(phone.targets24.below24)})`);

    // 4 · Type floor. The shared shell is held to 12px on every route; the
    // homepage main column is too, because it owns the public type scale. Legacy
    // marketing micro-labels elsewhere are recorded rather than failed here so a
    // layout regression cannot be confused with inherited copy styling.
    assert.ok(phone.shellText.counted > 0,
      `${routePath} 375px measures visible text in the shared shell (${phone.shellText.counted} node(s))`);
    assert.equal(Number(phone.shellText.min) >= 12, true,
      `${routePath} 375px shared shell text stays at or above 12px (min ${phone.shellText.min}px on ${phone.shellText.worst})`);
    if (routePath === '/') {
      assert.ok(phone.mainText.counted > 0,
        `/ 375px measures visible text in the main column (${phone.mainText.counted} node(s))`);
      assert.equal(Number(phone.mainText.min) >= 12, true,
        `${routePath} 375px main column text stays at or above 12px (min ${phone.mainText.min}px on ${phone.mainText.worst})`);
    } else if ((phone.mainText.min !== null && Number(phone.mainText.min) < 12)
      || phone.recordedTargets.below44 > 0) {
      // Recorded, not asserted: these pages still carry legacy micro-labels and
      // text links smaller than the design-system floor. The numbers are logged so
      // a regression is visible without failing a page this change doesn't own.
      console.log(JSON.stringify({
        width: 375,
        route: routePath,
        note: 'below the 12px type floor or the 44px reach target (recorded, not asserted)',
        minTextPx: phone.mainText.min,
        minTextElement: phone.mainText.worst,
        textNodesBelowFloor: phone.mainText.below,
        textNodesMeasured: phone.mainText.counted,
        otherTargetsBelow44: phone.recordedTargets.below44,
        otherTargetsMeasured: phone.recordedTargets.checked,
        otherSmallestTargetPx: phone.recordedTargets.smallest,
      }));
    }

    // 5 · The 1600px awards poster is the widest intrinsic asset on the homepage,
    // so its box is checked against the viewport and its own container.
    if (routePath === '/') {
      assert.ok(phone.poster, 'the homepage still renders the awards poster at 375px');
      assert.ok(phone.poster.width <= phone.poster.containerWidth + 1,
        `375px awards poster stays inside its container (${phone.poster.width}px vs container ${phone.poster.containerWidth}px)`);
      assert.ok(phone.poster.right <= phone.viewportWidth + 1,
        `375px awards poster stays inside the viewport (right ${phone.poster.right}px vs ${phone.viewportWidth}px)`);
      assert.ok(phone.poster.left >= -1, `375px awards poster starts inside the viewport (left ${phone.poster.left}px)`);
      assert.equal(phone.poster.declaredWidth, 1600,
        'the awards poster still declares its 1600px intrinsic width so the box stays reserved');
    }

    // A narrow phone width exercises the compact navigation on every route,
    // including pages whose intentionally shorter header still fits at 390px.
    await page.setViewportSize({ width: 320, height: 740 });
    await page.waitForFunction(headerMeasurementDetails, true, { timeout: 10000 });
    assert.ok(await page.locator('.nexora-site-header').evaluate((header) => header.classList.contains('nexora-site-header--compact')), `${routePath} collapses the navigation at 320px`);
    const narrow = await page.evaluate(() => {
      const header = document.querySelector('.nexora-site-header');
      const inner = header?.querySelector('.nexora-site-header__inner');
      const crumb = document.querySelector('.nx-breadcrumbs');
      return {
        innerWidth: inner?.clientWidth ?? 0,
        innerScrollWidth: inner?.scrollWidth ?? 0,
        crumbRight: crumb?.getBoundingClientRect().right ?? 0,
        viewportWidth: window.innerWidth,
        documentWidth: document.documentElement.scrollWidth,
      };
    });
    assert.ok(
      narrow.innerScrollWidth <= narrow.innerWidth + 1,
      // Numbers and the route only, so the bounded CI summary can locate it.
      `${routePath} compact header has no horizontal overflow at 320px `
        + `(inner ${narrow.innerScrollWidth}px vs ${narrow.innerWidth}px)`,
    );
    assert.ok(
      narrow.documentWidth <= narrow.viewportWidth + 1,
      // Structural numbers only (no page text): the CI summary names the route
      // and the measured widths so a width regression can be located without
      // the blocked job log.
      `${routePath} narrow mobile document has no horizontal overflow `
        + `(document ${narrow.documentWidth}px vs viewport ${narrow.viewportWidth}px)`,
    );
    assert.ok(narrow.crumbRight <= narrow.viewportWidth + 1, `${routePath} narrow mobile breadcrumb stays inside the viewport`);

    const toggle = page.locator('.nexora-site-header__toggle');
    assert.equal(await toggle.isVisible(), true, `${routePath} shows its compact menu toggle`);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('.nexora-site-header__menu').getAttribute('aria-hidden'), 'true');
    assert.equal(await page.locator('.nexora-site-header__menu').getAttribute('inert'), '');
    assert.equal(await toggle.getAttribute('aria-controls'), await page.locator('.nexora-site-header__menu').getAttribute('id'));

    await toggle.click();
    await page.waitForFunction(() => document.querySelector('.nexora-site-header__toggle')?.getAttribute('aria-expanded') === 'true');
    assert.equal(await page.locator('.nexora-site-header__menu').isVisible(), true, `${routePath} opens the compact menu`);
    assert.ok(await page.locator('.nexora-site-header__menu').evaluate((menu) => menu.scrollWidth <= menu.clientWidth + 1), `${routePath} mobile menu has no horizontal overflow`);
    assert.equal(await page.locator('.nexora-site-header__menu').getAttribute('aria-hidden'), null);
    assert.equal(await page.locator('.nexora-site-header__menu').getAttribute('inert'), null);
    await page.waitForFunction(() => Boolean(document.activeElement?.closest('.nexora-site-header__nav')));
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('.nexora-site-header__toggle')?.getAttribute('aria-expanded') === 'false');
    await page.waitForFunction(() => document.activeElement === document.querySelector('.nexora-site-header__toggle'));
    assert.ok(await toggle.evaluate((node) => document.activeElement === node), `${routePath} Escape returns focus to the menu toggle`);
  }

  activeRoute = '/ hover-card interaction audit';
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(new URL('/', origin).toString(), { waitUntil: 'domcontentloaded' });
  const hoverTrigger = page.locator('.public-homepage__template-preview [data-nx-hover-card-trigger]');
  const hoverPanel = page.locator('.nx-hover-card__panel');
  // Focus and portal state are DOM conditions, not animation progress.
  // Poll on a timer so loaded headless renderers need not deliver a new frame.
  const waitForPositionedPanel = async (panel, timeout) => {
    const id = await panel.getAttribute('id');
    await page.waitForFunction((panelId) => {
      const element = document.getElementById(panelId);
      const floating = element?.closest('.nx-hover-card__floating');
      return Boolean(element && floating && !floating.hidden && floating.dataset.positioned === 'true'
        && element.getClientRects().length && getComputedStyle(element).visibility === 'visible');
    }, id, { timeout, polling: 50 });
    assert.equal(await panel.isVisible(), true, 'the positioned preview panel is visible');
  };
  // The portal is created by a React effect, so attachment proves hydration
  // completed before pointer/keyboard interactions against prerendered HTML.
  await hoverPanel.waitFor({ state: 'attached', timeout: 10000 });
  assert.equal(await hoverTrigger.getAttribute('aria-expanded'), 'false', 'the homepage link preview starts closed');
  assert.equal(await hoverTrigger.getAttribute('aria-controls') !== null, true, 'the preview trigger exposes its controlled card');
  assert.equal(await hoverTrigger.getAttribute('aria-keyshortcuts'), 'ArrowDown', 'the trigger advertises the explicit keyboard key for entering the card');
  assert.equal(await hoverTrigger.getAttribute('aria-describedby'), null, 'a rich preview is not flattened into the trigger description');
  assert.equal(await hoverPanel.isVisible(), false, 'the preview remains hidden before hover or focus');

  // Measure the browser's actual pointer-to-open interval. A Node-side sleep
  // can overshoot on a busy CI runner and incorrectly assert an already-open
  // card is still closed; DOM event timestamps keep the minimum-delay check.
  await hoverTrigger.evaluate((trigger) => {
    const wrapper = trigger.closest('.nx-hover-card');
    const probe = { entered: null, opened: null };
    window.__nexoraOpenProbe = probe;
    wrapper.addEventListener('pointerover', () => { probe.entered = performance.now(); }, { once: true, capture: true });
    const observer = new MutationObserver(() => {
      if (trigger.getAttribute('aria-expanded') === 'true') {
        probe.opened = performance.now();
        observer.disconnect();
      }
    });
    observer.observe(trigger, { attributes: true, attributeFilter: ['aria-expanded'] });
  });
  await hoverTrigger.hover();
  await waitForPositionedPanel(hoverPanel, 10000);
  const openProbe = await page.evaluate(() => window.__nexoraOpenProbe);
  assert.ok(openProbe.entered !== null && openProbe.opened !== null, 'pointer and open events were observed');
  assert.ok(openProbe.opened - openProbe.entered >= 300, 'pointer hover observes the configured minimum open delay');
  assert.ok((await hoverPanel.textContent())?.includes('16 designs across 15 categories'), 'the card previews the destination link');
  assert.equal(await hoverPanel.locator('a[href="/salon-onboarding#templates"]').count(), 1, 'the preview action remains an ordinary keyboard-reachable link');
  assert.equal(await hoverPanel.evaluate((node) => getComputedStyle(node).transitionDuration), '0s', 'reduced-motion preference disables the card animation');
  assert.equal(await hoverPanel.evaluate((node) => getComputedStyle(node).backgroundColor), 'rgb(255, 255, 255)', 'the light appearance uses the light theme surface');
  await hoverPanel.hover();
  await page.waitForTimeout(320);
  assert.equal(await hoverPanel.isVisible(), true, 'moving the pointer from the trigger into the card keeps it open');
  await hoverPanel.evaluate((panel) => {
    const floating = panel.closest('.nx-hover-card__floating');
    const probe = { left: null, closed: null };
    window.__nexoraCloseProbe = probe;
    floating.addEventListener('pointerleave', () => { probe.left = performance.now(); }, { once: true });
    const observer = new MutationObserver(() => {
      if (floating.hasAttribute('hidden')) {
        probe.closed = performance.now();
        observer.disconnect();
      }
    });
    observer.observe(floating, { attributes: true, attributeFilter: ['hidden'] });
  });
  await page.mouse.move(2, 900);
  await page.waitForFunction(() => document.querySelector('.nx-hover-card__panel')?.closest('.nx-hover-card__floating')?.hasAttribute('hidden'));
  const closeProbe = await page.evaluate(() => window.__nexoraCloseProbe);
  assert.ok(closeProbe.left !== null && closeProbe.closed !== null, 'pointer-leave and close events were observed');
  assert.ok(closeProbe.closed - closeProbe.left >= 200, 'the card retains its pointer-leave grace period');
  assert.equal(await hoverPanel.isVisible(), false, 'the card closes after the pointer leaves both trigger and card');
  await hoverTrigger.hover();
  await waitForPositionedPanel(hoverPanel, 1500);
  await hoverPanel.hover();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('.nx-hover-card__panel')?.closest('.nx-hover-card__floating')?.hasAttribute('hidden'));
  await page.waitForTimeout(300);
  assert.equal(await hoverPanel.isVisible(), false, 'Escape dismisses the card without reopening under the pointer');
  await page.mouse.move(2, 900);

  // Keyboard focus opens immediately, and ArrowDown enters the card's link.
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  let focusedPreviewTrigger = false;
  for (let index = 0; index < 40; index += 1) {
    if (await hoverTrigger.evaluate((node) => document.activeElement === node)) {
      focusedPreviewTrigger = true;
      break;
    }
    await page.keyboard.press('Tab');
  }
  assert.equal(focusedPreviewTrigger, true, 'the preview link is reachable in the normal tab order');
  await page.waitForFunction(
    () => document.querySelector('.public-homepage__template-preview [data-nx-hover-card-trigger]')?.getAttribute('aria-expanded') === 'true',
    null,
    { timeout: 4000, polling: 50 },
  );
  assert.equal(await hoverTrigger.getAttribute('aria-expanded'), 'true', 'keyboard focus expands the preview trigger');
  await waitForPositionedPanel(hoverPanel, 1500);
  // A positioned preview must hand off focus in the key event, even if the
  // next animation frame is delayed by the rest of the homepage.
  await page.evaluate(() => {
    window.__nexoraArrowFocusInKeyEvent = { positioned: false, focused: false };
    window.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown') {
        const floating = document.querySelector('.nx-hover-card__floating');
        window.__nexoraArrowFocusInKeyEvent.positioned = floating?.dataset.positioned === 'true' && !floating.hidden;
      }
    }, { once: true, capture: true });
    window.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown') {
        window.__nexoraArrowFocusInKeyEvent.focused = document.activeElement === document.querySelector('.nx-hover-card__panel a[href="/salon-onboarding#templates"]');
      }
    }, { once: true });
  });
  await hoverTrigger.press('ArrowDown');
  const arrowFocus = await page.evaluate(() => window.__nexoraArrowFocusInKeyEvent);
  if (arrowFocus.positioned) {
    assert.equal(arrowFocus.focused, true, 'ArrowDown transfers focus without waiting for a rendering frame');
  }
  await page.waitForFunction(
    () => document.activeElement === document.querySelector('.nx-hover-card__panel a[href="/salon-onboarding#templates"]'),
    null,
    { timeout: 1500, polling: 50 },
  );
  assert.equal(await hoverPanel.locator('a[href="/salon-onboarding#templates"]').evaluate((node) => document.activeElement === node), true, 'ArrowDown moves keyboard focus into interactive preview content');
  // A late browser/layout scroll must not steal keyboard focus. The existing
  // wheel and touch tests below separately prove intentional scroll dismisses.
  await page.waitForTimeout(250);
  await page.evaluate(() => window.dispatchEvent(new Event('scroll')));
  assert.equal(await hoverPanel.locator('a[href="/salon-onboarding#templates"]').evaluate((node) => document.activeElement === node), true, 'late browser scrolling preserves keyboard focus inside the preview');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('.nx-hover-card__panel')?.closest('.nx-hover-card__floating')?.hasAttribute('hidden'));
  assert.equal(await hoverTrigger.evaluate((node) => document.activeElement === node), true, 'Escape returns focus to the trigger after focus entered the card');
  // An explicit ArrowDown can also reopen a dismissed preview and must move
  // focus after the hidden portal has been positioned again.
  await hoverTrigger.press('ArrowDown');
  await page.waitForFunction(
    () => document.activeElement === document.querySelector('.nx-hover-card__panel a[href="/salon-onboarding#templates"]'),
    null,
    { timeout: 1500, polling: 50 },
  );
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('.nx-hover-card__panel')?.closest('.nx-hover-card__floating')?.hasAttribute('hidden'));
  assert.equal(await hoverTrigger.evaluate((node) => document.activeElement === node), true, 'Escape restores focus after explicit keyboard reopening');
  // Leave and re-enter by keyboard so the preview is open with focus on its trigger.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await page.waitForFunction(
    () => document.querySelector('.public-homepage__template-preview [data-nx-hover-card-trigger]')?.getAttribute('aria-expanded') === 'true',
    null,
    { timeout: 3000, polling: 50 },
  );
  await page.locator('body').evaluate((node) => {
    node.dispatchEvent(new WheelEvent('wheel', { deltaY: 420, bubbles: true, cancelable: true }));
  });
  await page.waitForFunction(
    () => document.querySelector('.nx-hover-card__panel')?.closest('.nx-hover-card__floating')?.hasAttribute('hidden'),
    null,
    { timeout: 1500, polling: 50 },
  );
  assert.equal(await hoverTrigger.getAttribute('aria-expanded'), 'false', 'a subsequent user wheel event dismisses the preview while keyboard focus remains');
  assert.equal(await hoverTrigger.evaluate((node) => document.activeElement === node), true, 'wheel dismissal keeps focus on the preview trigger');

  // Touch scrolling must dismiss the preview too, after a fresh keyboard focus.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await page.waitForFunction(
    () => document.querySelector('.public-homepage__template-preview [data-nx-hover-card-trigger]')?.getAttribute('aria-expanded') === 'true',
    null,
    { timeout: 3000, polling: 50 },
  );
  await page.locator('body').evaluate((node) => {
    node.dispatchEvent(new Event('touchmove', { bubbles: true, cancelable: true }));
  });
  await page.waitForFunction(
    () => document.querySelector('.nx-hover-card__panel')?.closest('.nx-hover-card__floating')?.hasAttribute('hidden'),
    null,
    { timeout: 1500, polling: 50 },
  );
  assert.equal(await hoverTrigger.getAttribute('aria-expanded'), 'false', 'a subsequent touchmove event dismisses the preview');

  // Exercise the Laneway mobile drawer at the tablet breakpoint and verify tab semantics.
  await page.setViewportSize({ width: 900, height: 1000 });
  await page.goto(new URL('/', origin).toString(), { waitUntil: 'domcontentloaded' });
  const laneway = page.locator('.hd-laneway');
  await page.locator('.hd-laneway[data-laneway-controls-ready]').waitFor({ state: 'attached', timeout: 10000 });
  // This audit uses a real reduced-motion browser. The decorative city
  // must not consume graphics resources or start a continuous camera loop.
  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
  await laneway.locator('#city').waitFor({ state: 'hidden', timeout: 10000 });
  assert.equal(await laneway.locator('#city').isVisible(), false, 'reduced motion uses the static sky rather than a moving WebGL canvas');
  const menuButton = laneway.locator('.burger');
  await menuButton.waitFor({ state: 'visible', timeout: 3000 });
  const mobileMenu = laneway.locator('.mobile-menu');
  assert.equal(await page.evaluate(() => window.innerWidth), 900, 'the menu regression runs at the inclusive 900px CSS breakpoint');
  assert.equal(await menuButton.isEnabled(), true, 'the menu trigger is enabled after the Laneway controls-ready signal');
  assert.equal(await menuButton.getAttribute('aria-expanded'), 'false', 'the mobile menu starts closed');
  await menuButton.click();
  await page.waitForFunction(() => document.querySelector('.hd-laneway #mobileMenu')?.hidden === false, null, { timeout: 1500, polling: 50 });
  assert.equal(await menuButton.getAttribute('aria-expanded'), 'true', 'mobile navigation button exposes its expanded state at 900px');
  assert.equal(await mobileMenu.getByRole('link', { name: 'Platform' }).getAttribute('href'), '/salon-os#platform');
  assert.equal(await mobileMenu.getByRole('link', { name: 'Templates' }).getAttribute('href'), '/salon-onboarding#templates');
  assert.equal(await mobileMenu.getByRole('link', { name: 'Pricing' }).getAttribute('href'), '/pricing');
  await mobileMenu.getByRole('link', { name: 'Platform' }).focus();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('.hd-laneway #mobileMenu')?.hidden === true, null, { timeout: 1500, polling: 50 });
  assert.equal(await menuButton.getAttribute('aria-expanded'), 'false', 'Escape closes the mobile navigation');
  assert.equal(await menuButton.evaluate((node) => document.activeElement === node), true, 'Escape restores focus from the open menu to its trigger');

  const featureTabs = laneway.getByRole('tab');
  assert.equal(await featureTabs.count(), 4, 'the Laneway feature tablist contains four tabs');
  await featureTabs.nth(0).focus();
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.querySelector('#laneway-tab-1')?.getAttribute('aria-selected') === 'true', null, { polling: 50 });
  assert.equal(await featureTabs.nth(1).evaluate((node) => document.activeElement === node), true, 'ArrowRight moves focus to the next tab');
  const activePanelId = await featureTabs.nth(1).getAttribute('aria-controls');
  assert.equal(await laneway.locator(`#${activePanelId}`).getAttribute('role'), 'tabpanel', 'the selected tab controls a tabpanel');
  assert.equal(await laneway.locator(`#${activePanelId}`).getAttribute('aria-labelledby'), 'laneway-tab-1');
  assert.equal(await laneway.locator(`#${activePanelId}`).isVisible(), true, 'the selected tabpanel is visible');

  // Exercise viewport flipping/shifting at phone, tablet and desktop widths.
  for (const [width, height] of [[320, 740], [768, 900], [1440, 1000]]) {
    await page.setViewportSize({ width, height });
    await page.goto(new URL('/', origin).toString(), { waitUntil: 'domcontentloaded' });
    await page.locator('.nx-hover-card__panel').waitFor({ state: 'attached', timeout: 10000 });
    await page.mouse.move(1, 1);
    if (width === 768) {
      await page.locator('.public-homepage').evaluate((node) => node.setAttribute('data-appearance', 'dark'));
    }
    await page.locator('.public-homepage__template-preview [data-nx-hover-card-trigger]').evaluate((node) => {
      const wrapper = node.parentElement;
      if (!wrapper) return;
      // Keep the bottom-right probe clear of the persistent cookie settings button.
      const settings = document.querySelector('.nexora-privacy-controls__settings');
      const top = settings?.getBoundingClientRect().top ?? window.innerHeight;
      const bottom = Math.max(0, Math.ceil(window.innerHeight - top)) + 4;
      Object.assign(wrapper.style, {
        position: 'fixed', right: '4px', bottom: bottom + 'px', left: 'auto', top: 'auto', zIndex: '1001',
      });
    });
    const edgeTrigger = page.locator('.public-homepage__template-preview [data-nx-hover-card-trigger]');
    // Finish fixture positioning and clear pointer state after navigation.
    await edgeTrigger.scrollIntoViewIfNeeded();
    await page.mouse.move(1, 1);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await edgeTrigger.hover();
    const edgePanel = page.locator('.nx-hover-card__panel');
    await waitForPositionedPanel(edgePanel, 10000);
    await page.evaluate(async () => {
      window.dispatchEvent(new Event('scroll'));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    assert.equal(await edgePanel.isVisible(), true, 'unrelated scroll does not dismiss an unchanged fixed anchor');
    const panelBounds = await edgePanel.boundingBox();
    assert.ok(panelBounds, `${width}px preview panel has measurable viewport bounds`);
    assert.ok(panelBounds.x >= 8 && panelBounds.y >= 8, `${width}px preview shifts inside the left/top viewport edges`);
    assert.ok(panelBounds.x + panelBounds.width <= width - 8, `${width}px preview stays inside the right viewport edge`);
    assert.ok(panelBounds.y + panelBounds.height <= height - 8, `${width}px preview stays inside the bottom viewport edge`);
    assert.equal(await page.locator('.nx-hover-card__floating').getAttribute('data-placement'), 'top', `${width}px edge preview flips above its trigger when needed`);
    if (width === 768) {
      assert.equal(await page.locator('.nx-hover-card__floating').getAttribute('data-appearance'), 'dark', 'the card follows the enclosing dark appearance');
      assert.equal(await edgePanel.evaluate((node) => getComputedStyle(node).backgroundColor), 'rgb(25, 25, 29)', 'dark appearance uses its dark surface');
    }
  }

  await page.goto(new URL('/', origin).toString(), { waitUntil: 'domcontentloaded' });
  const touchTrigger = page.locator('.public-homepage__template-preview [data-nx-hover-card-trigger]');
  await page.locator('.nx-hover-card__panel').waitFor({ state: 'attached', timeout: 10000 });
  await page.evaluate(() => {
    const wrapper = document.querySelector('.public-homepage__template-preview');
    wrapper?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'touch' }));
  });
  await page.waitForTimeout(400);
  assert.equal(await touchTrigger.getAttribute('aria-expanded'), 'false', 'touch pointers do not open a hover-only card');

  // Ensure Playwright's hover does not itself initiate a scroll while the
  // delayed-open timer is running; scrolling intentionally dismisses the card.
  await touchTrigger.scrollIntoViewIfNeeded();
  await page.mouse.move(1, 1);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await touchTrigger.hover();
  const scrollPanel = page.locator('.nx-hover-card__panel');
  await waitForPositionedPanel(scrollPanel, 10000);
  await page.evaluate(() => window.scrollBy(0, 400));
  await page.waitForFunction(() => document.querySelector('.nx-hover-card__panel')?.closest('.nx-hover-card__floating')?.hasAttribute('hidden'));
  assert.equal(await scrollPanel.isVisible(), false, 'scrolling away dismisses the hover card');

  activeRoute = '/salon-onboarding#templates direct hash entry';
  await page.goto(new URL('/pricing/', origin).toString(), { waitUntil: 'domcontentloaded' });
  const hashResponse = await page.goto(new URL('/salon-onboarding#templates', origin).toString(), { waitUntil: 'domcontentloaded' });
  assert.equal(hashResponse?.status(), 200, 'a direct template section URL remains a public marketing document');
  await page.locator('#templates').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#templates article').count(), 16);

  activeRoute = '/ floating navbar mobile hash navigation';
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(new URL('/', origin).toString(), { waitUntil: 'domcontentloaded' });
  const floatingToggle = page.locator('.hd-laneway .burger');
  const floatingMenu = page.locator('.hd-laneway #mobileMenu');
  await floatingToggle.click();
  await floatingMenu.getByRole('link', { name: 'Templates', exact: true }).click();
  await page.waitForURL(url => url.pathname.replace(/\/$/, '') === '/salon-onboarding' && url.hash === '#templates');
  await page.locator('#templates').waitFor({ state: 'visible' });
  assert.equal(await floatingMenu.isVisible(), false, 'navigation leaves the mobile overlay closed');

  activeRoute = '/login';
  await page.setViewportSize({ width: 1280, height: 900 });
  const loginResponse = await page.goto(new URL(activeRoute, origin).toString(), { waitUntil: 'domcontentloaded' });
  assert.equal(loginResponse?.status(), 200, '/login remains served by the owner/auth application');
  await page.getByRole('heading', { name: 'Sign in to NEXORA Salon OS.' }).waitFor();
  assert.equal(await page.locator('.nexora-site-header').count(), 0, '/login does not inherit the public marketing header');
  assert.equal(await page.locator('.nx-breadcrumbs').count(), 0, '/login does not inherit public marketing breadcrumbs');

  // Role selector and customer banner at real phone widths: no horizontal
  // overflow, one stacked card per row, and >=44px tap targets on both cards and
  // both banner actions. The banner switch must drive the same role state the
  // cards show, on every auth path.
  for (const width of [320, 375, 390]) {
    await page.setViewportSize({ width, height: 780 });
    await page.goto(new URL('/login', origin).toString(), { waitUntil: 'domcontentloaded' });
    const ownerCard = page.locator('[data-testid="auth-role-owner"]');
    const customerCard = page.locator('[data-testid="auth-role-customer"]');
    await ownerCard.waitFor();
    await customerCard.waitFor();
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    assert.ok(overflow.scrollWidth <= overflow.innerWidth + 1,
      `/login has no horizontal overflow at ${width}px: ${JSON.stringify(overflow)}`);
    const ownerBox = await ownerCard.boundingBox();
    const customerBox = await customerCard.boundingBox();
    for (const [name, box] of [['owner', ownerBox], ['customer', customerBox]]) {
      assert.ok(box, `the ${name} role card is rendered at ${width}px`);
      assert.ok(box.height >= 43.5, `the ${name} role card keeps a 44px tap target at ${width}px: ${box.height}`);
      assert.ok(box.width <= width, `the ${name} role card fits the ${width}px viewport: ${box.width}`);
      assert.ok(box.x >= 0 && box.x + box.width <= width + 1, `the ${name} role card stays inside the ${width}px viewport`);
    }
    // The customer card is rendered first, so a single column puts it above the
    // owner card. Two cards in one row would share the same y and mean the
    // two-column `sm:` layout leaked into the phone range.
    assert.ok(customerBox.y < ownerBox.y,
      `the role cards stack in one column (customer first) at ${width}px: customer y=${customerBox.y}, owner y=${ownerBox.y}`);
    const banner = page.locator('[data-testid="auth-customer-banner"]');
    await banner.waitFor();
    assert.equal(await banner.locator('a[href="/customer-app"]').count(), 1,
      `the customer banner links to the customer app at ${width}px`);
    for (const control of [
      page.locator('[data-testid="auth-customer-banner-switch"]'),
      banner.locator('a[href="/customer-app"]'),
    ]) {
      const controlBox = await control.boundingBox();
      assert.ok(controlBox && controlBox.height >= 43.5, `a banner action keeps a 44px tap target at ${width}px: ${JSON.stringify(controlBox)}`);
      assert.ok(controlBox.x >= 0 && controlBox.x + controlBox.width <= width + 1,
        `a banner action stays inside the ${width}px viewport: ${JSON.stringify(controlBox)}`);
    }
    await page.locator('[data-testid="auth-customer-banner-switch"]').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="auth-role-customer"]')?.getAttribute('data-selected') === 'true');
    assert.equal(await page.locator('[data-testid="auth-role-owner"]').getAttribute('data-selected'), 'false',
      `the banner switch selects only the customer card at ${width}px`);
    assert.equal(await page.locator('[data-testid="auth-customer-banner"]').count(), 0,
      `the banner steps aside once the customer card is active at ${width}px`);
    assert.match(page.url(), /role=customer/, `the banner switch records the choice in the URL at ${width}px`);
    const afterOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    assert.ok(afterOverflow, `/login keeps no horizontal overflow after switching role at ${width}px`);
  }

  for (const authPath of ['/sign-in', '/sign-up']) {
    await page.setViewportSize({ width: 375, height: 780 });
    const aliasResponse = await page.goto(new URL(authPath, origin).toString(), { waitUntil: 'domcontentloaded' });
    assert.equal(aliasResponse?.status(), 200, `${authPath} is served by the auth document`);
    await page.locator('[data-testid="auth-role-owner"]').waitFor();
    await page.locator('[data-testid="auth-role-customer"]').waitFor();
    await page.locator('[data-testid="auth-customer-banner"]').waitFor();
    assert.equal(await page.locator('[data-testid="auth-customer-banner"] a[href="/customer-app"]').count(), 1,
      `${authPath} carries the same customer banner link as /login`);
    assert.equal(await page.locator('[data-testid="auth-role-owner"]').getAttribute('data-selected'), 'true',
      `${authPath} starts on the same owner card as /login`);
    const authOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    assert.ok(authOverflow, `${authPath} has no horizontal overflow at 375px`);
  }

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(new URL('/login', origin).toString(), { waitUntil: 'domcontentloaded' });

  // An unpublished slug is a server-side 404 when requested as a public storefront.
  const unpublishedSsrResponse = await page.goto(
    new URL('/?site=owner-isolation-audit', origin).toString(),
    { waitUntil: 'domcontentloaded' },
  );
  assert.equal(unpublishedSsrResponse?.status(), 404, 'an unpublished public storefront returns the expected server-side 404');

  // Load the static SPA entry directly so the salon-site branch is exercised
  // in the browser. Do not use app=1: that query intentionally opens CustomerApp.
  // The audit blocks external requests, including Supabase, so the unpublished
  // salon should render the app's unavailable state instead of the marketing shell.
  activeRoute = '/index.html?site=owner-isolation-audit';
  const storefrontResponse = await page.goto(new URL(activeRoute, origin).toString(), { waitUntil: 'domcontentloaded' });
  assert.equal(storefrontResponse?.status(), 200, 'the static SPA entry remains available for an explicit salon-site query');
  await page.getByRole('heading', { name: 'Website unavailable' }).waitFor({ timeout: 20000 });
  assert.equal(await page.locator('.nexora-site-header').count(), 0, 'a salon storefront does not inherit the public marketing header');
  assert.equal(await page.locator('.nx-breadcrumbs').count(), 0, 'a salon storefront does not inherit public marketing breadcrumbs');
  assert.equal(await page.locator('[data-nexora-whatsapp-cta]').count(), 0, 'marketing WhatsApp CTAs do not leak into a salon storefront');

  activeRoute = '/ signed-in owner homepage';
  await page.addInitScript((supabaseIssuer) => {
    const now = Math.floor(Date.now() / 1000);
    const encode = (value) => window.btoa(JSON.stringify(value))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    const accessToken = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({
      iss: supabaseIssuer,
      sub: 'audit-owner',
      aud: 'authenticated',
      role: 'authenticated',
      email: 'owner-audit@example.invalid',
      email_verified: true,
      iat: now,
      exp: now + 3600,
      aal: 'aal1',
      session_id: 'audit-owner-session',
      app_metadata: { provider: 'email', providers: ['email'] },
      user_metadata: { role: 'owner' },
    })}.audit-signature`;

    localStorage.setItem('studioflow_supabase_session', JSON.stringify({
      access_token: accessToken,
      refresh_token: 'audit-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: now + 3600,
      user: {
        id: 'audit-owner',
        aud: 'authenticated',
        role: 'authenticated',
        email: 'owner-audit@example.invalid',
        app_metadata: { provider: 'email', providers: ['email'] },
        user_metadata: { role: 'owner' },
        created_at: new Date().toISOString(),
      },
    }));
  }, `${supabaseOrigin}/auth/v1`);

  const signedInHomeResponse = await page.goto(new URL('/', origin).toString(), { waitUntil: 'domcontentloaded' });
  assert.equal(signedInHomeResponse?.status(), 200, 'an authenticated owner can open the platform root');

  await page.waitForFunction(() => {
    const body = document.body?.innerText ?? '';
    const ownerApplicationStarted =
      body.includes('Loading your salon from Supabase…')
      || body.includes('Account could not load')
      || body.includes('Two-step verification');
    return ownerApplicationStarted && !document.querySelector('.public-homepage');
  }, null, { timeout: 30000 }).catch(async (error) => {
    const visibleText = await page.locator('body').innerText().catch(() => '');
    throw new Error(`${error.message}; owner root visible text: ${visibleText.slice(0, 500)}`);
  });

  assert.equal(await page.locator('.public-homepage').count(), 0, 'a signed-in owner resumes the application instead of the public homepage');
  assert.equal(await page.locator('.nexora-site-header').count(), 0, 'the owner application does not render the marketing header');
  assert.equal(await page.locator('.nx-breadcrumbs').count(), 0, 'the owner application does not render public breadcrumbs');
  const signedInStorefrontPath = '/index.html?site=owner-isolation-audit';
  activeRoute = signedInStorefrontPath + ' (signed-in storefront)';
  const signedInStorefrontResponse = await page.goto(new URL(signedInStorefrontPath, origin).toString(), { waitUntil: 'domcontentloaded' });
  assert.equal(signedInStorefrontResponse?.status(), 200, 'an owner session keeps an explicit salon-site request in the client application');
  await page.getByRole('heading', { name: 'Website unavailable' }).waitFor({ timeout: 20000 });
  assert.equal(await page.locator('.nexora-site-header').count(), 0, 'signed-in storefront requests stay outside the marketing shell');
  assert.equal(await page.locator('.nx-breadcrumbs').count(), 0, 'signed-in storefront requests do not inherit marketing breadcrumbs');

  activeRoute = '/template-pages/hair-salon.html';
  await page.setViewportSize({ width: 1440, height: 1000 });
  const templateResponse = await page.goto(new URL(activeRoute, origin).toString(), { waitUntil: 'load' });
  assert.equal(templateResponse?.status(), 200, `${activeRoute} returns HTTP 200`);
  assert.equal(await page.locator('.nexora-site-header').count(), 0, 'standalone template pages do not inherit the marketing SiteHeader');
  assert.equal(await page.locator('.nx-breadcrumbs').count(), 1);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(80);
  const templateMetrics = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    breadcrumbRight: document.querySelector('.nx-breadcrumbs')?.getBoundingClientRect().right ?? 0,
    currentCount: document.querySelectorAll('.nx-breadcrumbs [aria-current="page"]').length,
    separatorCount: [...document.querySelectorAll('.nx-breadcrumbs__separator')].filter((node) => node.getAttribute('aria-hidden') === 'true').length,
  }));
  assert.ok(templateMetrics.documentWidth <= templateMetrics.viewportWidth + 1, 'template page has no mobile horizontal overflow');
  assert.ok(templateMetrics.breadcrumbRight <= templateMetrics.viewportWidth + 1, 'template breadcrumb stays inside the mobile viewport');
  assert.equal(templateMetrics.currentCount, 1, 'template breadcrumb has one current-page item');
  assert.ok(templateMetrics.separatorCount > 0, 'template breadcrumb separators are hidden from assistive technology');
  const disclosure = page.locator('.nx-breadcrumbs__collapsed');
  const summary = disclosure.locator('summary');
  assert.equal(await summary.isVisible(), true, 'mobile template breadcrumb exposes its disclosure control');
  await summary.focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.nx-breadcrumbs__collapsed')?.open === true);
  assert.equal(await disclosure.locator('.nx-breadcrumbs__collapsed-list a').first().getAttribute('href'), '/salon-onboarding#templates');
  assert.equal(await disclosure.locator('.nx-breadcrumbs__collapsed-list a').first().isVisible(), true, 'omitted template ancestor is available through the keyboard-operated disclosure');

  const noScriptPage = await browser.newPage({
    viewport: { width: 390, height: 844 },
    javaScriptEnabled: false,
    reducedMotion: 'reduce',
  });
  await noScriptPage.route('**/*', routeToPreview);
  const homepageNoScriptResponse = await noScriptPage.goto(new URL('/', origin).toString(), { waitUntil: 'load' });
  assert.equal(homepageNoScriptResponse?.status(), 200, 'homepage serves its no-script document');
  const noScriptRootMetrics = await noScriptPage.evaluate(() => {
    const nav = document.querySelector('.hd-laneway .nav');
    const fallback = document.querySelector('.hd-laneway .mobile-menu--noscript');
    const links = [...(fallback?.querySelectorAll('a') ?? [])];
    return {
      navPosition: nav ? getComputedStyle(nav).position : '',
      fallbackDisplay: fallback ? getComputedStyle(fallback).display : '',
      fallbackWidth: fallback?.clientWidth ?? 0,
      fallbackScrollWidth: fallback?.scrollWidth ?? 0,
      linkCount: links.filter((link) => {
        const rect = link.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && getComputedStyle(link).display !== 'none';
      }).length,
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
    };
  });
  assert.equal(noScriptRootMetrics.navPosition, 'fixed', 'no-script homepage keeps its floating navbar fixed');
  assert.equal(noScriptRootMetrics.fallbackDisplay, 'grid', 'no-script homepage exposes the mobile menu fallback');
  assert.ok(noScriptRootMetrics.linkCount >= 8, 'no-script homepage exposes all six links and two actions');
  assert.ok(noScriptRootMetrics.fallbackScrollWidth <= noScriptRootMetrics.fallbackWidth + 1,
    'no-script mobile menu fits its container');
  assert.ok(noScriptRootMetrics.documentWidth <= noScriptRootMetrics.viewportWidth + 1,
    'no-script homepage has no horizontal overflow');
  const noScriptMobileMenu = noScriptPage.locator('.hd-laneway .mobile-menu--noscript');
  for (const [label, href] of [['Platform','/salon-os#platform'], ['Templates','/salon-onboarding#templates'], ['AI Tools','/salon-os#ai-tools'], ['Pricing','/pricing'], ['Customer App','/customer-app'], ['Partner Rewards','/growth-partner-rewards']]) {
    const link = noScriptMobileMenu.getByRole('link', { name: label, exact: true });
    assert.equal(await link.count(), 1, 'no-script homepage keeps ' + label + ' reachable');
    assert.equal(await link.getAttribute('href'), href, 'no-script menu routes ' + label + ' correctly');
  }
  assert.equal(await noScriptMobileMenu.getByRole('link', { name: 'Login', exact: true }).count(), 1,
    'no-script homepage keeps Login reachable');
  assert.equal(await noScriptMobileMenu.getByRole('link', { name: /Join Nexora/ }).count(), 1,
    'no-script homepage keeps Join Nexora reachable');
  for (const routePath of marketingRoutes) {
    for (const width of [390, 375, 320]) {
      await noScriptPage.setViewportSize({ width, height: 844 });
      // With JavaScript disabled, DOMContentLoaded can precede the route stylesheets.
      const response = await noScriptPage.goto(new URL(routePath, origin).toString(), { waitUntil: 'load' });
      assert.equal(response?.status(), 200, `${routePath} no-script document returns HTTP 200`);
      await noScriptPage.evaluate(() => document.fonts?.ready);
      const fallback = await noScriptPage.evaluate(() => {
        const header = document.querySelector('.nexora-site-header');
        const inner = header?.querySelector('.nexora-site-header__inner');
        const menu = header?.querySelector('.nexora-site-header__menu');
        const visibleLinks = [...(header?.querySelectorAll('.nexora-site-header__nav-link') ?? [])].filter((node) => {
          const rect = node.getBoundingClientRect();
          const style = window.getComputedStyle(node);
          return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
        }).length;
        return {
          measured: header?.classList.contains('has-measured-layout') ?? false,
          innerWidth: inner?.clientWidth ?? 0,
          innerScrollWidth: inner?.scrollWidth ?? 0,
          menuWidth: menu?.clientWidth ?? 0,
          menuScrollWidth: menu?.scrollWidth ?? 0,
          visibleLinks,
          viewportWidth: window.innerWidth,
          documentWidth: document.documentElement.scrollWidth,
          bodyWidth: document.body.scrollWidth,
          overflowingElements: [...document.body.querySelectorAll('*')].map((node) => {
            const rect = node.getBoundingClientRect();
            const style = window.getComputedStyle(node);
            return {
              tag: node.tagName.toLowerCase(),
              id: node.id || '',
              className: typeof node.className === 'string' ? node.className.slice(0, 180) : '',
              left: Math.round(rect.left * 10) / 10,
              right: Math.round(rect.right * 10) / 10,
              width: Math.round(rect.width * 10) / 10,
              position: style.position,
              transform: style.transform,
              overflowX: style.overflowX,
            };
          }).filter((item) => item.right > window.innerWidth + 1 || item.left < -1)
            .sort((a, b) => b.right - a.right)
            .slice(0, 16),
        };
      });
      assert.equal(fallback.measured, false, `${routePath} no-script header retains its server-rendered fallback`);
      assert.ok(fallback.innerScrollWidth <= fallback.innerWidth + 1, `${routePath} no-script header has no internal overflow at ${width}px`);
      assert.ok(fallback.menuScrollWidth <= fallback.menuWidth + 1, `${routePath} no-script menu content fits at ${width}px`);
      assert.ok(fallback.visibleLinks > 0, `${routePath} no-script header navigation remains visible at ${width}px`);
      assert.ok(fallback.documentWidth <= fallback.viewportWidth + 1, `${routePath} no-script document has no horizontal overflow at ${width}px: ${JSON.stringify(fallback)}`);

      if (routePath === '/' && width === 390) {
        const disclosure = noScriptPage.locator('.nexora-site-header__overflow-disclosure');
        await disclosure.locator('summary').click();
        assert.ok(await disclosure.evaluate((node) => node.open), 'the homepage More menu remains usable as a native disclosure without JavaScript');
        assert.equal(await disclosure.locator('a[href="/salon-growth"]').isVisible(), true);
      }
    }
  }
  await noScriptPage.close();

  activeRoute = 'SPA SEO meta & JSON-LD navigation audit';
  const seoPage = await browser.newPage({
    viewport: { width: 1280, height: 900 },
    reducedMotion: 'reduce',
  });
  seoPage.on('pageerror', (error) => pageErrors.push(`${activeRoute}: ${error.message}`));
  const auditSalonPayload = {
    content: {
      profile: {
        businessName: 'SEO Audit Glow Studio',
        businessType: 'unisex_salon',
        city: 'Jaipur',
        subdomain: 'seo-spa-audit-salon',
        tagline: 'Modern hair and skin studio in Jaipur',
        phone: '+91 98765 43210',
        address: 'MI Road, Jaipur',
        seo: {},
      },
      services: [],
      stylists: [],
      gallery: [],
      policies: [],
    },
  };
  await seoPage.route('**/*', async (route) => {
    const req = route.request();
    try {
      const reqUrl = new URL(req.url());
      if (
        reqUrl.pathname.endsWith('/rest/v1/public_salon_websites')
        && reqUrl.search.includes('seo-spa-audit-salon')
      ) {
        const corsHeaders = {
          'access-control-allow-origin': origin,
          'access-control-allow-methods': 'GET, OPTIONS',
          'access-control-allow-headers': req.headers()['access-control-request-headers'] || '*',
        };
        if (req.method().toUpperCase() === 'OPTIONS') {
          return route.fulfill({ status: 204, headers: corsHeaders, body: '' });
        }
        if (req.method().toUpperCase() === 'GET') {
          return route.fulfill({
            status: 200,
            headers: corsHeaders,
            contentType: 'application/vnd.pgrst.object+json; charset=utf-8',
            body: JSON.stringify(auditSalonPayload),
          });
        }
      }
    } catch {
      // Fall through to standard preview routing.
    }
    return routeToPreview(route);
  });

  const readSeoHead = () => seoPage.evaluate(() => ({
    robots: [...document.querySelectorAll('meta[name]')]
      .filter((node) => node.getAttribute('name')?.toLowerCase() === 'robots')
      .map((node) => node.getAttribute('content')),
    canonicals: [...document.querySelectorAll('link[rel]')]
      .filter((node) => node.getAttribute('rel')?.toLowerCase() === 'canonical')
      .map((node) => node.getAttribute('href')),
    storefrontJsonLd: document.getElementById('studioflow-seo-jsonld')?.textContent ?? null,
    headJsonLdIds: [...document.head.querySelectorAll('script[type="application/ld+json"]')]
      .map((node) => node.id || ''),
  }));

  const waitForSeoHead = async (label, expected) => {
    await seoPage.waitForFunction((exp) => {
      const robots = [...document.querySelectorAll('meta[name]')]
        .filter((node) => node.getAttribute('name')?.toLowerCase() === 'robots')
        .map((node) => node.getAttribute('content'));
      const canonicals = [...document.querySelectorAll('link[rel]')]
        .filter((node) => node.getAttribute('rel')?.toLowerCase() === 'canonical')
        .map((node) => node.getAttribute('href'));
      const storefrontJsonLd = document.getElementById('studioflow-seo-jsonld')?.textContent ?? null;
      const headJsonLdIds = [...document.head.querySelectorAll('script[type="application/ld+json"]')]
        .map((node) => node.id || '');
      const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      if (!eq(robots, exp.robots)) return false;
      if (!eq(canonicals, exp.canonicals)) return false;
      if (!eq(headJsonLdIds, exp.headJsonLdIds)) return false;
      if (exp.storefrontIncludes) {
        if (!storefrontJsonLd || !storefrontJsonLd.includes(exp.storefrontIncludes)) return false;
      } else if (storefrontJsonLd !== null) {
        return false;
      }
      return true;
    }, expected, { timeout: 15000 }).catch(async () => {
      const actual = await readSeoHead();
      assert.deepEqual(actual, expected, `${label}: DOM SEO head mismatch`);
    });
  };

  const spaNavigate = async (nextPath) => {
    activeRoute = `SPA -> ${nextPath}`;
    await seoPage.evaluate((target) => {
      history.pushState({}, '', target);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, nextPath);
  };

  const seoHomeResponse = await seoPage.goto(new URL('/', origin).toString(), { waitUntil: 'domcontentloaded' });
  assert.equal(seoHomeResponse?.status(), 200);
  await waitForSeoHead('initial /', {
    robots: ['index,follow'],
    canonicals: ['https://nexorasalon.online/'],
    headJsonLdIds: ['nexora-home-jsonld'],
  });

  await spaNavigate('/pricing');
  await waitForSeoHead('SPA /pricing', {
    robots: ['index,follow'],
    canonicals: ['https://nexorasalon.online/pricing'],
    headJsonLdIds: ['nexora-pricing-faq-jsonld'],
  });

  await spaNavigate('/partner-rewards');
  await waitForSeoHead('SPA /partner-rewards', {
    robots: ['index,follow'],
    canonicals: ['https://nexorasalon.online/partner-rewards'],
    headJsonLdIds: ['nexora-ecosystem-jsonld'],
  });

  // Social metadata must follow client-side navigation as well as prerendering.
  // Poison the previous route's card dimensions/alt to catch stale values.
  await seoPage.evaluate(() => {
    for (const key of ['og:image:width', 'og:image:height', 'og:image:alt']) {
      document.querySelector(`meta[property="${key}"]`)?.setAttribute('content', 'stale');
    }
    document.querySelector('meta[name="twitter:image"]')?.setAttribute('content', 'https://example.invalid/stale.jpg');
    document.querySelector('meta[name="twitter:image:alt"]')?.setAttribute('content', 'stale');
  });
  await spaNavigate('/privacy');
  await waitForSeoHead('SPA /privacy', {
    robots: ['index,follow'],
    canonicals: ['https://nexorasalon.online/privacy'],
    headJsonLdIds: [],
  });
  const privacySocial = await seoPage.evaluate(() => Object.fromEntries([
    ['og:image', 'property'], ['og:image:width', 'property'], ['og:image:height', 'property'],
    ['og:image:alt', 'property'], ['twitter:image', 'name'], ['twitter:image:alt', 'name'],
  ].map(([key, attribute]) => [key, document.querySelector(`meta[${attribute}="${key}"]`)?.getAttribute('content')])));
  assert.deepEqual(privacySocial, {
    'og:image': 'https://nexorasalon.online/nexora-homepage-og.jpg',
    'og:image:width': '1200',
    'og:image:height': '630',
    'og:image:alt': 'NEXORA SALONOS salon management software',
    'twitter:image': 'https://nexorasalon.online/nexora-homepage-og.jpg',
    'twitter:image:alt': 'NEXORA SALONOS salon management software',
  }, 'SPA privacy route replaces stale social image metadata');

  await spaNavigate('/login');
  await waitForSeoHead('SPA /login', {
    robots: ['noindex,follow'],
    canonicals: ['https://nexorasalon.online/login'],
    headJsonLdIds: [],
  });

  for (const privateRoute of ['/admin/demo-leads', '/owner', '/staff/login', '/?app=1']) {
    await spaNavigate(privateRoute);
    await waitForSeoHead(`SPA ${privateRoute}`, {
      robots: ['noindex, nofollow'],
      canonicals: [],
      headJsonLdIds: [],
    });
  }

  await spaNavigate('/?site=seo-spa-audit-salon');
  await waitForSeoHead('SPA ?site=seo-spa-audit-salon', {
    robots: ['index,follow'],
    canonicals: [`${origin}/?site=seo-spa-audit-salon`],
    headJsonLdIds: ['studioflow-seo-jsonld'],
    storefrontIncludes: 'SEO Audit Glow Studio',
  });

  for (const key of ['app', 'customer', 'owner', 'panel', 'create', 'module', 'invite', 'recovery']) {
    await spaNavigate(`/?site=seo-spa-audit-salon&${key}=1`);
    await waitForSeoHead(`SPA ?site=seo-spa-audit-salon&${key}=1`, {
      robots: ['noindex, nofollow'],
      canonicals: [],
      headJsonLdIds: [],
    });
  }

  await spaNavigate('/?site=seo-spa-audit-salon');
  await waitForSeoHead('SPA return to ?site=seo-spa-audit-salon', {
    robots: ['index,follow'],
    canonicals: [`${origin}/?site=seo-spa-audit-salon`],
    headJsonLdIds: ['studioflow-seo-jsonld'],
    storefrontIncludes: 'SEO Audit Glow Studio',
  });

  await spaNavigate('/');
  await waitForSeoHead('SPA return to /', {
    robots: ['index,follow'],
    canonicals: ['https://nexorasalon.online/'],
    headJsonLdIds: ['nexora-home-jsonld'],
  });

  await spaNavigate('/partner-rewards');
  await waitForSeoHead('SPA return to /partner-rewards', {
    robots: ['index,follow'],
    canonicals: ['https://nexorasalon.online/partner-rewards'],
    headJsonLdIds: ['nexora-ecosystem-jsonld'],
  });

  await seoPage.close();

  assert.deepEqual(hydrationErrors, [], 'public routes hydrate without React hydration mismatch warnings or errors');
  assert.deepEqual(pageErrors, [], 'public route interaction produces no uncaught browser errors');
  // Exercise the actual signed-in owner wizard only in the isolated exact-commit preview.
  if(process.env.STUDIOFLOW_LOCAL_AUDIT==='1' && new URL(supabaseOrigin).hostname==='studioflow-preview.invalid' && ['127.0.0.1','localhost'].includes(new URL(origin).hostname)) {
    activeRoute='Khushi signed-in builder browser acceptance';
    const {verifyKhushiBuilderBrowser}=await import('./verify-khushi-builder-browser.mjs');
    await verifyKhushiBuilderBrowser(browser,origin,supabaseOrigin);
    activeRoute='Homepage in-page voice isolation';
    const {verifyHomepageVoiceFrameBrowser}=await import('./verify-homepage-voice-frame-browser.mjs');
    await verifyHomepageVoiceFrameBrowser(browser);
  }
  writeResponsiveReport(process.env.RESPONSIVE_REPORT_PATH, { status: 'PASS' });
  console.log(`PASS: headless preview — ${marketingRoutes.length} public marketing routes, responsive header/breadcrumb bounds and contrast, keyboard skip links, hover-card delay/bridge/Escape/scroll/focus behavior, touch suppression, phone/tablet/desktop viewport fit and dark appearance, direct-hash current-state hydration, signed-in hydration and update polling, owner/storefront isolation, mobile-menu accessibility/behavior, WhatsApp safety/tracking, native disclosure, script-free fallback and real-browser SPA SEO meta/canonical/JSON-LD hygiene.`);
} catch (error) {
  let browserState = null;
  try {
    browserState = await Promise.race([
      auditPage?.evaluate(() => {
      const header = document.querySelector('.nexora-site-header');
      const inner = header?.querySelector('.nexora-site-header__inner');
      const measure = header?.querySelector('.nexora-site-header__measure');
      const brand = header?.querySelector('.nexora-site-header__brand');
      const toggle = header?.querySelector('.nexora-site-header__toggle');
      const compactMeasure = header?.querySelector('.nexora-site-header__compact-primary');
      return {
        readyState: document.readyState,
        rootChildren: document.getElementById('root')?.childElementCount ?? 0,
        headerCount: document.querySelectorAll('.nexora-site-header').length,
        headerClassName: header?.className ?? '',
        innerClientWidth: inner?.clientWidth ?? 0,
        innerRectWidth: inner?.getBoundingClientRect().width ?? 0,
        measureWidth: measure?.getBoundingClientRect().width ?? 0,
        hasBrand: Boolean(brand),
        hasToggle: Boolean(toggle),
        hasCompactMeasure: Boolean(compactMeasure),
        resizeObserverAvailable: typeof ResizeObserver !== 'undefined',
        fontsStatus: document.fonts?.status ?? 'unavailable',
        scriptCount: document.scripts.length,
        moduleScriptCount: document.querySelectorAll('script[type="module"]').length,
      };
      }),
      new Promise((resolve) => setTimeout(() => resolve({ timedOut: true }), 2500)),
    ]);
  } catch {
    browserState = { unavailable: true };
  }
  const diagnostic = {
    route: activeRoute,
    errorName: error instanceof Error ? error.name : 'unknown',
    errorMessage: error instanceof Error ? error.message.slice(0, 240) : String(error).slice(0, 240),
    errorLocation: String(error?.stack || '').match(/verify-nexora-responsive-browser\.mjs:(\d+):\d+/)?.[1] ?? null,
    pageErrors: pageErrors.slice(0, 8),
    hydrationErrors: hydrationErrors.slice(0, 8),
    browserState,
  };
  console.error('[RESPONSIVE_BROWSER_DIAGNOSTIC]', JSON.stringify(diagnostic));
  writeResponsiveReport(process.env.RESPONSIVE_REPORT_PATH, {
    ...responsiveDiagnostic(error, activeRoute),
    route: activeRoute,
    browserState,
    pageErrorCount: pageErrors.length,
    hydrationErrorCount: hydrationErrors.length,
  });
  writeBrowserDiagnostics('test-results/header-network-details.json', detailedEvents, 'Header browser request and console details');
  throw error;
} finally {
  await browser.close();
}

