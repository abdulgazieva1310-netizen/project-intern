import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cancelInterview,
  formatInterviewError,
  loadInterviews,
  proposeInterview,
  respondToInterview,
  updateInterview,
} from "./src/interviewApi.js";

test("interview API scopes reads by application and sends CSRF protected proposal, update, response, and cancel requests", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    const body = url === "/api/auth/csrf/"
      ? { csrfToken: "interview-csrf" }
      : url.startsWith("/api/interviews/?")
        ? { count: 0, page: 1, page_size: 20, next: null, previous: null, results: [] }
        : { id: 9, response_status: "accepted" };
    return new Response(JSON.stringify(body));
  };
  const page = await loadInterviews({
    applicationId: 17,
    startAfter: "2030-01-01T00:00:00.000Z",
    startBefore: "2030-02-01T00:00:00.000Z",
    pageSize: 100,
  });
  const proposal = { start_at: "2030-01-01T10:00:00Z", end_at: "2030-01-01T11:00:00Z" };
  await proposeInterview(5, 17, proposal);
  await updateInterview(5, 9, { notes: "Updated" });
  await respondToInterview(9, "accepted");
  await cancelInterview(5, 9);
  assert.equal(page.count, 0);
  assert.match(calls[0].url, /application_id=17/);
  assert.match(calls[0].url, /start_after=/);
  assert.match(calls[0].url, /start_before=/);
  assert.match(calls[0].url, /page_size=100/);
  const mutations = calls.filter(({ options }) => options.method === "POST" || options.method === "PATCH");
  assert.equal(mutations.length, 4);
  assert.deepEqual(mutations.map(({ url }) => url), [
    "/api/employer/companies/5/applications/17/interviews/",
    "/api/employer/companies/5/interviews/9/",
    "/api/interviews/9/respond/",
    "/api/employer/companies/5/interviews/9/cancel/",
  ]);
  assert.ok(mutations.every(({ options }) => options.headers["X-CSRFToken"] === "interview-csrf"));
  assert.deepEqual(JSON.parse(mutations[2].options.body), { response_status: "accepted" });
});

test("interview API formats authorization errors", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => new Response(JSON.stringify({ detail: "Not found." }), { status: 404 });
  await assert.rejects(loadInterviews(), (error) => {
    assert.equal(formatInterviewError(error), "Not found.");
    return true;
  });
});
