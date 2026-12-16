// Shared real-browser user journey for InternRadar (#131, #70).
// Covers landing -> vacancy search & filtering -> opening vacancy details ->
// application initiation (authenticated seeded candidate or guest gate), with
// deterministic fixtures, realistic think times, mocked metered external APIs
// (Jooble and OpenAI), and Web Vitals + browser error collection.
import { browser } from 'k6/browser';
import { check, sleep } from 'k6';
import exec from 'k6/execution';
import { Counter, Trend } from 'k6/metrics';

export const FRONTEND_URL = (__ENV.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
const LOAD_TEST_PASSWORD = __ENV.LOAD_TEST_PASSWORD || '';
const SEED_CANDIDATES = Number(__ENV.SEED_CANDIDATES || 2000);
const THINK_SCALE = __ENV.THINK_SCALE === undefined || __ENV.THINK_SCALE === ''
  ? 1
  : Number(__ENV.THINK_SCALE);
const MOCK_EXTERNAL_APIS = __ENV.MOCK_EXTERNAL_APIS !== '0';
const BROWSER_AUTH = __ENV.BROWSER_AUTH !== '0' && Boolean(LOAD_TEST_PASSWORD);
const SUBMIT_APPLICATION = __ENV.SUBMIT_APPLICATION === '1';

// Deterministic search fixtures aligned with manage.py seed_load_test.
const SEARCH_FIXTURES = [
  { keyword: 'Python', city: 'Almaty', workFormat: 'remote', opportunityType: 'internship' },
  { keyword: 'Backend', city: 'Astana', workFormat: 'hybrid', opportunityType: 'junior' },
  { keyword: 'Frontend', city: 'Almaty', workFormat: 'on_site', opportunityType: 'internship' },
  { keyword: 'QA', city: 'Shymkent', workFormat: 'remote', opportunityType: 'trainee' },
  { keyword: 'Data', city: 'Astana', workFormat: '', opportunityType: 'internship' },
  { keyword: 'DevOps', city: '', workFormat: 'hybrid', opportunityType: 'junior' },
];

export const PAGE_ERROR_INIT_SCRIPT = `
  window.__irLoadErrors = { pageErrors: 0 };
  window.addEventListener('error', function () {
    window.__irLoadErrors.pageErrors += 1;
  });
  window.addEventListener('unhandledrejection', function () {
    window.__irLoadErrors.pageErrors += 1;
  });
`;

export const browserConsoleErrors = new Counter('browser_console_errors');
export const browserPageErrors = new Counter('browser_page_errors');
export const browserHttpErrors = new Counter('browser_http_errors');
export const browserFlowDuration = new Trend('browser_flow_duration', true);

export const BROWSER_THRESHOLDS = {
  browser_web_vital_lcp: ['p(75)<2500'],
  browser_web_vital_fcp: ['p(75)<1800'],
  browser_web_vital_cls: ['p(75)<0.1'],
  browser_web_vital_inp: ['p(75)<200'],
  browser_page_errors: ['count==0'],
  browser_console_errors: ['count==0'],
  browser_http_errors: ['count==0'],
  'checks{persona:browser}': ['rate>0.95'],
};

function pause(minSeconds, maxSeconds) {
  const duration = (minSeconds + Math.random() * (maxSeconds - minSeconds)) * THINK_SCALE;
  if (duration > 0) sleep(duration);
}

function deterministicFixture() {
  const vu = exec.vu.idInTest || 1;
  const iter = exec.vu.iterationInScenario || 0;
  return {
    fixture: SEARCH_FIXTURES[(vu + iter) % SEARCH_FIXTURES.length],
    candidateEmail: `candidate${(vu * 97 + iter) % SEED_CANDIDATES}@load.internradar.test`,
  };
}

export async function installExternalApiMocks(page) {
  if (!MOCK_EXTERNAL_APIS) return;
  // k6/browser matches RegExp URL patterns reliably across paths and query strings.
  await page.route(/\/api\/vacancies\/jooble\//, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Cache-Control': 'no-store' },
      body: JSON.stringify({
        results: [
          {
            id: 'load-mock-1',
            title: 'Mocked Junior Python Developer',
            company: 'Load Test External Co',
            location: 'Almaty',
            opportunity_type: 'junior',
            source: 'Jooble',
            source_url: 'https://kz.jooble.org/jdp/1',
          },
        ],
      }),
    });
  });

  await page.route(/\/api\/candidate\/vacancies\/\d+\/match\//, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        match_level: 'moderate',
        matched_skills: ['Python'],
        skill_gaps: ['Django'],
        explanation: 'Mocked deterministic fit summary for browser load testing.',
        source: 'rule_based',
        notice: 'Mocked load-test response; OpenAI was not called.',
        assessment_mode: 'profile_skills',
      }),
    });
  });
}

export function attachPageListeners(page) {
  page.on('console', (msg) => {
    if (typeof msg.type === 'function' && msg.type() === 'error') {
      browserConsoleErrors.add(1);
    }
  });
  page.on('response', (res) => {
    const status = typeof res.status === 'function' ? res.status() : 0;
    if (status >= 500) browserHttpErrors.add(1);
  });
}

