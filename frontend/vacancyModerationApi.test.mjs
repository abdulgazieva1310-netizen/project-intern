import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  approveVacancy,
  formatModerationError,
  loadAdminVacancyDetail,
  loadPendingVacancies,
  rejectVacancy,
} from "./src/vacancyModerationApi.js";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

test("admin vacancy API loads pending details and posts approve/reject with optional reason and CSRF", async () => {
  const requests = [];
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, options });
    if (url === "/api/auth/csrf/") return jsonResponse({ csrfToken: "moderation-csrf" });
    if (url.endsWith("pending/")) return jsonResponse([{ id: 4, company_name: "Example Labs" }]);
    if (!options.method || options.method === "GET") return jsonResponse({ id: 4, title: "Junior developer" });
    return jsonResponse({ status: "approved" });
  };

  assert.deepEqual(await loadPendingVacancies(), [{ id: 4, company_name: "Example Labs" }]);
  assert.deepEqual(await loadAdminVacancyDetail(4), { id: 4, title: "Junior developer" });
  await approveVacancy(4);
  await rejectVacancy(5);
  await rejectVacancy(6, "  Incomplete description. ");

  const posts = requests.filter(({ options }) => options.method === "POST");
  assert.deepEqual(posts.map(({ url, options }) => [url, JSON.parse(options.body)]), [
    ["/api/admin/vacancies/4/approve/", {}],
    ["/api/admin/vacancies/5/reject/", { reason: "" }],
    ["/api/admin/vacancies/6/reject/", { reason: "  Incomplete description. " }],
  ]);
  assert.ok(posts.every(({ options }) => options.credentials === "same-origin"));
  assert.ok(posts.every(({ options }) => options.headers["X-CSRFToken"] === "moderation-csrf"));
});

test("vacancy moderation API formats field and transition errors", () => {
  assert.equal(formatModerationError({ reason: ["Too long."], detail: "Only pending vacancies can be moderated." }), "reason: Too long. Only pending vacancies can be moderated.");
});

test("admin vacancy review renders full detail, audit history, and optional reason controls", async () => {
  const { createServer } = await import("vite");
  const vite = await createServer({ configFile: "vite.config.ts", server: { middlewareMode: true, ws: false }, appType: "custom" });
  try {
    const { AdminVacancyModerationQueueView } = await vite.ssrLoadModule("/src/AdminVacancyModerationQueue.tsx");
    const markup = renderToStaticMarkup(createElement(AdminVacancyModerationQueueView, {
      vacancies: [{ id: 4, company_id: 7, company_name: "Example Labs", title: "Junior engineer", created_at: "2026-12-13T10:00:00Z", updated_at: "2026-12-13T10:00:00Z" }],
      selected: {
        id: 4, company_id: 7, company_name: "Example Labs", title: "Junior engineer", description: "Build services.",
        required_skills: ["Python"], opportunity_type: "junior", experience_required: false,
        salary_min: "1000.00", salary_max: "2000.00", salary_currency: "USD", city: "Almaty", country: "Kazakhstan",
        work_format: "hybrid", employment_type: "full_time", application_deadline: null,
        english_requirement: "intermediate", position_count: 2, status: "pending_review", moderation_reason: "",
        created_at: "2026-12-13T10:00:00Z", updated_at: "2026-12-13T10:00:00Z",
        moderation_history: [{ id: 2, action: "rejected", actor: "admin@example.com", decided_at: "2026-12-12T10:00:00Z", reason: "Add salary range." }],
      },
      reason: "", error: "", message: "", loading: false, busy: false,
      onSelect() {}, onReasonChange() {}, onApprove() {}, onReject() {},
    }));
    for (const text of ["Vacancy moderation", "Example Labs", "Build services.", "Required skills", "Approve vacancy", "Rejection reason (optional)", "Reject vacancy", "Add salary range."]) {
      assert.ok(markup.includes(text), `expected review screen to include ${text}`);
    }
  } finally {
    await vite.close();
  }
});
