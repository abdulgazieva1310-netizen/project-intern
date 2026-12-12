import { useEffect, useState } from "react";
import type { FormEvent } from "react";

type Account = { id: number; email: string; role: "candidate" | "employer" };
type Session = { authenticated: boolean; user: Account | null };
type ApiError = Record<string, string[] | string>;

async function readResponse<T>(response: Response): Promise<T> {
  const body = await response.json();
  if (!response.ok) {
    throw body as ApiError;
  }
  return body as T;
}

async function postAccount(path: string, payload: Record<string, string> = {}) {
  const csrf = await readResponse<{ csrfToken: string }>(
    await fetch("/api/auth/csrf/", { credentials: "same-origin" }),
  );
  return readResponse<{ user?: Account; authenticated?: boolean }>(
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

function errorText(error: unknown) {
  if (typeof error !== "object" || error === null) return "Something went wrong. Please try again.";
  return Object.entries(error as ApiError)
    .flatMap(([field, messages]) =>
      (Array.isArray(messages) ? messages : [messages]).map((message) =>
        field === "detail" ? message : `${field}: ${message}`,
      ),
    )
    .join(" ");
}

export default function App() {
  const [session, setSession] = useState<Session>({ authenticated: false, user: null });
  const [mode, setMode] = useState<"signin" | "register">("register");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"candidate" | "employer">("candidate");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function refreshSession() {
    const response = await fetch("/api/auth/me/", { credentials: "same-origin" });
    setSession(await readResponse<Session>(response));
  }

  useEffect(() => {
    refreshSession().catch((reason: unknown) => setError(errorText(reason)));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const path = mode === "register" ? "/api/auth/register/" : "/api/auth/sign-in/";
      const payload: Record<string, string> = mode === "register"
        ? { email, password, role }
        : { email, password };
      await postAccount(path, payload);
      await refreshSession();
      setPassword("");
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError("");
    try {
      await postAccount("/api/auth/sign-out/");
      await refreshSession();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="account-shell">
      <section className="account-card" aria-labelledby="account-title">
        <a className="brand" href="/" aria-label="InternRadar home">
          <span className="brand-mark">i</span> InternRadar
        </a>
        {session.authenticated && session.user ? (
          <div className="signed-in" aria-live="polite">
            <span className="eyebrow">Account active</span>
            <h1 id="account-title">Welcome aboard.</h1>
            <p className="intro">You are signed in as {session.user.email}.</p>
            <p className="role-chip">{session.user.role}</p>
            <button className="primary-button" disabled={busy} onClick={signOut}>
              {busy ? "Signing out…" : "Sign out"}
            </button>
          </div>
        ) : (
          <>
            <span className="eyebrow">Your next step starts here</span>
            <h1 id="account-title">Find your first IT opportunity.</h1>
            <p className="intro">
              Create an account to connect with internships, trainee programs, and junior roles.
            </p>
            <div className="mode-switch" role="group" aria-label="Account action">
              <button
                type="button"
                className={mode === "register" ? "selected" : ""}
                onClick={() => { setMode("register"); setError(""); }}
              >
                Create account
              </button>
              <button
                type="button"
                className={mode === "signin" ? "selected" : ""}
                onClick={() => { setMode("signin"); setError(""); }}
              >
                Sign in
              </button>
            </div>
            <form onSubmit={submit} noValidate>
              <label htmlFor="email">Email address</label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
              <label htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
              {mode === "register" && (
                <>
                  <label htmlFor="role">I am joining as</label>
                  <select id="role" value={role} onChange={(event) => setRole(event.target.value as "candidate" | "employer")}>
                    <option value="candidate">Candidate</option>
                    <option value="employer">Employer</option>
                  </select>
                </>
              )}
              {error && <p className="form-error" role="alert">{error}</p>}
              <button className="primary-button" type="submit" disabled={busy}>
                {busy ? "Please wait…" : mode === "register" ? "Create account" : "Sign in"}
              </button>
            </form>
            <p className="privacy-note">Your account details stay private and secure.</p>
          </>
        )}
      </section>
    </main>
  );
}
