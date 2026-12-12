async function readResponse(response) {
  const body = response.status === 204 ? null : await response.json();
  if (!response.ok) {
    const error = new Error("Notification request failed.");
    error.status = response.status;
    error.body = body;
    throw error;
  }
  return body;
}

export function loadNotifications({ unreadOnly = false, page = 1 } = {}) {
  const query = new URLSearchParams({ page: String(page), page_size: "20" });
  if (unreadOnly) query.set("unread_only", "true");
  return fetch(`/api/notifications/?${query}`, { credentials: "same-origin" }).then(readResponse);
}

export async function setNotificationReadState(notificationId, isRead) {
  const csrfResponse = await fetch("/api/auth/csrf/", { credentials: "same-origin" });
  const csrf = await readResponse(csrfResponse);
  return readResponse(await fetch(`/api/notifications/${notificationId}/`, {
    method: "PATCH",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-CSRFToken": csrf.csrfToken },
    body: JSON.stringify({ is_read: isRead }),
  }));
}

export function formatNotificationError(error) {
  const body = error?.body;
  if (body && typeof body === "object") {
    const messages = Object.entries(body).flatMap(([field, value]) => {
      const items = Array.isArray(value) ? value : [value];
      return items.map((item) => field === "detail" ? String(item) : `${field}: ${String(item)}`);
    });
    if (messages.length) return messages.join(" ");
  }
  return "We could not load your notifications. Please try again.";
}
