async function readResponse(response) {
  const body = response.status === 204 ? null : await response.json();
  if (!response.ok) throw body;
  return body;
}

async function post(path, payload = {}) {
  const csrf = await readResponse(await fetch("/api/auth/csrf/", { credentials: "same-origin" }));
  return readResponse(await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-CSRFToken": csrf.csrfToken },
    body: JSON.stringify(payload),
  }));
}

export function loadPendingVacancies() {
  return fetch("/api/admin/vacancies/pending/", { credentials: "same-origin" }).then(readResponse);
}

export function loadAdminVacancyDetail(vacancyId) {
  return fetch(`/api/admin/vacancies/${vacancyId}/`, { credentials: "same-origin" }).then(readResponse);
}

export function approveVacancy(vacancyId) {
  return post(`/api/admin/vacancies/${vacancyId}/approve/`);
}

export function rejectVacancy(vacancyId, reason = "") {
  return post(`/api/admin/vacancies/${vacancyId}/reject/`, { reason });
}

export function formatModerationError(error) {
  if (!error || typeof error !== "object") return "Something went wrong. Please try again.";
  return Object.entries(error).flatMap(([field, value]) =>
    (Array.isArray(value) ? value : [value]).map((message) => field === "detail" ? message : `${field}: ${message}`),
  ).join(" ");
}
