// Protocol-level user simulation for InternRadar (#70).
//   k6 run -e TIER=10k -e BASE_URL=https://api.example -e LOAD_TEST_PASSWORD=... protocol.js
// See load-testing/README.md for every parameter.
import { fail } from 'k6';
import { loadModel, PERSONAS } from './lib/config.js';
import { browse, search, apply, employer } from './lib/personas.js';

export { browse, search, apply, employer };

const model = loadModel();

function scenario(exec, weight) {
  const rate = Math.max(1, Math.round(model.sessionsPerMinute * weight));
  // Each iteration is one whole session, so VUs ~ rate * session length (Little's Law) plus headroom.
  const vus = Math.ceil((rate / 60) * model.sessionSeconds * model.thinkScale * 1.5) + 5;
  return {
    executor: 'ramping-arrival-rate',
    exec,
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
    tags: { persona: exec, tier: model.tierName },
  };
}

export const options = {
  scenarios: Object.fromEntries(
    Object.entries(PERSONAS).filter(([, w]) => w > 0).map(([name, w]) => [name, scenario(name, w)])
  ),
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:vacancies list}': ['p(95)<800'],
    'http_req_duration{name:vacancies search}': ['p(95)<800'],
    'http_req_duration{name:vacancy detail}': ['p(95)<500'],
    checks: ['rate>0.99'],
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  // Without the password the sign-in personas would end every visit silently.
  if ((PERSONAS.apply > 0 || PERSONAS.employer > 0) && !__ENV.LOAD_TEST_PASSWORD) {
    fail('Set LOAD_TEST_PASSWORD (or WEIGHT_APPLY=0 WEIGHT_EMPLOYER=0)');
  }
  console.log(`tier=${model.tierName} users=${model.users} lambda=${model.lambda.toFixed(2)}/s ` +
    `concurrent=${model.concurrentUsers} targetRps=${model.targetRps.toFixed(1)}`);
}
