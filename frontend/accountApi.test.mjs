import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { formatApiError, loadCandidateProfile, registerAccount, saveCandidateProfile } from "./src/accountApi.js";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

test("registration client flow posts with CSRF and does not start a session", async () => {
  const requests = [];
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, options });
    if (url === "/api/auth/csrf/") return jsonResponse({ csrfToken: "csrf-test-token" });
    if (url === "/api/auth/register/") {
      return jsonResponse({ user: { email: "candidate@example.com", role: "candidate" } }, 201);
    }
    throw new Error(`Unexpected request: ${url}`);
  };

  const session = await registerAccount({
    email: "candidate@example.com",
    password: "A-unique-password-947!",
    role: "candidate",
  });

  assert.deepEqual(session, {
    authenticated: false,
    user: null,
  });
  assert.equal(requests.length, 2);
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

test("candidate profile loads and saves partial updates with CSRF", async () => {
  const requests = [];
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, options });
    if (url === "/api/auth/csrf/") return jsonResponse({ csrfToken: "profile-csrf" });
    if (options.method === "PATCH") return jsonResponse({ headline: "Developer", city: "Astana" });
    return jsonResponse({ headline: "", city: "", skills: [], visible_to_employers: false });
  };
  assert.deepEqual((await loadCandidateProfile()).skills, []);
  const saved = await saveCandidateProfile({ city: "Astana" });
  assert.equal(saved.city, "Astana");
  assert.equal(requests[0].options.credentials, "same-origin");
  assert.equal(requests.at(-1).options.method, "PATCH");
  assert.equal(requests.at(-1).options.headers["X-CSRFToken"], "profile-csrf");
  assert.deepEqual(JSON.parse(requests.at(-1).options.body), { city: "Astana" });
});

test("candidate profile save exposes server validation errors", async () => {
  globalThis.fetch = async (url) => url === "/api/auth/csrf/"
    ? jsonResponse({ csrfToken: "profile-csrf" })
    : jsonResponse({ skills: ["Provide a list of non-empty strings."] }, 400);
  await assert.rejects(saveCandidateProfile({ skills: [""] }), (error) => {
    assert.equal(formatApiError(error), "skills: Provide a list of non-empty strings.");
    return true;
  });
});
