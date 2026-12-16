#!/usr/bin/env node
/**
 * Real-browser load & Web Vitals runner for InternRadar (#131, #70).
 * Reuses the existing Playwright Chromium install in e2e/node_modules with zero extra dependencies.
 *
 * Covers:
 *  - Optional isolated candidate sign-in (candidate<N>@load.internradar.test)
 *  - Landing page (/) -> vacancy search & filtering (/vacancies)
 *  - Opening vacancy details (/vacancies/<id>)
 *  - Application initiation (/candidate/applications?apply=<id> or guest /auth/sign-in gate)
 *  - Real Chromium LCP, FCP, INP (where supported), CLS, step timings, and browser errors
 *  - Deterministic route mocking for metered external APIs (Jooble and OpenAI)
 *
 * Usage (from repo root):
 *   FRONTEND_URL=http://127.0.0.1:8080 TIER=1k BROWSER_VUS=2 ITERATIONS=4 \
 *     THINK_SCALE=0.1 LOAD_TEST_PASSWORD=... npm --prefix e2e run load:browser
 */

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import {
  browserVusForTier,
  deterministicVisitPlan,
  evaluateThresholds,
  formatMarkdownSummary,
  resolveTier,
  summarizeMetric,
} from "./lib/metrics.mjs";

const requireFromE2E = createRequire(new URL("../../e2e/package.json", import.meta.url));
const { chromium } = requireFromE2E("@playwright/test");

const FRONTEND_URL = (process.env.FRONTEND_URL || "http://127.0.0.1:8080").replace(/\/+$/, "");
const { tierName, users } = resolveTier(process.env.TIER || "1k");
const BROWSER_VUS = browserVusForTier(users, process.env.BROWSER_VUS);
const DURATION_SECONDS = process.env.DURATION_SECONDS ? Number(process.env.DURATION_SECONDS) : 0;
const ITERATIONS = process.env.ITERATIONS ? Number(process.env.ITERATIONS) : (DURATION_SECONDS > 0 ? 0 : BROWSER_VUS * 2);
const THINK_SCALE = process.env.THINK_SCALE === undefined || process.env.THINK_SCALE === ""
  ? 1
  : Number(process.env.THINK_SCALE);
const SEED_CANDIDATES = Number(process.env.SEED_CANDIDATES || 2000);
const LOAD_TEST_PASSWORD = process.env.LOAD_TEST_PASSWORD || "";
const BROWSER_AUTH = process.env.BROWSER_AUTH !== "0" && Boolean(LOAD_TEST_PASSWORD);
const SUBMIT_APPLICATION = process.env.SUBMIT_APPLICATION === "1";
const MOCK_EXTERNAL_APIS = process.env.MOCK_EXTERNAL_APIS !== "0";
const HEADLESS = process.env.HEADLESS !== "0";
const OUT_FILE = process.env.OUT_FILE || "";
const ALLOW_THRESHOLD_FAIL = process.env.ALLOW_THRESHOLD_FAIL === "1";

const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function pause(minSeconds, maxSeconds) {
  const seconds = (minSeconds + Math.random() * (maxSeconds - minSeconds)) * THINK_SCALE;
  if (seconds > 0) await sleepMs(Math.round(seconds * 1000));
}

function webVitalsInitScript() {
  const state = {
    fcpMs: null,
    lcpMs: null,
    cls: 0,
    clsWindowValue: 0,
    clsWindowStart: 0,
    clsWindowLast: 0,
    inpSupported: false,
    interactions: {},
  };
  window.__irVitals = state;

  const supported = typeof PerformanceObserver === "function" && Array.isArray(PerformanceObserver.supportedEntryTypes)
    ? PerformanceObserver.supportedEntryTypes
    : [];

  try {
    if (supported.includes("paint")) {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.name === "first-contentful-paint" && state.fcpMs === null) {
            state.fcpMs = entry.startTime;
          }
        }
      }).observe({ type: "paint", buffered: true });
    }
  } catch { /* ignore unsupported observer */ }

  try {
    if (supported.includes("largest-contentful-paint")) {
      new PerformanceObserver((list) => {
        const entries = list.getEntries();
        if (entries.length > 0) {
          state.lcpMs = entries[entries.length - 1].startTime;
        }
      }).observe({ type: "largest-contentful-paint", buffered: true });
    }
  } catch { /* ignore unsupported observer */ }

  try {
    if (supported.includes("layout-shift")) {
      // Official Web Vitals CLS max session window (<= 1s gap, <= 5s max window).
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.hadRecentInput) continue;
          const withinGap = state.clsWindowValue > 0 && entry.startTime - state.clsWindowLast <= 1000;
          const withinMax = state.clsWindowValue > 0 && entry.startTime - state.clsWindowStart <= 5000;
          if (withinGap && withinMax) {
            state.clsWindowValue += entry.value;
            state.clsWindowLast = entry.startTime;
          } else {
            state.clsWindowValue = entry.value;
            state.clsWindowStart = entry.startTime;
            state.clsWindowLast = entry.startTime;
          }
          if (state.clsWindowValue > state.cls) {
            state.cls = state.clsWindowValue;
          }
        }
      }).observe({ type: "layout-shift", buffered: true });
    }
  } catch { /* ignore unsupported observer */ }

  try {
    if (supported.includes("event")) {
      state.inpSupported = true;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const id = entry.interactionId;
          if (id && id > 0) {
            const prev = state.interactions[id] || 0;
            if (entry.duration > prev) {
              state.interactions[id] = entry.duration;
            }
          }
        }
      }).observe({ type: "event", buffered: true, durationThreshold: 16 });
    }
  } catch {
    state.inpSupported = false;
  }
}

