// Cloudflare Worker-only read-only browser audit. No real login, OTP or booking writes.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { appendFileSync } from 'node:fs';

const base = 'https://nexorasalon.online';
assert.equal(process.env.PREVIEW_URL, base);
const { chromium } = createRequire(resolve(process.env.PLAYWRIGHT_PACKAGE_ROOT, 'package.json'))('playwright');
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ serviceWorkers: 'block' });
await context.routeWebSocket(/.*/, (socket) => socket.close());
await context.route('**/*', async (route) => {
  const req = route.request(), url = new URL(req.url());
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method())) return route.fulfill({ status: 204, body: '' });
  if (req.isNavigationRequest() && url.origin !== base) return route.abort();
  return route.continue();
});

const templates = ['hair-salon','barber','beauty-parlour','nail-studio','unisex-salon','mens-hair-studio','hair-spa','skincare-clinic','makeup-studio','bridal-lounge','hair-coloring','massage-wellness','tattoo-studio','lash-brow','ayurvedic-spa','aurelia-beauty-parlour'];
const routes = ['/','/salon-os','/pricing','/about','/salon-onboarding','/salon-growth','/growth-partner-rewards','/partner-rewards','/privacy',...templates.map((template) => '/template-pages/' + template + '.html'),'/login','/signup','/sign-up','/login?auth=signup','/?create=1'];
let failed = 0;
const rows = ['| Route | HTTP | Result |','|---|---:|---|'];
try {
  for (const routePath of routes) {
    const page = await context.newPage();
    const errors = [];
    let status = 0;
    page.on('pageerror', () => errors.push('uncaught JS error'));
    page.on('console', (message) => {
      if (message.type() === 'error' && /hydration|hydrating|minified react error|uncaught/i.test(message.text())) {
        errors.push('React/runtime console error');
      }
    });
    page.on('response', (response) => {
      const url = new URL(response.url());
      if (url.origin === base && response.status() >= 400 &&
          ['script','stylesheet','image','font'].includes(response.request().resourceType())) {
        errors.push('asset HTTP ' + response.status() + ' ' + url.pathname);
      }
    });
    try {
      const response = await page.goto(base + routePath, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      status = response?.status() || 0;
      assert.equal(status, 200);
      assert.equal(new URL(page.url()).origin, base);
      await page.locator('body').waitFor();
      if (['/login','/signup','/sign-up','/login?auth=signup','/?create=1'].includes(routePath)) {
        const submit = page.getByTestId('auth-submit');
        await submit.waitFor({ timeout: 30_000 });
        if (['/signup','/sign-up','/login?auth=signup'].includes(routePath)) {
          assert.match(await submit.innerText(), /create account/i);
        }
        if (routePath === '/login') {
          await page.getByTestId('auth-mode-signup').click();
          await page.getByTestId('auth-submit').filter({ hasText: /create account/i }).waitFor();
          await page.getByTestId('auth-mode-signin').click();
          await page.getByTestId('auth-submit').filter({ hasText: /sign in/i }).waitFor();
        }
      } else {
        await page.waitForFunction(() => document.body.innerText.trim().length > 100, { timeout: 30_000 });
      }
      await page.waitForTimeout(1_000);
      assert.doesNotMatch(await page.locator('body').innerText(), /Website unavailable|This deployment is temporarily paused/i);
      assert.equal(errors.length, 0, errors.join('; '));
      rows.push('| ' + routePath + ' | ' + status + ' | PASS |');
    } catch (error) {
      failed++;
      rows.push('| ' + routePath + ' | ' + status + ' | FAIL |');
      console.error('FAIL', routePath, errors.join('; ') || error.name);
    } finally {
      await page.close();
    }
  }

  const health = await context.request.get(base + '/api/health', { maxRedirects: 0 });
  assert.equal(health.status(), 200);
  const healthBody = await health.json();
  assert.equal(healthBody.status, 'ok');
  const expectedCommit = process.env.CLOUDFLARE_AUDIT_SHA || process.env.GITHUB_SHA;
  assert.match(expectedCommit || '', /^[a-f0-9]{40}$/i, 'live browser audit requires the source Production SHA');
  assert.equal(healthBody.commit, expectedCommit, 'live browser audit must verify the exact deployed Worker commit');

  const api = await context.request.get(base + '/api/storefront?path=%2F', { maxRedirects: 0 });
  try {
    assert.equal(api.status(), 200);
    assert.equal(api.headers()['x-nexora-ssr-stage'], 'platform-shell');
    assert.doesNotMatch(await api.text(), /Salon website not found|This deployment is temporarily paused/i);
    rows.push('| /api/storefront | 200 | PASS |');
    const missing = await context.request.get(
      base + '/api/storefront?path=%2F&site=nexora-cloudflare-qa-probe-unpublished-20261221',
      { maxRedirects: 0 },
    );
    assert.equal(missing.status(), 404);
    assert.equal(missing.headers()['x-nexora-ssr-stage'], 'unpublished');
    rows.push('| /api/storefront (unpublished salon) | 404 | PASS |');
  } catch (error) {
    failed++;
    rows.push('| /api/storefront | ' + api.status() + ' | FAIL |');
    console.error('Storefront API assertion failed:', error.message);
  }
} finally {
  await browser.close();
  const report = rows.join('\n') + '\n';
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
}
assert.equal(failed, 0, 'Cloudflare Worker route failures');
