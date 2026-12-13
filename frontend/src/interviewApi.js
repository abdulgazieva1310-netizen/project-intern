async function readResponse(response) {
  const body = await response.json();
  if (!response.ok) {
    const error = new Error("Interview request failed.");
    error.status = response.status;
    error.body = body;
    throw error;
  }
  return body;
}

async function mutate(path, method, payload = {}) {
  const csrfResponse = await fetch("/api/auth/csrf/", { credentials: "same-origin" });
  const csrf = await readResponse(csrfResponse);
  return readResponse(await fetch(path, {
    method,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-CSRFToken": csrf.csrfToken },
    body: JSON.stringify(payload),
  }));
}

export function loadInterviews({ applicationId = "", startAfter = "", startBefore = "", page = 1, pageSize = 20 } = {}) {
  const query = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
  if (applicationId) query.set("application_id", String(applicationId));
  if (startAfter) query.set("start_after", startAfter);
  if (startBefore) query.set("start_before", startBefore);
  return fetch(`/api/interviews/?${query}`, { credentials: "same-origin" }).then(readResponse);
}

export function proposeInterview(companyId, applicationId, payload) {
  return mutate(`/api/employer/companies/${companyId}/applications/${applicationId}/interviews/`, "POST", payload);
}

export function updateInterview(companyId, interviewId, payload) {
  return mutate(`/api/employer/companies/${companyId}/interviews/${interviewId}/`, "PATCH", payload);
}

export function cancelInterview(companyId, interviewId) {
  return mutate(`/api/employer/companies/${companyId}/interviews/${interviewId}/cancel/`, "POST");
}

export function respondToInterview(interviewId, responseStatus) {
  return mutate(`/api/interviews/${interviewId}/respond/`, "POST", { response_status: responseStatus });
}

export function formatInterviewError(error) {
  const body = error?.body;
  if (body && typeof body === "object") {
    const messages = Object.entries(body).flatMap(([field, value]) => {
      const items = Array.isArray(value) ? value : [value];
      return items.map((item) => field === "detail" ? String(item) : `${field}: ${String(item)}`);
    });
    if (messages.length) return messages.join(" ");
  }
  return "We could not update this interview. Please try again.";
}
