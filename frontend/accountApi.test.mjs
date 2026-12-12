import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { formatApiError, registerAccount } from "./src/accountApi.js";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

test("registration client flow posts with CSRF and loads the signed-in session", async () => {
  const requests = [];
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, options });
    if (url === "/api/auth/csrf/") return jsonResponse({ csrfToken: "csrf-test-token" });
    if (url === "/api/auth/register/") {
      return jsonResponse({ user: { email: "candidate@example.com", role: "candidate" } }, 201);
    }
    if (url === "/api/auth/me/") {
      return jsonResponse({
        authenticated: true,
        user: { id: 1, email: "candidate@example.com", role: "candidate" },
      });
    }
    throw new Error(`Unexpected request: ${url}`);
  };

  const session = await registerAccount({
    email: "candidate@example.com",
    password: "A-unique-password-947!",
    role: "candidate",
  });

  assert.deepEqual(session, {
    authenticated: true,
    user: { id: 1, email: "candidate@example.com", role: "candidate" },
  });
  assert.equal(requests.length, 3);
  assert.equal(requests[1].options.headers["X-CSRFToken"], "csrf-test-token");
  assert.equal(requests[1].options.credentials, "same-origin");
  assert.deepEqual(JSON.parse(requests[1].options.body), {
    email: "candidate@example.com",
    password: "A-unique-password-947!",
    role: "candidate",
  });
});

test("registration client flow returns readable field validation errors", async () => {
  globalThis.fetch = async (url) => {
    if (url === "/api/auth/csrf/") return jsonResponse({ csrfToken: "csrf-test-token" });
    if (url === "/api/auth/register/") {
      return jsonResponse({ email: ["Enter a valid email address."] }, 400);
    }
    throw new Error(`Unexpected request after failed registration: ${url}`);
  };

  await assert.rejects(
    registerAccount({ email: "bad", password: "pass", role: "candidate" }),
    (error) => formatApiError(error) === "email: Enter a valid email address.",
  );
  assert.equal(
    formatApiError({ detail: "Invalid email or password." }),
    "Invalid email or password.",
  );
});
