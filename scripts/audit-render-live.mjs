// Explicit Render-only read-only browser audit. No real login, OTP or booking writes.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { appendFileSync } from 'node:fs';
const base = 'https://nexorasalon.online';
assert.equal(process.env.PREVIEW_URL, base);
const { chromium } = createRequire(resolve(process.env.PLAYWRIGHT_PACKAGE_ROOT, 'package.json'))('playwright');
const browser = await chromium.launch({headless:true});
const context = await browser.newContext({serviceWorkers:'block'});
await context.routeWebSocket(/.*/, s => s.close());
await context.route('**/*', async route => {
  const req = route.request(), u = new URL(req.url());
  if (!['GET','HEAD','OPTIONS'].includes(req.method())) return route.fulfill({status:204,body:''});
  if (req.isNavigationRequest() && u.origin !== base) return route.abort();
  return route.continue();
});
const templates = ['hair-salon','barber','beauty-parlour','nail-studio','unisex-salon','mens-hair-studio','hair-spa','skincare-clinic','makeup-studio','bridal-lounge','hair-coloring','massage-wellness','tattoo-studio','lash-brow','ayurvedic-spa','aurelia-beauty-parlour'];
const routes = ['/','/salon-os','/pricing','/about','/salon-onboarding','/salon-growth','/growth-partner-rewards','/partner-rewards','/privacy',...templates.map(t=>'/template-pages/'+t+'.html'),'/login','/signup','/sign-up','/login?auth=signup','/?create=1'];
let failed = 0;
const rows = ['| Route | HTTP | Result |','|---|---:|---|'];
try {
  for (const path of routes) {
    const page = await context.newPage();
    const errors = [];
    let status = 0;
    page.on('pageerror', () => errors.push('uncaught JS error'));
    page.on('console', m => {if (m.type()==='error' && /hydration|hydrating|minified react error|uncaught/i.test(m.text())) errors.push('React/runtime console error');});
    page.on('response', res => { const u = new URL(res.url()); if(u.origin===base && res.status()>=400 && ['script','stylesheet','image','font'].includes(res.request().resourceType())) errors.push('asset HTTP '+res.status()+' '+u.pathname); });
    try {
      const res = await page.goto(base+path,{waitUntil:'domcontentloaded',timeout:60000});
      status = res?.status() || 0;
      assert.equal(status,200);
      assert.equal(new URL(page.url()).origin,base);
      await page.locator('body').waitFor();
      if (['/login','/signup','/sign-up','/login?auth=signup','/?create=1'].includes(path)) {
        const submit = page.getByTestId('auth-submit');
        await submit.waitFor({timeout:30000});
        if (['/signup','/sign-up','/login?auth=signup'].includes(path)) {
          assert.match(await submit.innerText(), /create account/i);
        }
        if (path==='/login') {
          await page.getByTestId('auth-mode-signup').click();
          await page.getByTestId('auth-submit').filter({hasText:/create account/i}).waitFor();
          await page.getByTestId('auth-mode-signin').click();
          await page.getByTestId('auth-submit').filter({hasText:/sign in/i}).waitFor();
        }
      } else {
        await page.waitForFunction(()=>document.body.innerText.trim().length>100,{timeout:30000});
      }
      await page.waitForTimeout(1000);
      assert.doesNotMatch(await page.locator('body').innerText(), /Website unavailable|This deployment is temporarily paused/i);
      assert.equal(errors.length,0,errors.join('; '));
      rows.push('| '+path+' | '+status+' | PASS |');
    } catch (e) {
      failed++; rows.push('| '+path+' | '+status+' | FAIL |');
      console.error('FAIL',path,errors.join('; ') || e.name);
    } finally { await page.close(); }
  }
  const health = await context.request.get(base+'/api/health',{maxRedirects:0});
  assert.equal(health.status(),200);
  const healthBody = await health.json();
  assert.equal(healthBody.status,'ok');
  const expectedCommit = process.env.RENDER_AUDIT_SHA || process.env.GITHUB_SHA;
  assert.match(expectedCommit || '', /^[a-f0-9]{40}$/i, 'live browser audit requires the source Production SHA');
  assert.equal(healthBody.commit,expectedCommit,'live browser audit must verify the exact deployed commit');
  const api = await context.request.get(base+'/api/storefront?path=%2F',{maxRedirects:0});
  try {
    assert.equal(api.status(),200);
    assert.equal(api.headers()['x-nexora-ssr-stage'],'platform-shell');
    assert.doesNotMatch(await api.text(),/Salon website not found|This deployment is temporarily paused/i);
    rows.push('| /api/storefront | 200 | PASS |');
    const missing = await context.request.get(base+'/api/storefront?path=%2F&site=nexora-render-qa-probe-unpublished-20261206',{maxRedirects:0});
    assert.equal(missing.status(),404);
    assert.equal(missing.headers()['x-nexora-ssr-stage'],'unpublished');
    rows.push('| /api/storefront (unpublished salon) | 404 | PASS |');
  } catch (e) {
    failed++;
    rows.push('| /api/storefront | '+api.status()+' | FAIL |');
    console.error('Storefront API assertion failed:',e.message);
  }
} finally {
  await browser.close();
  const report=rows.join('\n')+'\n';
  console.log(report);
  if(process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,report);
}
assert.equal(failed,0,'Render route failures');
