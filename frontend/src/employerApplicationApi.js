async function readResponse(response) {
  const body = await response.json();
  if (!response.ok) {
    const error = new Error("Employer application request failed.");
    error.status = response.status;
    error.body = body;
    throw error;
  }
  return body;
}

export function loadEmployerApplications(companyId, { status = "", vacancyId = "", page = 1 } = {}) {
  const query = new URLSearchParams({ page: String(page), page_size: "20" });
  if (status) query.set("status", status);
  if (vacancyId) query.set("vacancy_id", vacancyId);
  return fetch(`/api/employer/companies/${companyId}/applications/?${query}`, {
    credentials: "same-origin",
  }).then(readResponse);
}

export async function downloadEmployerApplicationCv(companyId, applicationId) {
  const response = await fetch(
    `/api/employer/companies/${companyId}/applications/${applicationId}/cv/`,
    { credentials: "same-origin" },
  );
  if (!response.ok) {
    let body = {};
    try { body = await response.json(); } catch {}
    const error = new Error("CV download failed.");
    error.status = response.status;
    error.body = body;
    throw error;
  }
  return response.blob();
}

export async function updateEmployerApplicationStatus(companyId, applicationId, status) {
  const csrfResponse = await fetch("/api/auth/csrf/", { credentials: "same-origin" });
  const csrfBody = await csrfResponse.json();
  if (!csrfResponse.ok) throw Object.assign(new Error("CSRF request failed."), { status: csrfResponse.status, body: csrfBody });
  const response = await fetch(
    `/api/employer/companies/${companyId}/applications/${applicationId}/status/`,
    {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-CSRFToken": csrfBody.csrfToken },
      body: JSON.stringify({ status }),
    },
  );
  return readResponse(response);
}

export function formatEmployerApplicationError(error) {
  const body = error?.body;
  if (body && typeof body === "object") {
    const messages = Object.entries(body).flatMap(([field, value]) => {
      const items = Array.isArray(value) ? value : [value];
      return items.map((item) => field === "detail" ? String(item) : `${field}: ${String(item)}`);
    });
    if (messages.length) return messages.join(" ");
  }
  return "We could not load this company’s applications. Please try again.";
}
