import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addCompanyMembership,
  createEmployerCompany,
  deactivateCompanyMembership,
  loadCompanyMemberships,
  loadEmployerCompanies,
  saveEmployerCompany,
} from "./src/companyApi.js";

test("company API reads company and membership records with same-origin credentials", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    return new Response(JSON.stringify(url.endsWith("memberships/") ? [] : []), {
      headers: { "Content-Type": "application/json" },
    });
  };
  await loadEmployerCompanies();
  await loadCompanyMemberships(12);
  assert.deepEqual(calls.map(({ url }) => url), ["/api/employer/companies/", "/api/employer/companies/12/memberships/"]);
  assert.ok(calls.every(({ options }) => options.credentials === "same-origin"));
});

test("company API mutations use JSON and fetch a CSRF token", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    if (url.endsWith("/44/") && options.method === "DELETE") return new Response(null, { status: 204 });
    const body = url === "/api/auth/csrf/" ? { csrfToken: "test-csrf" } : { id: 44, name: "Company" };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  await createEmployerCompany({ name: "Example" });
  await saveEmployerCompany(12, { name: "Updated" });
  await addCompanyMembership(12, "recruiter@example.com", "recruiter");
  await deactivateCompanyMembership(12, 44);
  const mutations = calls.filter(({ url }) => url !== "/api/auth/csrf/");
  assert.deepEqual(mutations.map(({ options }) => options.method), ["POST", "PATCH", "POST", "DELETE"]);
  assert.ok(mutations.every(({ options }) => options.headers["X-CSRFToken"] === "test-csrf"));
  assert.equal(JSON.parse(mutations[0].options.body).name, "Example");
  assert.deepEqual(JSON.parse(mutations[2].options.body), { email: "recruiter@example.com", role: "recruiter" });
});
