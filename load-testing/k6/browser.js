// Real-browser users for InternRadar (#70): headless Chromium clicks through the
// frontend while protocol.js produces the bulk of the traffic. Measures Web Vitals
// (LCP, FCP, CLS, INP) that k6/browser reports as browser_web_vital_* metrics.
//   K6_BROWSER_HEADLESS=true k6 run -e FRONTEND_URL=https://internradar.example browser.js
// BROWSER_VUS sets how many browsers run at once (default 2 per 1K tier step, max 20).
import { browser } from 'k6/browser';
import { check, sleep } from 'k6';
import { loadModel } from './lib/config.js';

const FRONTEND_URL = (__ENV.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
const model = loadModel();
const vus = Number(__ENV.BROWSER_VUS || Math.min(20, Math.max(1, Math.round(model.users / 5000))));

export const options = {
  scenarios: {
    ui: {
      executor: 'constant-vus',
      vus,
      duration: __ENV.DURATION || '3m',
      options: { browser: { type: 'chromium' } },
      tags: { tier: model.tierName, persona: 'browser' },
    },
  },
  thresholds: {
    browser_web_vital_lcp: ['p(75)<2500'],
    browser_web_vital_fcp: ['p(75)<1800'],
    browser_web_vital_cls: ['p(75)<0.1'],
    checks: ['rate>0.95'],
  },
};

export default async function () {
  const page = await browser.newPage();
  try {
    await page.goto(`${FRONTEND_URL}/`, { waitUntil: 'networkidle' });
    check(await page.title(), { 'home has a title': (t) => t.length > 0 });
    sleep(3);

    // Search like a person: type a skill, submit, open the first vacancy card.
    const searchBox = page.locator('input[type="search"], input[name="q"]').first();
    await searchBox.fill('Python');
    await searchBox.press('Enter');
    await page.waitForLoadState('networkidle');
    sleep(2);

    const firstCard = page.locator('a[href*="/vacancies/"]').first();
    await Promise.all([page.waitForNavigation(), firstCard.click()]);
    check(page.url(), { 'opened a vacancy': (u) => u.includes('/vacancies/') });
    sleep(5);

    await page.goBack();
    await page.waitForLoadState('networkidle');
    sleep(2);
  } finally {
    await page.close();
  }
}
