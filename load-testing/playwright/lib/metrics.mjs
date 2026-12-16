// Shared tier math, deterministic fixtures, percentile stats, and threshold checks
// for the Playwright browser load & Web Vitals runner (#131).

export const TIERS = Object.freeze({
  "1k": 1000,
  "5k": 5000,
  "10k": 10000,
  "25k": 25000,
  "50k": 50000,
  "75k": 75000,
  "100k": 100000,
});

// Deterministic search fixtures matching domain/management/commands/seed_load_test.py.
export const SEARCH_FIXTURES = Object.freeze([
  { keyword: "Python", city: "Almaty", workFormat: "remote", opportunityType: "internship" },
  { keyword: "Backend", city: "Astana", workFormat: "hybrid", opportunityType: "junior" },
  { keyword: "Frontend", city: "Almaty", workFormat: "on_site", opportunityType: "internship" },
  { keyword: "QA", city: "Shymkent", workFormat: "remote", opportunityType: "trainee" },
  { keyword: "Data", city: "Astana", workFormat: "", opportunityType: "internship" },
  { keyword: "DevOps", city: "", workFormat: "hybrid", opportunityType: "junior" },
]);

export function resolveTier(rawTier = "1k") {
  const tierName = String(rawTier || "1k").toLowerCase();
  const users = TIERS[tierName] || Number(tierName);
  if (!Number.isFinite(users) || users <= 0) {
    throw new Error(`Unknown TIER "${rawTier}"; expected one of ${Object.keys(TIERS).join(", ")}`);
  }
  return { tierName, users };
}

export function browserVusForTier(users, explicitVus) {
  if (explicitVus !== undefined && explicitVus !== "") {
    const parsed = Number(explicitVus);
    if (!Number.isInteger(parsed) || parsed < 1) {
      throw new Error(`BROWSER_VUS must be a positive integer (got "${explicitVus}")`);
    }
    return parsed;
  }
  return Math.min(20, Math.max(1, Math.round(users / 5000)));
}

export function deterministicVisitPlan(vuIndex, iterationIndex, seedCandidates = 2000) {
  const safeCandidates = Math.max(1, Number(seedCandidates) || 2000);
  const fixture = SEARCH_FIXTURES[(vuIndex + iterationIndex) % SEARCH_FIXTURES.length];
  const candidateIdx = ((vuIndex + 1) * 97 + iterationIndex) % safeCandidates;
  return {
    fixture,
    candidateEmail: `candidate${candidateIdx}@load.internradar.test`,
  };
}

export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (rank - lower);
}

export function summarizeMetric(values, digits = 1) {
  if (!values.length) {
    return { count: 0, min: null, p50: null, p75: null, p95: null, max: null, avg: null };
  }
  const round = (n) => Number(n.toFixed(digits));
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    count: sorted.length,
    min: round(sorted[0]),
    p50: round(percentile(sorted, 50)),
    p75: round(percentile(sorted, 75)),
    p95: round(percentile(sorted, 95)),
    max: round(sorted[sorted.length - 1]),
    avg: round(sum / sorted.length),
  };
}

export function evaluateThresholds(summary) {
  const failures = [];
  if (summary.visits.completed === 0) {
    failures.push("No browser visits completed.");
  }
  if (summary.visits.failed > 0) {
    failures.push(`Browser visits failed: ${summary.visits.failed}.`);
  }
  if (summary.vitals.lcpMs.p75 !== null && summary.vitals.lcpMs.p75 >= 2500) {
    failures.push(`LCP p75 ${summary.vitals.lcpMs.p75} ms >= 2500 ms.`);
  }
  if (summary.vitals.fcpMs.p75 !== null && summary.vitals.fcpMs.p75 >= 1800) {
    failures.push(`FCP p75 ${summary.vitals.fcpMs.p75} ms >= 1800 ms.`);
  }
  if (summary.vitals.cls.p75 !== null && summary.vitals.cls.p75 >= 0.1) {
    failures.push(`CLS p75 ${summary.vitals.cls.p75} >= 0.1.`);
  }
  if (summary.vitals.inpMs.p75 !== null && summary.vitals.inpMs.p75 >= 200) {
    failures.push(`INP p75 ${summary.vitals.inpMs.p75} ms >= 200 ms.`);
  }
  if (summary.errors.pageErrors > 0) {
    failures.push(`Uncaught page errors: ${summary.errors.pageErrors}.`);
  }
  if (summary.errors.consoleErrors > 0) {
    failures.push(`Console errors: ${summary.errors.consoleErrors}.`);
  }
  if (summary.errors.http5xx > 0) {
    failures.push(`HTTP 5xx responses: ${summary.errors.http5xx}.`);
  }
  if (summary.errors.requestFailed > 0) {
    failures.push(`Failed network requests: ${summary.errors.requestFailed}.`);
  }
  return { passed: failures.length === 0, failures };
}

export function formatMarkdownSummary(summary) {
  const fmt = (stat, unit = "ms") =>
    stat.count > 0 ? `${stat.p50} / ${stat.p75} / ${stat.p95} ${unit} (n=${stat.count})` : "n/a";
  return [
    `| Metric | p50 / p75 / p95 |`,
    `|---|---|`,
    `| LCP | ${fmt(summary.vitals.lcpMs)} |`,
    `| FCP | ${fmt(summary.vitals.fcpMs)} |`,
    `| INP | ${summary.vitals.inpSupported ? fmt(summary.vitals.inpMs) : "unsupported"} |`,
    `| CLS (initial load) | ${fmt(summary.vitals.cls, "")} |`,
    ...(summary.vitals.sessionCls
      ? [`| CLS (full SPA session) | ${fmt(summary.vitals.sessionCls, "")} |`]
      : []),
    `| Full browser flow | ${fmt(summary.steps.totalMs)} |`,
    `| Errors (page / console / 5xx / net) | ${summary.errors.pageErrors} / ${summary.errors.consoleErrors} / ${summary.errors.http5xx} / ${summary.errors.requestFailed} |`,
  ].join("\n");
}
