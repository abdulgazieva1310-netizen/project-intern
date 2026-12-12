import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createEmployerVacancy,
  loadEmployerVacancies,
  saveEmployerVacancy,
  submitEmployerVacancy,
} from "./src/vacancyApi.js";

test("vacancy API scopes reads and draft writes to the selected company", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    if (url === "/api/auth/csrf/") {
      return new Response(JSON.stringify({ csrfToken: "vacancy-test-csrf" }), { headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify(url.endsWith("submit/")
      ? { id: 7, status: "pending_review" }
      : { id: 7, title: "Junior developer", status: "draft" }), { headers: { "Content-Type": "application/json" } });
  };

  await loadEmployerVacancies(12);
  await createEmployerVacancy(12, { title: "Junior developer" });
  await saveEmployerVacancy(12, 7, { description: "Team description" });
  await submitEmployerVacancy(12, 7);

  const mutations = calls.filter(({ url }) => url !== "/api/auth/csrf/");
  assert.deepEqual(mutations.map(({ url, options }) => [url, options.method ?? "GET"]), [
    ["/api/employer/companies/12/vacancies/", "GET"],
    ["/api/employer/companies/12/vacancies/", "POST"],
    ["/api/employer/companies/12/vacancies/7/", "PATCH"],
    ["/api/employer/companies/12/vacancies/7/submit/", "POST"],
  ]);
  assert.ok(mutations.every(({ options }) => options.credentials === "same-origin"));
  assert.ok(mutations.slice(1).every(({ options }) => options.headers["X-CSRFToken"] === "vacancy-test-csrf"));
  assert.deepEqual(JSON.parse(mutations[1].options.body), { title: "Junior developer" });
  assert.equal("status" in JSON.parse(mutations[1].options.body), false);
});
