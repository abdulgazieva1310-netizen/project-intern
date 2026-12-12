import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  currentSession,
  formatApiError,
  registerAccount,
  signInAccount,
  signOutAccount,
} from "./accountApi.js";
import type { Session } from "./accountApi.js";

export default function App() {
  const [session, setSession] = useState<Session>({ authenticated: false, user: null });
  const [mode, setMode] = useState<"signin" | "register">("register");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"candidate" | "employer">("candidate");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function refreshSession() {
    setSession(await currentSession());
  }

  useEffect(() => {
    refreshSession().catch((reason: unknown) => setError(formatApiError(reason)));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const nextSession = mode === "register"
        ? await registerAccount({ email, password, role })
        : await signInAccount({ email, password });
      setSession(nextSession);
      setPassword("");
    } catch (reason) {
      setError(formatApiError(reason));
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError("");
    try {
      setSession(await signOutAccount());
    } catch (reason) {
      setError(formatApiError(reason));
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
