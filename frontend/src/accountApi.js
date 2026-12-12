async function readResponse(response) {
  const body = await response.json();
  if (!response.ok) throw body;
  return body;
}

async function postAccount(path, payload = {}) {
  const csrf = await readResponse(
    await fetch("/api/auth/csrf/", { credentials: "same-origin" }),
  );
  return readResponse(
    await fetch(path, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-CSRFToken": csrf.csrfToken,
      },
      body: JSON.stringify(payload),
    }),
  );
}

export async function currentSession() {
  return readResponse(
    await fetch("/api/auth/me/", { credentials: "same-origin" }),
  );
}

export async function registerAccount(payload) {
  await postAccount("/api/auth/register/", payload);
  return { authenticated: false, user: null };
}

export async function signInAccount(payload) {
  await postAccount("/api/auth/sign-in/", payload);
  return currentSession();
}

export async function signOutAccount() {
  await postAccount("/api/auth/sign-out/");
  return currentSession();
}

export async function requestVerification(email) {
  return postAccount("/api/auth/verification/request/", { email });
}

export async function verifyEmail(token) {
  return postAccount("/api/auth/verification/confirm/", { token });
}

export async function requestPasswordReset(email) {
  return postAccount("/api/auth/password-reset/request/", { email });
}

export async function resetPassword(token, password) {
  return postAccount("/api/auth/password-reset/confirm/", { token, password });
}

async function profileRequest(path, options = {}) {
  const response = await fetch(path, { credentials: "same-origin", ...options });
  return readResponse(response);
}

export function loadCandidateProfile() {
  return profileRequest("/api/candidate/profile/");
}

export async function saveCandidateProfile(profile) {
  const csrf = await readResponse(await fetch("/api/auth/csrf/", { credentials: "same-origin" }));
  return profileRequest("/api/candidate/profile/", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "X-CSRFToken": csrf.csrfToken },
    body: JSON.stringify(profile),
  });
}

export function formatApiError(error) {
  if (typeof error !== "object" || error === null) {
    return "Something went wrong. Please try again.";
  }
  return Object.entries(error)
    .flatMap(([field, messages]) =>
      (Array.isArray(messages) ? messages : [messages]).map((message) =>
        field === "detail" ? message : `${field}: ${message}`,
      ),
    )
    .join(" ");
}
