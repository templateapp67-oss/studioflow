import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const previewUrl = (process.env.PREVIEW_URL || '').trim().replace(/\/+$/, '');
const packageRoot = (process.env.PLAYWRIGHT_PACKAGE_ROOT || '').trim();
const reportDir = resolve(process.env.LIGHTHOUSE_REPORT_DIR || 'test-results/preview-lighthouse');
const bypass = (process.env.VERCEL_AUTOMATION_BYPASS_SECRET || '').trim();
const previewFetchHeaders = bypass ? { 'x-vercel-protection-bypass': bypass } : {};
const previewBrowserHeaders = bypass ? {
  ...previewFetchHeaders,
  'x-vercel-set-bypass-cookie': 'true',
} : {};

if (!previewUrl) throw new Error('PREVIEW_URL is required for Lighthouse preview auditing.');
if (!packageRoot) throw new Error('PLAYWRIGHT_PACKAGE_ROOT is required for pinned browser tooling.');

mkdirSync(reportDir, { recursive: true });
const require = createRequire(join(packageRoot, 'package.json'));
const { chromium } = require('playwright');
const lighthouseModule = await import(pathToFileURL(require.resolve('lighthouse')).href);
const lighthouse = lighthouseModule.default || lighthouseModule;
const chromeLauncher = require('chrome-launcher');

const browserExecutable = chromium.executablePath();
const storefrontFixtureRoute = '/?site=nexora-ssr-preview-published-fixture&__studioflow_ssr_fixture=1';
const routes = ['/', storefrontFixtureRoute, '/about', '/pricing', '/template-pages/hair-salon.html'];
const report = {
  overallStatus: 'FAIL',
  previewUrl,
  profile: 'Lighthouse mobile simulated throttling plus desktop target-route verification',
  budgets: { lcpMs: 2500, fcpMs: 3000, desktopLcpMs: 3000, desktopFcpMs: 3000, cls: 0.1, tbtMs: 300, performanceScore: 0.8, seoScore: 0.95 },
  pages: [],
  note: 'Lighthouse lab data is not field INP or real-device measurement.',
};

// Vercel Preview deployments are intentionally excluded from search indexing.
// Keep the staging-only noindex audit out of the Lighthouse SEO score, while
// explicitly proving that robots.txt itself is publicly retrievable and valid.
const robotsResponse = await fetch(new URL('/robots.txt', previewUrl), {
  headers: previewFetchHeaders,
  signal: AbortSignal.timeout(15000),
});
const robotsBody = await robotsResponse.text();
assert.equal(robotsResponse.status, 200, 'Preview robots.txt must be retrievable (HTTP 200).');
assert.match(robotsResponse.headers.get('content-type') || '', /text\/plain/i, 'Preview robots.txt must be served as plain text.');
const robotsLines = robotsBody.split(/\r?\n/).map(line => line.trim());
assert.ok(robotsLines.includes('Allow: /'), 'robots.txt must allow public crawling.');
assert.ok(robotsLines.includes('Disallow: /api/'), 'robots.txt must disallow API routes.');
assert.ok(robotsLines.includes('Sitemap: https://nexorasalon.online/sitemap.xml'), 'robots.txt must point to the canonical sitemap.');
report.robotsTxt = {
  status: robotsResponse.status,
  contentType: robotsResponse.headers.get('content-type') || '',
  allowsPublicPages: robotsLines.includes('Allow: /'),
  disallowsApi: robotsLines.includes('Disallow: /api/'),
  canonicalSitemap: robotsLines.includes('Sitemap: https://nexorasalon.online/sitemap.xml'),
};
report.previewIndexingPolicy = 'Vercel Preview is intentionally noindex; is-crawlable is excluded from the preview score. Canonical production crawlability is covered by the live SEO gate after production rollout.';

