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
  return currentSession();
}

export async function signInAccount(payload) {
  await postAccount("/api/auth/sign-in/", payload);
  return currentSession();
}

export async function signOutAccount() {
  await postAccount("/api/auth/sign-out/");
  return currentSession();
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
