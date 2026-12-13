import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  currentSession,
  formatApiError,
  registerAccount,
  requestPasswordReset,
  requestVerification,
  resetPassword,
  signInAccount,
  signOutAccount,
  verifyEmail,
} from "./accountApi.js";
import type { Session } from "./accountApi.js";
import CandidateProfileForm from "./CandidateProfileForm.js";
import EmployerCompanyForm from "./EmployerCompanyForm.js";
import AdminEmployerVerificationQueue from "./AdminEmployerVerificationQueue.js";
import NotificationInbox from "./NotificationInbox.js";
import InterviewCalendar from "./InterviewCalendar.js";

export default function App() {
  const initialParams = new URLSearchParams(window.location.search);
  const initialFlow = initialParams.get("flow");
  const [accountFlow, setAccountFlow] = useState<"account" | "verify-request" | "verify" | "recovery-request" | "reset">(
    initialFlow === "verify-email" ? "verify" : initialFlow === "reset-password" ? "reset" : "account",
  );
  const [actionToken, setActionToken] = useState(initialParams.get("token") ?? "");
  const [flowMessage, setFlowMessage] = useState("");
  const [accountNote, setAccountNote] = useState("");
  const [session, setSession] = useState<Session>({ authenticated: false, user: null });
  const [mode, setMode] = useState<"signin" | "register">("register");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"candidate" | "employer">("candidate");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function clearActionToken() {
    setActionToken("");
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete("token");
    window.history.replaceState({}, "", cleanUrl);
  }

  async function submitAccountFlow(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setFlowMessage("");
    try {
      if (accountFlow === "verify-request") {
        const result = await requestVerification(email);
        setFlowMessage(result.detail);
      } else if (accountFlow === "recovery-request") {
        const result = await requestPasswordReset(email);
        setFlowMessage(result.detail);
      } else if (accountFlow === "verify") {
        const result = await verifyEmail(actionToken);
        setFlowMessage(result.detail);
        clearActionToken();
      } else if (accountFlow === "reset") {
        const result = await resetPassword(actionToken, password);
        setFlowMessage(result.detail);
        setPassword("");
        clearActionToken();
      }
    } catch (reason) {
      setError(formatApiError(reason));
      if (accountFlow === "verify" || accountFlow === "reset") clearActionToken();
    } finally {
      setBusy(false);
    }
  }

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
      if (mode === "register") setAccountNote("Check your email for a verification link before signing in.");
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
        {session.authenticated && <NotificationInbox />}
        {session.authenticated && (session.user?.role === "candidate" || session.user?.role === "employer") && <InterviewCalendar />}
        {accountFlow !== "account" ? (
          <div className="signed-in">
            <span className="eyebrow">Account support</span>
            <h1 id="account-title">{accountFlow === "verify" ? "Verify your email" : accountFlow === "reset" ? "Choose a new password" : accountFlow === "verify-request" ? "Resend verification link" : "Recover your account"}</h1>
            <form onSubmit={submitAccountFlow}>
              {(accountFlow === "verify-request" || accountFlow === "recovery-request") && <><label htmlFor="support-email">Email address</label><input id="support-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></>}
              {accountFlow === "reset" && <><label htmlFor="new-password">New password</label><input id="new-password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></>}
              {flowMessage && <p role="status">{flowMessage}</p>}
              {error && <p className="form-error" role="alert">{error}</p>}
              <button className="primary-button" type="submit" disabled={busy || ((accountFlow === "verify" || accountFlow === "reset") && !actionToken)}>{busy ? "Please wait…" : "Continue"}</button>
            </form>
            <button type="button" onClick={() => { setAccountFlow("account"); setFlowMessage(""); setError(""); }}>Back to sign in</button>
          </div>
        ) : session.authenticated && session.user?.role === "candidate" ? (
          <CandidateProfileForm onSignOut={signOut} busy={busy} />
        ) : session.authenticated && session.user?.role === "employer" ? (
          <EmployerCompanyForm onSignOut={signOut} busy={busy} />
        ) : session.authenticated && session.user?.role === "administrator" ? (
          <AdminEmployerVerificationQueue onSignOut={signOut} busy={busy} />
        ) : session.authenticated && session.user ? (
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
            <p><a href="/vacancies/">Browse public vacancies</a></p>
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
            {accountNote && <p role="status">{accountNote}</p>}
            {mode === "signin" && <div className="account-links"><button type="button" onClick={() => { setAccountFlow("verify-request"); setError(""); }}>Resend verification email</button><button type="button" onClick={() => { setAccountFlow("recovery-request"); setError(""); }}>Forgot password?</button></div>}
            <p className="privacy-note">Your account details stay private and secure.</p>
          </>
        )}
      </section>
    </main>
  );
}