async function readPageVitals(page) {
  return page.evaluate(() => {
    const v = window.__irVitals;
    if (!v) return { fcpMs: null, lcpMs: null, cls: null, inpMs: null, inpSupported: false };
    const durations = Object.values(v.interactions || {}).sort((a, b) => a - b);
    let inpMs = null;
    if (durations.length > 0) {
      const idx = Math.min(
        durations.length - 1,
        Math.max(0, durations.length - 1 - Math.floor(durations.length / 50)),
      );
      inpMs = durations[idx];
    }
    return {
      fcpMs: v.fcpMs,
      lcpMs: v.lcpMs,
      cls: v.cls,
      inpMs,
      inpSupported: Boolean(v.inpSupported),
    };
  });
}

async function runVisit(browser, vuIndex, iterationIndex, collector) {
  const startedAt = Date.now();
  const { fixture, candidateEmail } = deterministicVisitPlan(vuIndex, iterationIndex, SEED_CANDIDATES);
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(webVitalsInitScript);

  if (MOCK_EXTERNAL_APIS) {
    await context.route(/\/api\/vacancies\/jooble\/(\?.*)?$/, async (route) => {
      collector.mocked.jooble += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "Cache-Control": "no-store" },
        body: JSON.stringify({
          results: [
            {
              id: "load-mock-1",
              title: "Mocked Junior Python Developer",
              company: "Load Test External Co",
              location: "Almaty",
              opportunity_type: "junior",
              source: "Jooble",
              source_url: "https://kz.jooble.org/jdp/1",
            },
          ],
        }),
      });
    });

    await context.route(/\/api\/candidate\/vacancies\/\d+\/match\/$/, async (route) => {
      collector.mocked.openaiMatch += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          match_level: "moderate",
          matched_skills: ["Python"],
          skill_gaps: ["Django"],
          explanation: "Mocked deterministic fit summary for browser load testing.",
          source: "rule_based",
          notice: "Mocked load-test response; OpenAI was not called.",
          assessment_mode: "profile_skills",
        }),
      });
    });
  }

  const page = await context.newPage();
  page.on("pageerror", (err) => {
    collector.errors.pageErrors += 1;
    collector.errorSamples.push(`pageerror: ${String(err.message || err).slice(0, 160)}`);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      collector.errors.consoleErrors += 1;
      collector.errorSamples.push(`console.error: ${msg.text().slice(0, 160)}`);
    }
  });
  page.on("response", (res) => {
    if (res.status() >= 500) {
      collector.errors.http5xx += 1;
      collector.errorSamples.push(`HTTP ${res.status()} ${res.url().slice(0, 140)}`);
    }
  });
  page.on("requestfailed", (req) => {
    const errText = req.failure()?.errorText || "";
    if (errText.includes("ERR_ABORTED")) return;
    collector.errors.requestFailed += 1;
    collector.errorSamples.push(`requestfailed (${errText}): ${req.url().slice(0, 140)}`);
  });

  try {
    if (BROWSER_AUTH) {
      await page.goto(`${FRONTEND_URL}/auth/sign-in`, { waitUntil: "networkidle" });
      await page.locator("#signin-email").fill(candidateEmail);
      await page.locator("#signin-password").fill(LOAD_TEST_PASSWORD);
      await Promise.all([
        page.waitForURL((url) => !url.pathname.startsWith("/auth/sign-in"), {
          waitUntil: "commit",
          timeout: 15_000,
        }),
        page.locator('button[type="submit"]').click(),
      ]);
      await page.waitForLoadState("networkidle");
      await pause(1, 2);
    }

    // 1. Landing page (fresh document navigation -> captures initial LCP, FCP, CLS)
    const tLanding = Date.now();
    await page.goto(`${FRONTEND_URL}/`, { waitUntil: "networkidle" });
    await page.locator("#hero-q").waitFor({ state: "visible", timeout: 15_000 });
    await sleepMs(100);
    const landingVitals = await readPageVitals(page);
    collector.steps.landingMs.push(Date.now() - tLanding);
    await pause(1.5, 3);

    // 2. Vacancy search and filtering (React Router client-side navigation)
    const tSearch = Date.now();
    await page.locator("#hero-q").fill(fixture.keyword);
    const initialSearchResp = page.waitForResponse(
      (res) => res.url().includes("/api/vacancies/") && res.request().method() === "GET",
      { timeout: 15_000 },
    );
    await Promise.all([
      page.waitForURL(/\/vacancies/, { waitUntil: "commit", timeout: 15_000 }),
      page.locator("button.search-dock-submit").click(),
    ]);
    await initialSearchResp;
    await page.locator("#filter-city").waitFor({ state: "visible", timeout: 15_000 });
    await pause(1, 2);

    if (fixture.city) {
      await page.locator("#filter-city").fill(fixture.city);
    }
    if (fixture.workFormat) {
      await page.locator("#filter-work-format").selectOption(fixture.workFormat);
    }
    if (fixture.opportunityType) {
      await page.locator("#filter-opportunity-type").selectOption(fixture.opportunityType);
    }
    const filteredResp = page.waitForResponse(
      (res) => res.url().includes("/api/vacancies/") && res.request().method() === "GET",
      { timeout: 15_000 },
    );
    await page.getByRole("button", { name: "Apply filters" }).click();
    await filteredResp;

    const firstCardOrEmpty = page
      .locator("a.vacancy-title-link")
      .first()
      .or(page.getByText(/no matching vacancies/i));
    await firstCardOrEmpty.waitFor({ state: "visible", timeout: 15_000 });

    let firstCard = page.locator("a.vacancy-title-link").first();
    if ((await firstCard.count()) === 0) {
      const clearResp = page.waitForResponse(
        (res) => res.url().includes("/api/vacancies/") && res.request().method() === "GET",
        { timeout: 15_000 },
      );
      await page.getByRole("button", { name: "Clear filters" }).first().click();
      await clearResp;
      firstCard = page.locator("a.vacancy-title-link").first();
    }
    await firstCard.waitFor({ state: "visible", timeout: 15_000 });
    collector.steps.searchFilterMs.push(Date.now() - tSearch);
    await pause(1.5, 3);

    // 3. Open vacancy details
    const tDetail = Date.now();
    await Promise.all([
      page.waitForURL(/\/vacancies\/\d+/, { waitUntil: "commit", timeout: 15_000 }),
      firstCard.click(),
    ]);
    await page.locator("#fit-assessment-heading").waitFor({ state: "visible", timeout: 15_000 });
    await page.waitForLoadState("networkidle");
    collector.steps.vacancyDetailMs.push(Date.now() - tDetail);
    await pause(2, 4);

    // 4. Application initiation
    const tApply = Date.now();
    if (BROWSER_AUTH) {
      const applyLink = page.getByRole("link", { name: /apply with cv/i }).first();
      await Promise.all([
        page.waitForURL(/\/candidate\/applications\?apply=\d+/, {
          waitUntil: "commit",
          timeout: 15_000,
        }),
        applyLink.click(),
      ]);
      await page.locator("#apply-heading").waitFor({ state: "visible", timeout: 15_000 });
      await page.locator("#apply-cv-select").waitFor({ state: "visible", timeout: 15_000 });
      if (SUBMIT_APPLICATION) {
        const submitBtn = page.getByRole("button", { name: /submit application/i });
        if (await submitBtn.isEnabled()) {
          await submitBtn.click();
          await page.waitForLoadState("networkidle");
        }
      }
      await pause(1, 2);
    } else {
      const signInToApply = page.getByRole("link", { name: /sign in to apply/i }).first();
      await Promise.all([
        page.waitForURL(/\/auth\/sign-in/, { waitUntil: "commit", timeout: 15_000 }),
        signInToApply.click(),
      ]);
      await page.locator("#signin-email").waitFor({ state: "visible", timeout: 15_000 });
    }
    collector.steps.applyInitMs.push(Date.now() - tApply);

    // Allow final buffered PerformanceObserver entries (e.g. INP) to flush before reading.
    await sleepMs(150);
    const vitals = await readPageVitals(page);
    if (vitals.inpSupported || landingVitals.inpSupported) collector.inpSupported = true;
    const lcp = typeof landingVitals.lcpMs === "number" ? landingVitals.lcpMs : vitals.lcpMs;
    const fcp = typeof landingVitals.fcpMs === "number" ? landingVitals.fcpMs : vitals.fcpMs;
    const initialCls = typeof landingVitals.cls === "number" ? landingVitals.cls : vitals.cls;
    if (typeof lcp === "number") collector.vitals.lcpMs.push(lcp);
    if (typeof fcp === "number") collector.vitals.fcpMs.push(fcp);
    if (typeof initialCls === "number") collector.vitals.cls.push(initialCls);
    if (typeof vitals.cls === "number") collector.vitals.sessionCls.push(vitals.cls);
    if (typeof vitals.inpMs === "number") collector.vitals.inpMs.push(vitals.inpMs);

    collector.steps.totalMs.push(Date.now() - startedAt);
    collector.visits.completed += 1;
  } catch (err) {
    collector.visits.failed += 1;
    collector.errorSamples.push(`visit_error: ${String(err?.message || err).slice(0, 180)}`);
  } finally {
    await page.close();
    await context.close();
  }
}

