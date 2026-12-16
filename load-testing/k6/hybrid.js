// Hybrid protocol + real-browser load test for InternRadar (#70, #131).
// Runs all four protocol arrival-rate personas (Little's Law tiers 1K-100K)
// alongside real headless Chromium users measuring LCP, FCP, INP, CLS, and errors.
//   K6_BROWSER_HEADLESS=true k6 run -e TIER=25k \
//     -e BASE_URL=https://api.internradar.kz -e FRONTEND_URL=https://internradar.kz \
//     -e LOAD_TEST_PASSWORD=... load-testing/k6/hybrid.js
import { fail } from 'k6';
import { browserVusForTier, loadModel, PERSONAS } from './lib/config.js';
import { browse, search, apply, employer } from './lib/personas.js';
import { BROWSER_THRESHOLDS, browserVisit } from './lib/browser-scenario.js';

export { browse, search, apply, employer, browserVisit };

const model = loadModel();
const browserVus = browserVusForTier(model.users);

function protocolScenario(execName, weight) {
  const rate = Math.max(1, Math.round(model.sessionsPerMinute * weight));
  const vus = Math.ceil((rate / 60) * model.sessionSeconds * model.thinkScale * 1.5) + 5;
  return {
    executor: 'ramping-arrival-rate',
    exec: execName,
    startRate: 0,
    timeUnit: '1m',
    preAllocatedVUs: vus,
    maxVUs: vus * 2,
    stages: [
      { target: rate, duration: model.ramp },
      { target: rate, duration: model.duration },
      { target: 0, duration: '30s' },
    ],
    gracefulStop: '30s',
    tags: { persona: execName, tier: model.tierName },
  };
}

const scenarios = Object.fromEntries(
  Object.entries(PERSONAS)
    .filter(([, w]) => w > 0)
    .map(([name, w]) => [name, protocolScenario(name, w)]),
);

if (browserVus > 0) {
  scenarios.browser = {
    executor: 'constant-vus',
    exec: 'browserVisit',
    vus: browserVus,
    duration: __ENV.BROWSER_DURATION || model.duration,
    startTime: __ENV.BROWSER_START_TIME || model.ramp,
    options: { browser: { type: 'chromium' } },
    tags: { persona: 'browser', tier: model.tierName },
  };
}

export const options = {
  scenarios,
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:vacancies list}': ['p(95)<800'],
    'http_req_duration{name:vacancies search}': ['p(95)<800'],
    'http_req_duration{name:vacancy detail}': ['p(95)<500'],
    'checks{persona:browse}': ['rate>0.99'],
    'checks{persona:search}': ['rate>0.99'],
    'checks{persona:apply}': ['rate>0.99'],
    'checks{persona:employer}': ['rate>0.99'],
    ...(browserVus > 0 ? BROWSER_THRESHOLDS : {}),
  },
  summaryTrendStats: ['avg', 'med', 'p(75)', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  if ((PERSONAS.apply > 0 || PERSONAS.employer > 0) && !__ENV.LOAD_TEST_PASSWORD) {
    fail('Set LOAD_TEST_PASSWORD (or WEIGHT_APPLY=0 WEIGHT_EMPLOYER=0)');
  }
  console.log(
    `mode=hybrid tier=${model.tierName} users=${model.users} lambda=${model.lambda.toFixed(2)}/s ` +
      `concurrent=${model.concurrentUsers} targetRps=${model.targetRps.toFixed(1)} browserVus=${browserVus}`,
  );
}
