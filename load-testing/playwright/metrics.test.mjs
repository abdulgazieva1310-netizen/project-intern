import test from "node:test";
import assert from "node:assert/strict";
import {
  browserVusForTier,
  deterministicVisitPlan,
  evaluateThresholds,
  formatMarkdownSummary,
  resolveTier,
  summarizeMetric,
  TIERS,
} from "./lib/metrics.mjs";

test("resolves all seven required tiers and scales browser VUs safely", () => {
  const expected = [
    ["1k", 1000, 1],
    ["5k", 5000, 1],
    ["10k", 10000, 2],
    ["25k", 25000, 5],
    ["50k", 50000, 10],
    ["75k", 75000, 15],
    ["100k", 100000, 20],
  ];
  assert.equal(Object.keys(TIERS).length, 7);
  for (const [tier, users, expectedVus] of expected) {
    const resolved = resolveTier(tier);
    assert.equal(resolved.users, users);
    assert.equal(browserVusForTier(resolved.users), expectedVus);
  }
  assert.equal(browserVusForTier(1000, "4"), 4);
  assert.throws(() => resolveTier("bogus"), /Unknown TIER/);
  assert.throws(() => browserVusForTier(1000, "0"), /positive integer/);
});

test("assigns deterministic fixtures and isolated @load.internradar.test accounts", () => {
  const a = deterministicVisitPlan(0, 0, 2000);
  const b = deterministicVisitPlan(0, 0, 2000);
  const c = deterministicVisitPlan(1, 0, 2000);
  assert.deepEqual(a, b);
  assert.match(a.candidateEmail, /^candidate\d+@load\.internradar\.test$/);
  assert.notEqual(a.candidateEmail, c.candidateEmail);
});

test("computes percentiles and evaluates Web Vitals + error thresholds accurately", () => {
  const summary = {
    visits: { completed: 4, failed: 0 },
    vitals: {
      lcpMs: summarizeMetric([400, 500, 600, 800]),
      fcpMs: summarizeMetric([200, 250, 300, 400]),
      inpMs: summarizeMetric([16, 24, 32, 48]),
      inpSupported: true,
      cls: summarizeMetric([0, 0.01, 0.02, 0.03], 4),
    },
    steps: { totalMs: summarizeMetric([1000, 1200, 1400, 1600]) },
    errors: { pageErrors: 0, consoleErrors: 0, http5xx: 0, requestFailed: 0 },
  };
  assert.equal(summary.vitals.lcpMs.p75, 650);
  assert.equal(evaluateThresholds(summary).passed, true);
  assert.match(formatMarkdownSummary(summary), /\| LCP \|/);

  const failing = {
    ...summary,
    vitals: { ...summary.vitals, lcpMs: summarizeMetric([2600, 2800]) },
    errors: { ...summary.errors, pageErrors: 1 },
  };
  const res = evaluateThresholds(failing);
  assert.equal(res.passed, false);
  assert.equal(res.failures.length, 2);
});