const diagnosticBrowser = await chromium.launch({
  headless: true,
  executablePath: browserExecutable,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

let failed = false;
for (const route of routes) {
  const chrome = await chromeLauncher.launch({
    chromePath: browserExecutable,
    chromeFlags: ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage'],
    logLevel: 'error',
  });
  try {
    const url = new URL(route, previewUrl).toString();
    const runLighthouse = async () => {
      const result = await lighthouse(url, {
        port: chrome.port,
        output: 'json',
        logLevel: 'error',
        onlyCategories: ['performance', 'seo', 'accessibility'],
        formFactor: 'mobile',
        screenEmulation: { mobile: true, width: 390, height: 844, deviceScaleFactor: 2, disabled: false },
        throttlingMethod: 'simulate',
        extraHeaders: previewBrowserHeaders,
      }, {
        extends: 'lighthouse:default',
        settings: {
          skipAudits: ['is-crawlable', 'robots-txt'],
        },
      });
      return result.lhr;
    };
    const firstLhr = await runLighthouse();
    const lighthouseRuns = [firstLhr];
    const rawMetrics = (lhr) => {
      assert.ok(
        lhr && typeof lhr === 'object' && lhr.categories && lhr.audits,
        'Lighthouse did not return a complete report: ' + JSON.stringify({
          runtimeError: lhr?.runtimeError ?? null,
          lighthouseVersion: lhr?.lighthouseVersion ?? null,
          hasCategories: Boolean(lhr?.categories),
          hasAudits: Boolean(lhr?.audits),
        }),
      );
      return {
        performanceScore: lhr.categories.performance?.score ?? null,
        seoScore: lhr.categories.seo?.score ?? null,
        accessibilityScore: lhr.categories.accessibility?.score ?? null,
        ttfbMs: lhr.audits['server-response-time']?.numericValue ?? null,
        fcpMs: lhr.audits['first-contentful-paint']?.numericValue ?? null,
        lcpMs: lhr.audits['largest-contentful-paint']?.numericValue ?? null,
        cls: lhr.audits['cumulative-layout-shift']?.numericValue ?? null,
        tbtMs: lhr.audits['total-blocking-time']?.numericValue ?? null,
      };
    };
    const initiallyExceedsBudget = (metrics) =>
      metrics.performanceScore === null || metrics.performanceScore < report.budgets.performanceScore
      || metrics.seoScore === null || metrics.seoScore < report.budgets.seoScore
      || metrics.fcpMs === null || metrics.fcpMs >= report.budgets.fcpMs
      || metrics.lcpMs === null || metrics.lcpMs > report.budgets.lcpMs
      || metrics.cls === null || metrics.cls > report.budgets.cls
      || metrics.tbtMs === null || metrics.tbtMs > report.budgets.tbtMs;
    if (route === storefrontFixtureRoute || initiallyExceedsBudget(rawMetrics(firstLhr))) {
      console.log(
        (route === storefrontFixtureRoute ? 'Collecting three mobile samples for the storefront fixture: '
          : '::warning::Initial Lighthouse sample exceeded a mobile budget for ' + route + '; ')
        + 'evaluating the median of three.',
      );
      lighthouseRuns.push(await runLighthouse(), await runLighthouse());
    }
    const median = (values) => {
      const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
      if (sorted.length !== values.length) return null;
      const middle = Math.floor(sorted.length / 2);
      return sorted.length % 2
        ? sorted[middle]
        : (sorted[middle - 1] + sorted[middle]) / 2;
    };
    // A budget still fails when at least two of three samples
    // miss it. The thresholds are unchanged; the median prevents a single
    // noisy simulated-throttling outlier from failing an otherwise healthy build.
    assert.equal(median([566, 53, 50]), 53, 'Lighthouse median must reject one isolated TBT outlier.');
    const sampleMetrics = lighthouseRuns.map(rawMetrics);
    const metrics = Object.fromEntries(
      Object.keys(sampleMetrics[0]).map((key) => [key, median(sampleMetrics.map((sample) => sample[key]))]),
    );
    const representativeLhr = lighthouseRuns.reduce((best, candidate) => {
      const candidateTbt = rawMetrics(candidate).tbtMs;
      const bestTbt = rawMetrics(best).tbtMs;
      if (!Number.isFinite(metrics.tbtMs)) return firstLhr;
      if (!Number.isFinite(bestTbt)) return candidate;
      if (!Number.isFinite(candidateTbt)) return best;
      return Math.abs(candidateTbt - metrics.tbtMs) < Math.abs(bestTbt - metrics.tbtMs)
        ? candidate
        : best;
    }, lighthouseRuns[0]);
    const diagnosticContext = await diagnosticBrowser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      extraHTTPHeaders: previewBrowserHeaders,
    });
    const diagnosticPage = await diagnosticContext.newPage();
    await diagnosticPage.addInitScript(() => {
      const shifts = [];
      Object.defineProperty(window, '__nexoraLayoutShifts', { value: shifts, configurable: false });
      if ('PerformanceObserver' in window) {
        try {
          const observer = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              if (entry.hadRecentInput) continue;
              const sources = (entry.sources || []).map((source) => {
                const node = source.node;
                const selector = node
                  ? [node.tagName?.toLowerCase(), node.id ? '#' + node.id : '', typeof node.className === 'string' && node.className.trim() ? '.' + node.className.trim().split(/\s+/).slice(0, 3).join('.') : ''].join('')
                  : null;
                return {
                  selector,
                  snippet: node?.outerHTML?.slice(0, 320) || null,
                  previousRect: source.previousRect ? {
                    x: source.previousRect.x, y: source.previousRect.y,
                    width: source.previousRect.width, height: source.previousRect.height,
                  } : null,
                  currentRect: source.currentRect ? {
                    x: source.currentRect.x, y: source.currentRect.y,
                    width: source.currentRect.width, height: source.currentRect.height,
                  } : null,
                };
              });
              shifts.push({ value: entry.value, startTime: entry.startTime, sources });
            }
          });
          observer.observe({ type: 'layout-shift', buffered: true });
        } catch { /* Layout Shift attribution is not supported in every Chromium build. */ }
      }
    });
    let layoutShiftDiagnostics = [];
    let visualDiagnostics = null;
    try {
      await diagnosticPage.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
      await diagnosticPage.waitForTimeout(2000);
      layoutShiftDiagnostics = await diagnosticPage.evaluate(() => window.__nexoraLayoutShifts || []);
      visualDiagnostics = await diagnosticPage.evaluate(() => {
        const navigation = performance.getEntriesByType('navigation')[0];
        const resources = performance.getEntriesByType('resource');
        const bytes = (resource) => resource.transferSize || resource.encodedBodySize || 0;
        const scripts = resources.filter((resource) =>
          resource.initiatorType === 'script' || /\.m?js(?:[?#]|$)/i.test(resource.name)
        );
        return {
        navigation: navigation ? {
          domContentLoadedMs: Math.round(navigation.domContentLoadedEventEnd - navigation.startTime),
          loadEventMs: Math.round(navigation.loadEventEnd - navigation.startTime),
        } : null,
        resources: {
          count: resources.length,
          jsCount: scripts.length,
          totalTransferBytes: resources.reduce((sum, resource) => sum + bytes(resource), 0),
          jsTransferBytes: scripts.reduce((sum, resource) => sum + bytes(resource), 0),
        },
        fontStatus: document.fonts?.status || 'unknown',
        fonts: document.fonts ? {
          hanken: document.fonts.check('16px "Hanken Grotesk"'),
          manrope: document.fonts.check('16px Manrope'),
          poppins: document.fonts.check('16px Poppins'),
        } : null,
        images: [...document.images].slice(0, 30).map((image) => ({
          src: image.currentSrc || image.src,
          complete: image.complete,
          naturalWidth: image.naturalWidth,
          naturalHeight: image.naturalHeight,
          width: image.getBoundingClientRect().width,
          height: image.getBoundingClientRect().height,
        })),
      };
      });
    } catch (diagnosticError) {
      layoutShiftDiagnostics = [{ diagnosticError: diagnosticError instanceof Error ? diagnosticError.message : String(diagnosticError) }];
    } finally {
      await diagnosticContext.close();
    }
    const lhr = representativeLhr;
    const page = {
      path: route,
      finalUrl: lhr.finalDisplayedUrl,
      ...metrics,
      lighthouseSampleCount: lighthouseRuns.length,
      lighthouseSamples: sampleMetrics,
      lighthouseSampling: lighthouseRuns.length === 1
        ? 'single'
        : 'median-of-3-after-initial-budget-exceeded',
      statusCode: lhr.audits['http-status-code']?.details?.items?.[0]?.httpStatusCode ?? null,
      layoutShiftDiagnostics,
      visualDiagnostics,
    };
    if (route === storefrontFixtureRoute) {
      const fixtureResponse = await fetch(url, {
        headers: previewFetchHeaders,
        signal: AbortSignal.timeout(15000),
      });
      assert.equal(fixtureResponse.status, 200, 'The ?site= storefront fixture must return HTTP 200.');
      assert.equal(fixtureResponse.headers.get('x-nexora-ssr-stage'), 'published-render',
        'The synthetic fixture must still pass through the published SSR renderer.');
      assert.match(fixtureResponse.headers.get('x-nexora-ssr-lookup') || '', /^(local|preview)-fixture$/,
        'The query-param route must identify its isolated fixture source, never the production database.');
      const fixtureHtml = await fixtureResponse.text();
      assert.match(fixtureHtml, /NEXORA Offline SSR Fixture Salon/,
        'The query-param route must render the correct tenant fixture server-side.');
      assert.match(fixtureHtml, /Offline Signature Haircut/,
        'The query-param route must contain its service content in SSR HTML.');

      const runDesktopLighthouse = () => lighthouse(url, {
        port: chrome.port,
        output: 'json',
        logLevel: 'error',
        onlyCategories: ['performance', 'seo', 'accessibility'],
        formFactor: 'desktop',
        screenEmulation: { mobile: false, width: 1365, height: 768, deviceScaleFactor: 1, disabled: false },
        throttlingMethod: 'simulate',
        extraHeaders: previewBrowserHeaders,
      }, {
        extends: 'lighthouse:default',
        settings: { skipAudits: ['is-crawlable', 'robots-txt'] },
      });
      // Use the same fixed three-run sampling policy as the mobile fixture.
      // Keep all samples and apply exactly the existing strict budgets.
      page.desktopSamples = [];
      for (let sample = 0; sample < 3; sample++) {
        page.desktopSamples.push(rawMetrics((await runDesktopLighthouse()).lhr));
      }
      page.desktop = Object.fromEntries(
        Object.keys(page.desktopSamples[0]).map(key =>
          [key, median(page.desktopSamples.map(sample => sample[key]))]),
      );
      console.log('Storefront desktop samples (FCP/LCP ms): ' +
        JSON.stringify(page.desktopSamples.map(({ fcpMs, lcpMs }) => ({ fcpMs, lcpMs }))));
      page.desktopFailures = [];
      if (page.desktop.fcpMs === null || page.desktop.fcpMs >= report.budgets.desktopFcpMs) {
        page.desktopFailures.push('desktop FCP is not under 3 seconds');
      }
      if (page.desktop.lcpMs === null || page.desktop.lcpMs >= report.budgets.desktopLcpMs) {
        page.desktopFailures.push('desktop LCP is not under 3 seconds');
      }
      if (page.desktopFailures.length) failed = true;
    }

    const seoAuditFailures = (lhr.categories.seo?.auditRefs ?? [])
      .filter((auditRef) => auditRef.weight > 0 && lhr.audits[auditRef.id]?.score !== 1)
      .map((auditRef) => {
        const audit = lhr.audits[auditRef.id] ?? {};
        return {
          id: auditRef.id,
          title: audit.title,
          score: audit.score,
          displayValue: audit.displayValue ?? null,
          explanation: audit.explanation ?? null,
          description: audit.description ?? null,
        };
      });
    const shiftElements = lhr.audits['layout-shift-elements']?.details?.items ?? [];
    const shiftCulprits = lhr.audits['layout-shift-culprits']?.details?.items ?? [];
    page.seoAuditFailures = seoAuditFailures;
    page.layoutShiftElements = shiftElements.slice(0, 8).map((item) => ({
      selector: item.node?.selector ?? null,
      snippet: item.node?.snippet ?? null,
      score: item.score ?? item.totalScore ?? null,
      cause: item.cause ?? null,
    }));
    page.layoutShiftCulprits = shiftCulprits.slice(0, 8).map((item) => ({
      selector: item.node?.selector ?? null,
      snippet: item.node?.snippet ?? null,
      score: item.score ?? null,
      subparts: item.subparts ?? null,
    }));
    const failures = [];
    if (page.performanceScore === null || page.performanceScore < report.budgets.performanceScore) failures.push('performance score below budget');
    if (page.seoScore === null || page.seoScore < report.budgets.seoScore) failures.push('SEO score below budget');
    if (page.fcpMs === null || page.fcpMs >= report.budgets.fcpMs) failures.push('FCP is not under 3 seconds');
    if (page.lcpMs === null || page.lcpMs > report.budgets.lcpMs) failures.push('LCP above budget');
    if (page.cls === null || page.cls > report.budgets.cls) failures.push('CLS above budget');
    if (page.desktopFailures?.length) failures.push(...page.desktopFailures);
    if (page.tbtMs === null || page.tbtMs > report.budgets.tbtMs) failures.push('TBT above budget');
    if (lhr.audits['http-status-code']?.score !== 1) failures.push('HTTP response is not a successful 2xx response');
    if (page.statusCode !== null && page.statusCode !== 200) failures.push('HTTP status is not 200');
    page.failures = failures;
    if (failures.length) failed = true;
    report.pages.push(page);
  } finally {
    await chrome.kill();
  }
}
await diagnosticBrowser.close();
report.overallStatus = failed ? 'FAIL' : 'PASS';
report.generatedAt = new Date().toISOString();
writeFileSync(join(reportDir, 'lighthouse-mobile-report.json'), JSON.stringify(report, null, 2) + '\n');
const summary = [
  '## Lighthouse mobile preview audit: ' + report.overallStatus,
  '',
  '| Route | Performance | SEO | Accessibility | TTFB | FCP | LCP | CLS | TBT | JS transferred | Load event |',
  '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
  ...report.pages.map(page => '| ' + page.path + ' | ' + Math.round((page.performanceScore || 0) * 100) + ' | ' + Math.round((page.seoScore || 0) * 100) + ' | ' + Math.round((page.accessibilityScore || 0) * 100) + ' | ' + Math.round(page.ttfbMs || 0) + ' ms | ' + Math.round(page.fcpMs || 0) + ' ms | ' + Math.round(page.lcpMs || 0) + ' ms | ' + Number(page.cls || 0).toFixed(3) + ' | ' + Math.round(page.tbtMs || 0) + ' ms | ' + Math.round((page.visualDiagnostics?.resources?.jsTransferBytes || 0) / 1024) + ' KB | ' + Math.round(page.visualDiagnostics?.navigation?.loadEventMs || 0) + ' ms |'),
  '',
  'Budgets: mobile LCP <= 2.5s, mobile FCP < 3.0s, query-param desktop FCP/LCP < 3.0s, CLS <= 0.10, TBT <= 300ms, Performance >= 80, SEO >= 95.',
  'TTFB, document load-event time and transferred JavaScript bytes are diagnostic measurements, not fixed network-independent budgets.',
  'INP is not claimed by this lab run. It needs real-user interaction data.',
  '',
  ...report.pages.map(page => page.path + ': ' + (page.failures.length ? page.failures.join(', ') : 'PASS')),
  '',
  ...report.pages.flatMap(page => [
    '### Diagnostics: ' + page.path,
    'SEO failures: ' + (page.seoAuditFailures.length ? page.seoAuditFailures.map(item => item.id + ' (' + item.score + ')').join(', ') : 'none'),
    'SEO details: ' + (page.seoAuditFailures.length ? page.seoAuditFailures.map(item => item.id + ': ' + (item.explanation || item.displayValue || item.title)).join(' | ') : 'none'),
    'CLS elements: ' + (page.layoutShiftElements.length ? page.layoutShiftElements.map(item => (item.selector || item.snippet || 'unknown') + ' [' + item.score + ']').join('; ') : 'not reported'),
    'CLS culprits: ' + (page.layoutShiftCulprits.length ? page.layoutShiftCulprits.map(item => (item.selector || item.snippet || 'unknown') + ' [' + item.score + ']').join('; ') : 'not reported'),
  ]),
].join('\n') + '\n';
if (process.env.GITHUB_STEP_SUMMARY) {
  const { appendFileSync } = await import('node:fs');
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
}
console.log(summary);
assert.equal(report.overallStatus, 'PASS', 'All public preview pages must satisfy the mobile Lighthouse budgets.');
