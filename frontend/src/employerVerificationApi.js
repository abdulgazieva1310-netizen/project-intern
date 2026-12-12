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

export function loadEmployerVerificationQueue() {
  return fetch("/api/admin/employer-verifications/", { credentials: "same-origin" }).then(readResponse);
}

export function submitCompanyVerification(companyId, evidence) {
  return post(`/api/employer/companies/${companyId}/verification/`, evidence);
}

export function approveEmployerVerification(companyId) {
  return post(`/api/admin/employer-verifications/${companyId}/approve/`);
}

export function rejectEmployerVerification(companyId, reason) {
  return post(`/api/admin/employer-verifications/${companyId}/reject/`, { reason });
}

export function formatVerificationError(error) {
  if (!error || typeof error !== "object") return "Something went wrong. Please try again.";
  return Object.entries(error).flatMap(([field, value]) =>
    (Array.isArray(value) ? value : [value]).map((message) => field === "detail" ? message : `${field}: ${message}`),
  ).join(" ");
}
