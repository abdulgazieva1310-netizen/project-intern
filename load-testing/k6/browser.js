// Real-browser users for InternRadar (#70, #131): headless Chromium clicks through
// the React client (search, filter, vacancy detail, application initiation) while
// reporting Web Vitals (LCP, FCP, CLS, INP) and browser errors.
//   K6_BROWSER_HEADLESS=true k6 run -e TIER=25k -e FRONTEND_URL=https://internradar.kz load-testing/k6/browser.js
import { browserVusForTier, loadModel } from './lib/config.js';
import { BROWSER_THRESHOLDS, browserVisit } from './lib/browser-scenario.js';

const model = loadModel();
const vus = browserVusForTier(model.users);

export const options = {
  scenarios: {
    ui: {
      executor: 'constant-vus',
      vus,
      duration: __ENV.DURATION || model.duration,
      options: { browser: { type: 'chromium' } },
      tags: { tier: model.tierName, persona: 'browser' },
    },
  },
  thresholds: BROWSER_THRESHOLDS,
  summaryTrendStats: ['avg', 'med', 'p(75)', 'p(95)', 'p(99)', 'max'],
};

export default async function () {
  await browserVisit();
}
