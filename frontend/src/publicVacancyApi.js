async function readResponse(response) {
  let body;
  try { body = await response.json(); } catch { body = {}; }
  if (!response.ok) {
    const error = new Error(response.status === 404 ? "Not found." : "Request failed.");
    error.status = response.status;
    error.body = body;
    throw error;
  }
  return body;
}

export function loadPublicVacancies(params = {}) {
  const search = params instanceof URLSearchParams
    ? params.toString()
    : new URLSearchParams(Object.entries(params).filter(([, value]) => value !== "" && value != null)).toString();
  return fetch(`/api/vacancies/${search ? `?${search}` : ""}`, {
    credentials: "same-origin",
  }).then(readResponse);
}

export function loadPublicVacancy(vacancyId) {
  return fetch(`/api/vacancies/${vacancyId}/`, { credentials: "same-origin" }).then(readResponse);
}

export function loadPublicCompany(companyId) {
  return fetch(`/api/companies/${companyId}/`, { credentials: "same-origin" }).then(readResponse);
}

export function formatPublicVacancyError(error) {
  const body = error?.body;
  if (body && typeof body === "object") {
    const messages = Object.entries(body).flatMap(([field, value]) => {
      const items = Array.isArray(value) ? value : [value];
      return items.map((item) => `${field}: ${String(item)}`);
    });
    if (messages.length) return messages.join("; ");
  }
  return error?.status === 404 ? "This public page is no longer available." : "We could not load vacancies. Check your connection and try again.";
}
