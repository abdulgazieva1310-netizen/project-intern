import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addCandidateFavorite,
  formatFavoriteError,
  loadCandidateFavorites,
  removeCandidateFavorite,
} from "./src/favoriteApi.js";

test("favorite API uses same-origin credentials and obtains CSRF for mutations", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    if (url === "/api/auth/csrf/") return new Response(JSON.stringify({ csrfToken: "csrf" }));
    if (options.method === "DELETE") return new Response(null, { status: 204 });
    return new Response(JSON.stringify({ count: 0, results: [] }));
  };

  await loadCandidateFavorites();
  await addCandidateFavorite(17);
  await removeCandidateFavorite(17);
  assert.deepEqual(calls.map(({ url }) => url), [
    "/api/candidate/favorites/",
    "/api/auth/csrf/",
    "/api/candidate/favorites/",
    "/api/auth/csrf/",
    "/api/candidate/favorites/17/",
  ]);
  assert.ok(calls.every(({ options }) => options.credentials === "same-origin"));
  assert.equal(calls[2].options.headers["X-CSRFToken"], "csrf");
  assert.equal(calls[4].options.headers["X-CSRFToken"], "csrf");
  assert.equal(calls[2].options.body, JSON.stringify({ vacancy_id: 17 }));
});

test("favorite API preserves field errors for display", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => new Response(JSON.stringify({ detail: "Not found." }), { status: 404 });
  await assert.rejects(addCandidateFavorite(999), (error) => {
    assert.equal(error.status, 404);
    assert.equal(formatFavoriteError(error), "Not found.");
    return true;
  });
});
