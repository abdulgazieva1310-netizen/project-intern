import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { editProfileField, editVisibleSection, profileJsonText, submitProfileForm } from "./src/profileFormState.js";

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

test("CandidateProfileForm renders profile editors, visibility controls, and save feedback regions", async () => {
  const { createServer } = await import("vite");
  const vite = await createServer({
    configFile: "vite.config.ts",
    server: { middlewareMode: true, ws: false },
    appType: "custom",
  });
  try {
    const { default: CandidateProfileForm, CandidateProfileFormView, ProfileFeedback } = await vite.ssrLoadModule("/src/CandidateProfileForm.tsx");
    const markup = renderToStaticMarkup(createElement(CandidateProfileForm, { onSignOut() {}, busy: false }));
    for (const label of ["First name", "Headline", "Skills (JSON list)", "Education (JSON list)", "Experience (JSON list)", "Links (JSON list)", "Make my profile visible to active employers", "Sections employers may see", "Save profile"]) {
      assert.ok(markup.includes(label), `expected rendered form to include ${label}`);
    }
    const failure = renderToStaticMarkup(createElement(ProfileFeedback, { error: "skills: invalid", message: "" }));
    const success = renderToStaticMarkup(createElement(ProfileFeedback, { error: "", message: "Profile saved." }));
    assert.match(failure, /role="alert"/);
    assert.match(failure, /skills: invalid/);
    assert.match(success, /role="status"/);
    assert.match(success, /Profile saved\./);

    const profile = { headline: "", visible_to_employers: false, employer_visible_sections: [] };
    const edits = [];
    let submitted = false;
    const view = CandidateProfileFormView({
      profile, jsonText: { skills: "[]", education: "[]", experience: "[]", links: "[]" },
      error: "", message: "", saving: false, busy: false, onSignOut() {},
      onFieldChange: (...args) => edits.push(args), onJsonChange: (...args) => edits.push(args),
      onSectionChange: (...args) => edits.push(args), onSubmit(event) { event.preventDefault(); submitted = true; },
    });
    function findElement(node, predicate) {
      if (Array.isArray(node)) return node.map((child) => findElement(child, predicate)).find(Boolean);
      if (!node || typeof node !== "object") return undefined;
      if (node.type && predicate(node)) return node;
      const children = node.props?.children;
      return Array.isArray(children) ? children.map((child) => findElement(child, predicate)).find(Boolean) : findElement(children, predicate);
    }
    findElement(view, (node) => node.props.id === "headline").props.onChange({ target: { value: "Edited headline" } });
    findElement(view, (node) => node.props.id === "skills").props.onChange({ target: { value: '["React"]' } });
    findElement(view, (node) => node.props.id === "section-headline").props.onChange({ target: { checked: true } });
    findElement(view, (node) => node.type === "form").props.onSubmit({ preventDefault() { submitted = true; } });
    assert.deepEqual(edits, [["headline", "Edited headline"], ["skills", '["React"]'], ["headline", true]]);
    assert.equal(submitted, true);
  } finally {
    await vite.close();
  }
});

test("profile form editing and successful save return updated values and success status", async () => {
  const original = { headline: "", employer_visible_sections: [], skills: [], education: [], experience: [], links: [] };
  const edited = editVisibleSection(editProfileField(original, "headline", "Frontend developer"), "headline", true);
  assert.equal(edited.headline, "Frontend developer");
  assert.deepEqual(edited.employer_visible_sections, ["headline"]);
  const jsonText = profileJsonText(edited);
  jsonText.skills = '["TypeScript"]';
  let submitted;
  const result = await submitProfileForm(edited, jsonText, async (payload) => {
    submitted = payload;
    return payload;
  });
  assert.equal(submitted.headline, "Frontend developer");
  assert.deepEqual(submitted.skills, ["TypeScript"]);
  assert.equal(result.profile.headline, "Frontend developer");
  assert.equal(result.message, "Profile saved.");
  assert.equal(result.error, "");
});

test("profile form validation failure shows field error and retains edited values", async () => {
  const edited = editProfileField({ headline: "Keep my edits", skills: [], education: [], experience: [], links: [] }, "city", "Astana");
  const jsonText = profileJsonText(edited);
  jsonText.skills = '[""]';
  const result = await submitProfileForm(edited, jsonText, async () => {
    throw { skills: ["Provide a list of non-empty strings."] };
  });
  assert.equal(result.profile.headline, "Keep my edits");
  assert.equal(result.profile.city, "Astana");
  assert.equal(result.jsonText.skills, '[""]');
  assert.match(result.error, /skills: Provide a list/);
  assert.equal(result.message, "");
});
