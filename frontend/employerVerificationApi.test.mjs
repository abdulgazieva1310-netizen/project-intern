import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  approveEmployerVerification,
  formatVerificationError,
  loadEmployerVerificationQueue,
  rejectEmployerVerification,
  submitCompanyVerification,
} from "./src/employerVerificationApi.js";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

test("verification API loads queue and sends evidence and decisions with CSRF", async () => {
  const requests = [];
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, options });
    if (url === "/api/auth/csrf/") return jsonResponse({ csrfToken: "review-csrf" });
    if (url === "/api/admin/employer-verifications/") return jsonResponse([]);
    return jsonResponse({ ok: true }, url.endsWith("reject/") ? 200 : 201);
  };

  assert.deepEqual(await loadEmployerVerificationQueue(), []);
  await submitCompanyVerification(7, { domain: "example.com" });
  await approveEmployerVerification(7);
  await rejectEmployerVerification(8, "Evidence did not match.");

  const posts = requests.filter(({ options }) => options.method === "POST");
  assert.equal(posts.length, 3);
  assert.equal(posts[0].url, "/api/employer/companies/7/verification/");
  assert.equal(posts[0].options.headers["X-CSRFToken"], "review-csrf");
  assert.deepEqual(JSON.parse(posts[0].options.body), { domain: "example.com" });
  assert.equal(posts[1].url, "/api/admin/employer-verifications/7/approve/");
  assert.deepEqual(JSON.parse(posts[1].options.body), {});
  assert.equal(posts[2].url, "/api/admin/employer-verifications/8/reject/");
  assert.deepEqual(JSON.parse(posts[2].options.body), { reason: "Evidence did not match." });
  assert.ok(posts.every(({ options }) => options.credentials === "same-origin"));
});

test("verification API formats field errors for the admin feedback region", () => {
  assert.equal(
    formatVerificationError({ reason: ["A rejection reason is required."], detail: "Invalid request." }),
    "reason: A rejection reason is required. Invalid request.",
  );
});

test("admin verification review renders evidence with approve and reasoned reject controls", async () => {
  const { createServer } = await import("vite");
  const vite = await createServer({ configFile: "vite.config.ts", server: { middlewareMode: true, ws: false }, appType: "custom" });
  try {
    const { AdminEmployerVerificationQueueView } = await vite.ssrLoadModule("/src/AdminEmployerVerificationQueue.tsx");
    const markup = renderToStaticMarkup(createElement(AdminEmployerVerificationQueueView, {
      submissions: [{ id: 3, company_id: 7, company_name: "Example Ltd", email: "", domain: "example.com", submitted_by: "owner@example.com", submitted_at: "2026-12-12T12:00:00Z" }],
      reasons: {}, error: "", message: "", loading: false, busyId: null, busy: false,
      onReasonChange() {}, onApprove() {}, onReject() {}, onSignOut() {},
    }));
    for (const text of ["Employer verification", "Example Ltd", "example.com", "owner@example.com", "Approve company", "Rejection reason", "Reject company"]) {
      assert.ok(markup.includes(text), `expected review screen to include ${text}`);
    }
  } finally {
    await vite.close();
  }
});
