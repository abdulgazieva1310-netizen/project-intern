import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatApplicationError,
  loadCandidateApplications,
  loadCandidateDocuments,
  submitCandidateApplication,
  uploadCandidateDocument,
} from "./src/applicationApi.js";

test("application API loads documents/applications and sends CSRF-protected submissions/uploads", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const calls = [];
  const document = { id: 9, filename: "resume.pdf", content_type: "application/pdf", size: 64 };
  const application = { id: 2, status: "applied", cv_document: document };
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    if (url === "/api/auth/csrf/") return new Response(JSON.stringify({ csrfToken: "csrf" }));
    if (url === "/api/candidate/documents/" && options.method === "POST") return new Response(JSON.stringify(document));
    if (url === "/api/candidate/documents/") return new Response(JSON.stringify([document]));
    if (url === "/api/candidate/applications/" && options.method === "POST") return new Response(JSON.stringify(application), { status: 201 });
    return new Response(JSON.stringify({ count: 1, results: [application] }));
  };

  assert.deepEqual(await loadCandidateDocuments(), [document]);
  const file = new File(["pdf bytes"], "resume.pdf", { type: "application/pdf" });
  await uploadCandidateDocument(file);
  const payload = { vacancy_id: 4, cv_document_id: 9, portfolio_links: ["https://portfolio.example"], supporting_document_ids: [] };
  assert.deepEqual(await submitCandidateApplication(payload), application);
  assert.deepEqual((await loadCandidateApplications()).results, [application]);
  assert.equal(calls[2].options.headers["X-CSRFToken"], "csrf");
  assert.ok(calls[2].options.body instanceof FormData);
  assert.equal(calls[4].options.headers["X-CSRFToken"], "csrf");
  assert.equal(calls[4].options.body, JSON.stringify(payload));
  assert.ok(calls.every(({ options }) => options.credentials === "same-origin"));
});

test("application API error messages expose duplicate and field validation details", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => new Response(JSON.stringify({ detail: "You have already applied to this vacancy." }), { status: 409 });
  await assert.rejects(submitCandidateApplication({}), (error) => {
    assert.equal(error.status, 409);
    assert.match(formatApplicationError(error), /already applied/);
    return true;
  });
});
