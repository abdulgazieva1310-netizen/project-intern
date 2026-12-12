async function readResponse(response) {
  const body = response.status === 204 ? null : await response.json();
  if (!response.ok) {
    const error = new Error("Favorite request failed.");
    error.status = response.status;
    error.body = body;
    throw error;
  }
  return body;
}

async function request(path, options = {}) {
  const method = options.method ?? "GET";
  const headers = { ...(options.headers ?? {}) };
  if (method !== "GET" && method !== "HEAD") {
    const csrf = await readResponse(await fetch("/api/auth/csrf/", { credentials: "same-origin" }));
    headers["X-CSRFToken"] = csrf.csrfToken;
  }
  return readResponse(await fetch(path, {
    credentials: "same-origin", ...options, headers,
  }));
}

export function loadCandidateFavorites() {
  return request("/api/candidate/favorites/");
}

export function addCandidateFavorite(vacancyId) {
  return request("/api/candidate/favorites/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ vacancy_id: vacancyId }),
  });
}

export function removeCandidateFavorite(vacancyId) {
  return request(`/api/candidate/favorites/${vacancyId}/`, { method: "DELETE" });
}

export function formatFavoriteError(error) {
  const body = error?.body;
  if (body && typeof body === "object") {
    const messages = Object.entries(body).flatMap(([field, value]) => {
      const items = Array.isArray(value) ? value : [value];
      return items.map((item) => field === "detail" ? String(item) : `${field}: ${String(item)}`);
    });
    if (messages.length) return messages.join(" ");
  }
  return "We could not update your favorites. Please try again.";
}
