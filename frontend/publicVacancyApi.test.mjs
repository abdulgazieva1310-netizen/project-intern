import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatPublicVacancyError,
  loadPublicCompany,
  loadPublicVacancies,
  loadPublicVacancy,
} from "./src/publicVacancyApi.js";

test("public vacancy API keeps list filters/pagination in the query and uses same-origin credentials", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response(JSON.stringify({ count: 0, page: 2, page_size: 20, next: null, previous: 1, results: [] }), {
      headers: { "Content-Type": "application/json" },
    });
  };
  const query = new URLSearchParams({ q: "platform role", page: "2", page_size: "20" });
  await loadPublicVacancies(query);
  assert.equal(calls[0].url, "/api/vacancies/?q=platform+role&page=2&page_size=20");
  assert.equal(calls[0].options.credentials, "same-origin");
});

test("public vacancy and company detail use their public endpoints", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response(JSON.stringify({ id: 4 }), { headers: { "Content-Type": "application/json" } });
  };
  await loadPublicVacancy(4);
  await loadPublicCompany(8);
  assert.deepEqual(calls.map(({ url }) => url), ["/api/vacancies/4/", "/api/companies/8/"]);
  assert.ok(calls.every(({ options }) => options.credentials === "same-origin"));
});

test("public API errors retain field and not-found responses for the UI", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => new Response(JSON.stringify({ q: ["Too long."] }), {
    status: 400, headers: { "Content-Type": "application/json" },
  });
  await assert.rejects(loadPublicVacancies({ q: "x" }), (error) => {
    assert.equal(error.status, 400);
    assert.deepEqual(error.body, { q: ["Too long."] });
    assert.equal(formatPublicVacancyError(error), "q: Too long.");
    return true;
  });
  globalThis.fetch = async () => new Response(JSON.stringify({ detail: "Not found." }), {
    status: 404, headers: { "Content-Type": "application/json" },
  });
  await assert.rejects(loadPublicVacancy(999), (error) => {
    assert.equal(error.status, 404);
    assert.equal(formatPublicVacancyError(error), "detail: Not found.");
    return true;
  });
});
