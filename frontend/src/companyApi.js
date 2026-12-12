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

export function loadEmployerCompanies() {
  return request("/api/employer/companies/");
}

export function createEmployerCompany(company) {
  return request("/api/employer/companies/", jsonOptions("POST", company));
}

export function saveEmployerCompany(id, company) {
  return request(`/api/employer/companies/${id}/`, jsonOptions("PATCH", company));
}

export function loadCompanyMemberships(id) {
  return request(`/api/employer/companies/${id}/memberships/`);
}

export function addCompanyMembership(id, email, role) {
  return request(`/api/employer/companies/${id}/memberships/`, jsonOptions("POST", { email, role }));
}

export function deactivateCompanyMembership(companyId, membershipId) {
  return request(`/api/employer/companies/${companyId}/memberships/${membershipId}/`, { method: "DELETE" });
}
