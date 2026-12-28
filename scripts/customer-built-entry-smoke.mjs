// Browser smoke test of the built customer entry, with all non-loopback traffic
// blocked. It never signs in, queries production, or creates a booking.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const toolsRoot = process.env.PLAYWRIGHT_PACKAGE_ROOT;
if (!toolsRoot || !process.env.PREVIEW_URL) throw new Error('Set PLAYWRIGHT_PACKAGE_ROOT and PREVIEW_URL for the built-entry smoke test.');
const previewOrigin = 'http://127.0.0.1:4179';
const configuredPreview = new URL(process.env.PREVIEW_URL);
assert.equal(configuredPreview.origin, previewOrigin, 'The built-entry smoke test only permits its fixed loopback preview origin.');
const require = createRequire(resolve(toolsRoot, 'package.json'));
const { chromium } = require('playwright');
let executablePath;
let args = [];
try {
  const bundled = require('@sparticuz/chromium');
  executablePath = await bundled.executablePath();
  args = bundled.args.filter(arg => arg !== '--single-process');
} catch { /* CI uses the Playwright-managed browser. */ }
const browser = await chromium.launch({ headless: true, executablePath, args });
try {
  const profiles = [
    { name: 'desktop', options: { viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', options: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
  ];
  for (const { name, options } of profiles) {
    const context = await browser.newContext(options);
    try {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        return url.origin === previewOrigin ? route.continue() : route.abort();
      });
      const id = '8df7831c-fd7f-4b41-b481-150f16782722';
      const response = await page.goto('http://127.0.0.1:4179/customer-app?tab=bookings&booking=8df7831c-fd7f-4b41-b481-150f16782722&site=example-salon', { waitUntil: 'domcontentloaded' });
      assert.equal(response?.status(), 200, `${name}: booking entry returns HTTP 200`);
      await page.locator('.cr-app').waitFor({ timeout: 30000 });
      await page.getByRole('dialog', { name: 'Customer account' }).waitFor({ timeout: 10000 });
      let current = new URL(page.url());
      assert.equal(current.pathname, '/customer-app');
      assert.equal(current.searchParams.get('tab'), 'bookings');
      assert.equal(current.searchParams.get('booking'), id);
      assert.equal(current.searchParams.get('site'), 'example-salon');
      const salonResponse = await page.goto('http://127.0.0.1:4179/customer-app?site=example-salon', { waitUntil: 'domcontentloaded' });
      assert.equal(salonResponse?.status(), 200, `${name}: salon entry returns HTTP 200`);
      await page.locator('.cr-app').waitFor({ timeout: 30000 });
      current = new URL(page.url());
      assert.equal(current.pathname, '/customer-app');
      assert.equal(current.searchParams.get('site'), 'example-salon');
      assert.deepEqual(errors, [], `${name}: built entry must not raise browser exceptions`);
      console.log(`PASS: ${name} built customer entry mounts and preserves booking and salon hints without external traffic.`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