async function main() {
  const runStartedAt = new Date().toISOString();
  const collector = {
    inpSupported: false,
    visits: { completed: 0, failed: 0 },
    vitals: { lcpMs: [], fcpMs: [], cls: [], sessionCls: [], inpMs: [] },
    steps: { landingMs: [], searchFilterMs: [], vacancyDetailMs: [], applyInitMs: [], totalMs: [] },
    errors: { pageErrors: 0, consoleErrors: 0, http5xx: 0, requestFailed: 0 },
    mocked: { jooble: 0, openaiMatch: 0 },
    errorSamples: [],
  };

  const browser = await chromium.launch({ headless: HEADLESS });
  const deadline = DURATION_SECONDS > 0 ? Date.now() + DURATION_SECONDS * 1000 : 0;
  let sharedIteration = 0;

  try {
    const workers = Array.from({ length: BROWSER_VUS }, (_, vuIndex) =>
      (async () => {
        while (true) {
          if (DURATION_SECONDS > 0) {
            if (Date.now() >= deadline) break;
          } else if (sharedIteration >= ITERATIONS) {
            break;
          }
          const iter = sharedIteration++;
          await runVisit(browser, vuIndex, iter, collector);
        }
      })(),
    );
    await Promise.all(workers);
  } finally {
    await browser.close();
  }

  const summary = {
    runner: "playwright-chromium",
    startedAt: runStartedAt,
    finishedAt: new Date().toISOString(),
    config: {
      tier: tierName,
      tierUsers: users,
      browserVus: BROWSER_VUS,
      frontendUrl: FRONTEND_URL,
      authenticated: BROWSER_AUTH,
      submitApplication: SUBMIT_APPLICATION,
      mockExternalApis: MOCK_EXTERNAL_APIS,
      thinkScale: THINK_SCALE,
      durationSeconds: DURATION_SECONDS,
      targetIterations: ITERATIONS,
    },
    visits: collector.visits,
    vitals: {
      lcpMs: summarizeMetric(collector.vitals.lcpMs, 1),
      fcpMs: summarizeMetric(collector.vitals.fcpMs, 1),
      inpMs: summarizeMetric(collector.vitals.inpMs, 1),
      inpSupported: collector.inpSupported,
      cls: summarizeMetric(collector.vitals.cls, 4),
      sessionCls: summarizeMetric(collector.vitals.sessionCls, 4),
    },
    steps: {
      landingMs: summarizeMetric(collector.steps.landingMs, 1),
      searchFilterMs: summarizeMetric(collector.steps.searchFilterMs, 1),
      vacancyDetailMs: summarizeMetric(collector.steps.vacancyDetailMs, 1),
      applyInitMs: summarizeMetric(collector.steps.applyInitMs, 1),
      totalMs: summarizeMetric(collector.steps.totalMs, 1),
    },
    errors: collector.errors,
    mockedExternalCalls: collector.mocked,
    errorSamples: collector.errorSamples.slice(0, 10),
  };

  const evaluation = evaluateThresholds(summary);
  summary.thresholds = evaluation;

  if (OUT_FILE) {
    fs.mkdirSync(path.dirname(path.resolve(OUT_FILE)), { recursive: true });
    fs.writeFileSync(OUT_FILE, JSON.stringify(summary, null, 2) + "\n", "utf-8");
  }

  console.log(JSON.stringify(summary, null, 2));
  console.log("\n" + formatMarkdownSummary(summary) + "\n");

  if (!evaluation.passed && !ALLOW_THRESHOLD_FAIL) {
    console.error("Threshold check failed:\n- " + evaluation.failures.join("\n- "));
    process.exit(1);
  }
}

await main();
