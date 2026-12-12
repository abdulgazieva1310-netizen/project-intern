async function readResponse(response) {
  const body = response.status === 204 ? null : await response.json();
  if (!response.ok) {
    const error = new Error("Application request failed.");
    error.status = response.status;
    error.body = body;
    throw error;
  }
  return body;
}

async function csrfToken() {
  const response = await fetch("/api/auth/csrf/", { credentials: "same-origin" });
  return (await readResponse(response)).csrfToken;
}

export function loadCandidateDocuments() {
  return fetch("/api/candidate/documents/", { credentials: "same-origin" }).then(readResponse);
}

export async function uploadCandidateDocument(file) {
  const form = new FormData();
  form.append("file", file);
  return fetch("/api/candidate/documents/", {
    method: "POST",
    credentials: "same-origin",
    headers: { "X-CSRFToken": await csrfToken() },
    body: form,
  }).then(readResponse);
}

export async function loadCandidateApplications(page = 1, pageSize = 20) {
  const query = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
  return fetch(`/api/candidate/applications/?${query}`, { credentials: "same-origin" }).then(readResponse);
}

export async function loadCandidateApplication(applicationId) {
  return fetch(`/api/candidate/applications/${applicationId}/`, { credentials: "same-origin" }).then(readResponse);
}

export async function submitCandidateApplication(payload) {
  return fetch("/api/candidate/applications/", {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      "X-CSRFToken": await csrfToken(),
    },
    body: JSON.stringify(payload),
  }).then(readResponse);
}

export function formatApplicationError(error) {
  const body = error?.body;
  if (body && typeof body === "object") {
    const messages = Object.entries(body).flatMap(([field, value]) => {
      const items = Array.isArray(value) ? value : [value];
      return items.map((item) => field === "detail" ? String(item) : `${field}: ${String(item)}`);
    });
    if (messages.length) return messages.join(" ");
  }
  return "We could not submit your application. Please try again.";
}
