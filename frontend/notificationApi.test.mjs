import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatNotificationError,
  loadNotifications,
  setNotificationReadState,
} from "./src/notificationApi.js";

test("notification API lists the signed-in recipient feed and changes read state with CSRF", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    const body = url === "/api/auth/csrf/"
      ? { csrfToken: "csrf-token" }
      : url.startsWith("/api/notifications/?")
        ? { count: 1, page: 1, page_size: 20, next: null, previous: null, results: [] }
        : { id: 7, is_read: true, read_at: "2026-12-13T00:00:00Z" };
    return new Response(JSON.stringify(body));
  };
  const page = await loadNotifications({ unreadOnly: true });
  const updated = await setNotificationReadState(7, true);
  assert.equal(page.count, 1);
  assert.equal(updated.is_read, true);
  assert.match(calls[0].url, /unread_only=true/);
  assert.equal(calls[1].url, "/api/auth/csrf/");
  assert.equal(calls[2].url, "/api/notifications/7/");
  assert.equal(calls[2].options.method, "PATCH");
  assert.equal(calls[2].options.headers["X-CSRFToken"], "csrf-token");
  assert.deepEqual(JSON.parse(calls[2].options.body), { is_read: true });
});

test("notification API formats recipient authorization errors", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => new Response(JSON.stringify({ detail: "Not found." }), { status: 404 });
  await assert.rejects(loadNotifications(), (error) => {
    assert.equal(formatNotificationError(error), "Not found.");
    return true;
  });
});
