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

export const browserConsoleErrors = new Counter('browser_console_errors');
export const browserPageErrors = new Counter('browser_page_errors');
export const browserHttpErrors = new Counter('browser_http_errors');
export const browserFlowDuration = new Trend('browser_flow_duration', true);

export const BROWSER_THRESHOLDS = {
  browser_web_vital_lcp: ['p(75)<2500'],
  browser_web_vital_fcp: ['p(75)<1800'],
  browser_web_vital_cls: ['p(75)<0.1'],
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

async function installExternalApiMocks(page) {
  if (!MOCK_EXTERNAL_APIS) return;
  await page.route(/\/api\/vacancies\/jooble\/(\?.*)?$/, async (route) => {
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

  await page.route(/\/api\/candidate\/vacancies\/\d+\/match\/$/, async (route) => {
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

async function installErrorCollectors(page) {
  await page.addInitScript(() => {
    window.__irLoadErrors = { pageErrors: 0, consoleErrors: 0 };
    window.addEventListener('error', () => {
      window.__irLoadErrors.pageErrors += 1;
    });
    window.addEventListener('unhandledrejection', () => {
      window.__irLoadErrors.pageErrors += 1;
    });
    const origError = console.error.bind(console);
    console.error = (...args) => {
      window.__irLoadErrors.consoleErrors += 1;
      origError(...args);
    };
  });

  if (typeof page.on === 'function') {
    page.on('response', (res) => {
      const status = typeof res.status === 'function' ? res.status() : 0;
      if (status >= 500) browserHttpErrors.add(1);
    });
  }
}

export async function browserVisit() {
  const startedAt = Date.now();
  const { fixture, candidateEmail } = deterministicFixture();
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    await installErrorCollectors(page);
    await installExternalApiMocks(page);

    if (BROWSER_AUTH) {
      await page.goto(`${FRONTEND_URL}/auth/sign-in`, { waitUntil: 'networkidle' });
      await page.locator('#signin-email').fill(candidateEmail);
      await page.locator('#signin-password').fill(LOAD_TEST_PASSWORD);
      await page.locator('button[type="submit"]').click();
      await page.locator('h1#main-content').waitFor({ state: 'visible' });
      await page.waitForLoadState('networkidle');
      check(page.url(), { 'browser signed in': (u) => !u.includes('/auth/sign-in') });
      pause(1.5, 3);
    }

    // 1. Landing page
    await page.goto(`${FRONTEND_URL}/`, { waitUntil: 'networkidle' });
    check(await page.title(), { 'home has title': (t) => t.length > 0 });
    pause(2, 5);

    // 2. Vacancy search and filtering (React Router client-side navigation)
    const heroQuery = page.locator('#hero-q');
    await heroQuery.fill(fixture.keyword);
    await page.locator('button.search-dock-submit').click();
    await page.locator('#filter-city').waitFor({ state: 'visible' });
    await page.waitForLoadState('networkidle');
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
    await page.locator('button[type="submit"]:has-text("Apply filters")').click();
    await page.waitForLoadState('networkidle');
    pause(2, 4);

    // Fall back to unfiltered search if a narrow random seed combo returned 0 cards.
    let firstCard = page.locator('a.vacancy-title-link').first();
    if ((await firstCard.count()) === 0) {
      await page.locator('button:has-text("Clear filters")').first().click();
      await page.waitForLoadState('networkidle');
      firstCard = page.locator('a.vacancy-title-link').first();
    }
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
      await applyLink.click();
      await page.locator('#apply-heading').waitFor({ state: 'visible' });
      const applyHeadingVisible = await page.locator('#apply-heading').isVisible();
      check(applyHeadingVisible, { 'application form initiated': (ok) => ok === true });
      if (SUBMIT_APPLICATION) {
        const submitBtn = page.locator('button[type="submit"]:has-text("Submit application")');
        if (await submitBtn.isEnabled()) {
          await submitBtn.click();
          await page.waitForLoadState('networkidle');
        }
      }
      pause(1.5, 3);
    } else {
      const signInToApply = page.locator('a[href="/auth/sign-in"]').first();
      await signInToApply.click();
      await page.locator('#signin-email').waitFor({ state: 'visible' });
      const emailVisible = await page.locator('#signin-email').isVisible();
      check(emailVisible, { 'guest application gate reached': (ok) => ok === true });
      pause(1, 2);
    }

    const clientErrors = await page.evaluate(
      () => window.__irLoadErrors || { pageErrors: 0, consoleErrors: 0 },
    );
    if (clientErrors.pageErrors > 0) browserPageErrors.add(clientErrors.pageErrors);
    if (clientErrors.consoleErrors > 0) browserConsoleErrors.add(clientErrors.consoleErrors);
  } finally {
    browserFlowDuration.add(Date.now() - startedAt);
    await page.close();
    await context.close();
  }
}
