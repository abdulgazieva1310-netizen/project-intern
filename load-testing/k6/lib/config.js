// Load model for InternRadar (#70). Every number here is documented in
// docs/load-testing/REPORT.md, section "Little's Law".
//
// TIER is the number of active users in the busiest hour of the day.
// Each user makes one visit (a session) that lasts SESSION_SECONDS.
//   arrival rate   lambda = TIER / 3600            sessions per second
//   concurrent VUs L      = lambda * W             (Little's Law, W = session length)
//   target RPS            = lambda * REQUESTS_PER_SESSION

export const TIERS = {
  '1k': 1000, '5k': 5000, '10k': 10000, '25k': 25000,
  '50k': 50000, '75k': 75000, '100k': 100000,
};

function num(name, fallback) {
  const value = __ENV[name];
  return value === undefined || value === '' ? fallback : Number(value);
}

export const PERSONAS = {
  browse: num('WEIGHT_BROWSE', 0.60),   // readers: list, open vacancies, companies
  apply: num('WEIGHT_APPLY', 0.25),     // candidates: sign in, apply, edit profile
  search: num('WEIGHT_SEARCH', 0.10),   // power users: many filtered searches
  employer: num('WEIGHT_EMPLOYER', 0.05), // async-heavy: review applications -> notifications/e-mail jobs
};

export function loadModel() {
  const tierName = (__ENV.TIER || '1k').toLowerCase();
  const users = TIERS[tierName] || Number(tierName);
  if (!users) throw new Error(`Unknown TIER ${__ENV.TIER}; use one of ${Object.keys(TIERS).join(', ')}`);
  const sessionSeconds = num('SESSION_SECONDS', 120);
  const requestsPerSession = num('REQUESTS_PER_SESSION', 9);
  const peakFactor = num('PEAK_FACTOR', 1); // >1 simulates a spike above the busy hour
  const lambda = (users / 3600) * peakFactor;
  return {
    tierName,
    users,
    sessionSeconds,
    thinkScale: num('THINK_SCALE', 1),
    lambda,
    concurrentUsers: Math.ceil(lambda * sessionSeconds),
    targetRps: lambda * requestsPerSession,
    ramp: __ENV.RAMP || '1m',
    duration: __ENV.DURATION || '3m',
    // ARRIVAL_RATE (sessions per minute) overrides the tier math when set.
    sessionsPerMinute: num('ARRIVAL_RATE', lambda * 60),
  };
}

// Think time between pages. THINK_SCALE=0.5 halves it (shorter sessions, same RPS per session).
export function thinkSeconds() {
  const scale = num('THINK_SCALE', 1);
  return (8 + Math.random() * 12) * scale; // 8-20 s like a person reading a vacancy card
}

// Browser VU concurrency for a tier (1-20 headless browsers alongside protocol VUs).
export function browserVusForTier(users) {
  if (__ENV.BROWSER_VUS !== undefined && __ENV.BROWSER_VUS !== '') {
    return Number(__ENV.BROWSER_VUS);
  }
  return Math.min(20, Math.max(1, Math.round(users / 5000)));
}
