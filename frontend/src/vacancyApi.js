async function readResponse(response) {
  const body = response.status === 204 ? null : await response.json();
  if (!response.ok) throw body;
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

function jsonOptions(method, payload) {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) };
}

export function loadEmployerVacancies(companyId) {
  return request(`/api/employer/companies/${companyId}/vacancies/`);
}

export function createEmployerVacancy(companyId, payload) {
  return request(`/api/employer/companies/${companyId}/vacancies/`, jsonOptions("POST", payload));
}

export function saveEmployerVacancy(companyId, vacancyId, payload) {
  return request(`/api/employer/companies/${companyId}/vacancies/${vacancyId}/`, jsonOptions("PATCH", payload));
}

export function submitEmployerVacancy(companyId, vacancyId) {
  return request(`/api/employer/companies/${companyId}/vacancies/${vacancyId}/submit/`, jsonOptions("POST", {}));
}
