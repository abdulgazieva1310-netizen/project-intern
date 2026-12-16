// Lightweight k6/browser runtime compatibility check (#131).
// Verifies in ~2s with zero backend dependencies that browser-scenario.js loads
// in k6's Goja runtime, context.addInitScript injects page-error tracking, and
// page.route mocks intercept metered Jooble and OpenAI match requests.
//   docker run --rm -v "$PWD/load-testing/k6:/scripts:ro" \
//     -e K6_BROWSER_HEADLESS=true -e K6_BROWSER_ARGS="no-sandbox" \
//     grafana/k6:latest-with-browser run /scripts/browser-compat-check.js
import { browser } from 'k6/browser';
import { check } from 'k6';
import {
  BROWSER_THRESHOLDS,
  PAGE_ERROR_INIT_SCRIPT,
  attachPageListeners,
  installExternalApiMocks,
} from './lib/browser-scenario.js';
import { browserVusForTier, TIERS } from './lib/config.js';

export const options = {
  scenarios: {
    compat: {
      executor: 'shared-iterations',
      vus: 1,
      iterations: 1,
      maxDuration: '30s',
      options: { browser: { type: 'chromium' } },
    },
  },
  thresholds: {
    checks: ['rate==1'],
  },
};

export default async function () {
  check(Object.keys(TIERS).length, {
    'config defines all 7 tiers': (n) => n === 7,
  });
  check(browserVusForTier(100000), {
    'browser VU cap matches 100k tier': (n) => n === 20,
  });
  check(BROWSER_THRESHOLDS, {
    'thresholds include LCP, FCP, INP, CLS': (t) =>
      Boolean(
        t.browser_web_vital_lcp &&
          t.browser_web_vital_fcp &&
          t.browser_web_vital_inp &&
          t.browser_web_vital_cls,
      ),
  });

  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(PAGE_ERROR_INIT_SCRIPT);
  const page = await context.newPage();

  try {
    attachPageListeners(page);
    await installExternalApiMocks(page);

    await page.route('http://compat.load.internradar.test/', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<!doctype html><html><head><title>Compat</title></head><body><h1>InternRadar k6/browser compat</h1></body></html>',
      });
    });

    await page.goto('http://compat.load.internradar.test/', { waitUntil: 'load' });

    const initInstalled = await page.evaluate(
      () =>
        Boolean(window.__irLoadErrors) &&
        typeof window.__irLoadErrors.pageErrors === 'number' &&
        window.__irLoadErrors.pageErrors === 0,
    );
    check(initInstalled, {
      'context.addInitScript installed error tracker': (ok) => ok === true,
    });

    const joobleMock = await page.evaluate(async () => {
      const res = await fetch('/api/vacancies/jooble/?q=python');
      return { status: res.status, data: await res.json() };
    });
    check(joobleMock, {
      'Jooble route mock intercepts request': (r) =>
        r.status === 200 &&
        Array.isArray(r.data.results) &&
        r.data.results[0]?.id === 'load-mock-1',
    });

    const openaiMock = await page.evaluate(async () => {
      const res = await fetch('/api/candidate/vacancies/42/match/', { method: 'POST' });
      return { status: res.status, data: await res.json() };
    });
    check(openaiMock, {
      'OpenAI match route mock intercepts request': (r) =>
        r.status === 200 && r.data.source === 'rule_based',
    });

    const trackedErrors = await page.evaluate(() => {
      window.dispatchEvent(new ErrorEvent('error', { message: 'synthetic-compat-check' }));
      return window.__irLoadErrors.pageErrors;
    });
    check(trackedErrors, {
      'init script counts page error events': (n) => n === 1,
    });
  } finally {
    await page.close();
    await context.close();
  }
}
