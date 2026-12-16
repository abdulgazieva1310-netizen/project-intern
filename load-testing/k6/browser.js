// Real-browser users for InternRadar (#70, #131): headless Chromium clicks through
// the React client (search, filter, vacancy detail, application initiation) while
// reporting Web Vitals (LCP, FCP, CLS, INP) and browser errors.
//   K6_BROWSER_HEADLESS=true k6 run -e TIER=25k -e FRONTEND_URL=https://internradar.kz load-testing/k6/browser.js
import { browserVusForTier, loadModel } from './lib/config.js';
import { BROWSER_THRESHOLDS, browserVisit } from './lib/browser-scenario.js';

const model = loadModel();
const vus = browserVusForTier(model.users);
const iterations = __ENV.BROWSER_ITERATIONS ? Number(__ENV.BROWSER_ITERATIONS) : 0;

const uiScenario = iterations > 0
  ? {
      executor: 'shared-iterations',
      vus,
      iterations,
      maxDuration: __ENV.DURATION || '5m',
      options: { browser: { type: 'chromium' } },
      tags: { tier: model.tierName, persona: 'browser' },
    }
  : {
      executor: 'constant-vus',
      vus,
      duration: __ENV.DURATION || model.duration,
      options: { browser: { type: 'chromium' } },
      tags: { tier: model.tierName, persona: 'browser' },
    };

export const options = {
  scenarios: { ui: uiScenario },
  thresholds: BROWSER_THRESHOLDS,
  summaryTrendStats: ['avg', 'med', 'p(75)', 'p(95)', 'p(99)', 'max'],
};

export default async function () {
  await browserVisit();
}