async function waitForSearchSettled(page) {
  // Yield briefly so React commits the in-flight search loading state before polling.
  sleep(0.25);
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const loading = await page.locator('[role="progressbar"]').count();
    if (loading === 0) {
      if ((await page.locator('a.vacancy-title-link').count()) > 0) return true;
      if ((await page.locator('.state-box-empty').count()) > 0) return false;
    }
    sleep(0.15);
  }
  return (await page.locator('a.vacancy-title-link').count()) > 0;
}

async function collectPageErrors(page) {
  try {
    const clientErrors = await page.evaluate(
      () => window.__irLoadErrors || { pageErrors: 0 },
    );
    if (clientErrors && clientErrors.pageErrors > 0) {
      browserPageErrors.add(clientErrors.pageErrors);
    }
  } catch {
    // Page may already be closed or mid-navigation on teardown.
  }
}

export async function browserVisit() {
  const startedAt = Date.now();
  const { fixture, candidateEmail } = deterministicFixture();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  // k6/browser supports addInitScript on BrowserContext (not on Page).
  await context.addInitScript(PAGE_ERROR_INIT_SCRIPT);
  const page = await context.newPage();

  try {
    attachPageListeners(page);
    await installExternalApiMocks(page);

    if (BROWSER_AUTH) {
      await page.goto(`${FRONTEND_URL}/auth/sign-in`, { waitUntil: 'networkidle' });
      await page.locator('#signin-email').fill(candidateEmail);
      await page.locator('#signin-password').fill(LOAD_TEST_PASSWORD);
      await page.locator('button[type="submit"]').first().click();
      await page.locator('#filter-city').waitFor({ state: 'visible' });
      await page.waitForLoadState('networkidle');
      check(page.url(), { 'browser signed in': (u) => !u.includes('/auth/sign-in') });
      await collectPageErrors(page);
      pause(1.5, 3);
    }

    // 1. Landing page
    await page.goto(`${FRONTEND_URL}/`, { waitUntil: 'networkidle' });
    await page.locator('#hero-q').waitFor({ state: 'visible' });
    check(await page.title(), { 'home has title': (t) => t.length > 0 });
    pause(2, 5);

    // 2. Vacancy search and filtering (React Router client-side navigation)
    await page.locator('#hero-q').fill(fixture.keyword);
    await page.locator('button.search-dock-submit').first().click();
    await page.locator('#filter-city').waitFor({ state: 'visible' });
    await waitForSearchSettled(page);
    check(page.url(), { 'navigated to vacancy search': (u) => u.includes('/vacancies') });
    pause(2, 4);

    if (fixture.city) {
      await page.locator('#filter-city').fill(fixture.city);
    }
    if (fixture.workFormat) {
      await page.locator('#filter-work-format').selectOption(fixture.workFormat);
    }
    if (fixture.opportunityType) {
      await page.locator('#filter-opportunity-type').selectOption(fixture.opportunityType);
    }
    await page.locator('form.filter-panel button[type="submit"]').first().click();
    let hasCards = await waitForSearchSettled(page);
    pause(2, 4);

    // Fall back to unfiltered search if a narrow seed combo returned 0 cards.
    if (!hasCards || (await page.locator('a.vacancy-title-link').count()) === 0) {
      await page.locator('form.filter-panel button[type="button"]').last().click();
      hasCards = await waitForSearchSettled(page);
    }
    const firstCard = page.locator('a.vacancy-title-link').first();
    await firstCard.waitFor({ state: 'visible' });

    // 3. Open vacancy details
    await firstCard.click();
    await page.locator('#fit-assessment-heading').waitFor({ state: 'visible' });
    await page.waitForLoadState('networkidle');
    check(page.url(), { 'opened vacancy detail': (u) => /\/vacancies\/\d+/.test(u) });
    pause(3, 6);

    // 4. Application initiation
    if (BROWSER_AUTH) {
      const applyLink = page.locator('a[href*="/candidate/applications?apply="]').first();
      await applyLink.waitFor({ state: 'visible' });
      await applyLink.click();
      await page.locator('#apply-heading').waitFor({ state: 'visible' });
      const applyHeadingVisible = await page.locator('#apply-heading').isVisible();
      check(applyHeadingVisible, { 'application form initiated': (ok) => ok === true });
      if (SUBMIT_APPLICATION) {
        const submitBtn = page
          .locator('section[aria-labelledby="apply-heading"] button[type="submit"]')
          .first();
        if (await submitBtn.isEnabled()) {
          await submitBtn.click();
          await page.waitForLoadState('networkidle');
        }
      }
      pause(1.5, 3);
    } else {
      const signInToApply = page.locator('a[href="/auth/sign-in"]').first();
      await signInToApply.waitFor({ state: 'visible' });
      await signInToApply.click();
      await page.locator('#signin-email').waitFor({ state: 'visible' });
      const emailVisible = await page.locator('#signin-email').isVisible();
      check(emailVisible, { 'guest application gate reached': (ok) => ok === true });
      pause(1, 2);
    }
  } finally {
    await collectPageErrors(page);
    browserFlowDuration.add(Date.now() - startedAt);
    await page.close();
    await context.close();
  }
}
