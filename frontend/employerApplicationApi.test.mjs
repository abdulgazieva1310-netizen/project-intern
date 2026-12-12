import assert from "node:assert/strict";
import { test } from "node:test";
import {
  downloadEmployerApplicationCv,
  formatEmployerApplicationError,
  loadEmployerApplications,
  updateEmployerApplicationStatus,
} from "./src/employerApplicationApi.js";

test("employer review API filters company applications and downloads through the application route", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    if (url.includes("/cv/")) return new Response("private CV", { headers: { "Content-Type": "application/pdf" } });
    return new Response(JSON.stringify({ count: 0, page: 2, page_size: 20, next: null, previous: 1, results: [] }));
  };
  const query = await loadEmployerApplications(5, { status: "applied", vacancyId: "12", page: 2 });
  const blob = await downloadEmployerApplicationCv(5, 88);
  assert.equal(query.page, 2);
  assert.equal(await blob.text(), "private CV");
  assert.equal(calls[0].url, "/api/employer/companies/5/applications/?page=2&page_size=20&status=applied&vacancy_id=12");
  assert.equal(calls[1].url, "/api/employer/companies/5/applications/88/cv/");
  assert.ok(calls.every(({ options }) => options.credentials === "same-origin"));
});

test("employer status update sends a CSRF protected company scoped transition", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    return new Response(JSON.stringify(url === "/api/auth/csrf/"
      ? { csrfToken: "csrf-token" }
      : { id: 88, status: "under_review" }));
  };
  const result = await updateEmployerApplicationStatus(5, 88, "under_review");
  assert.equal(result.status, "under_review");
  assert.equal(calls[1].url, "/api/employer/companies/5/applications/88/status/");
  assert.equal(calls[1].options.method, "POST");
  assert.equal(calls[1].options.headers["X-CSRFToken"], "csrf-token");
  assert.deepEqual(JSON.parse(calls[1].options.body), { status: "under_review" });
});

test("employer review API exposes backend authorization errors", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => new Response(JSON.stringify({ detail: "You do not have permission." }), { status: 403 });
  await assert.rejects(loadEmployerApplications(5), (error) => {
    assert.equal(error.status, 403);
    assert.equal(formatEmployerApplicationError(error), "You do not have permission.");
    return true;
  });
});
