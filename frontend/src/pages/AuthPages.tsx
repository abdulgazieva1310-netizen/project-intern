import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { BrandLogo } from "../components/BrandLogo.tsx";
import { BuildingIcon, GraduationCapIcon } from "../components/Icons.tsx";
import {
  Button,
  ErrorBanner,
  FormField,
  InlineNotice,
  useDocumentTitle,
} from "../components/ui.tsx";
import { useAuth } from "../context/AuthContext.tsx";
import {
  registerAccount,
  requestPasswordReset,
  requestVerification,
  resetPassword,
  signInAccount,
  verifyEmail,
} from "../services/authService.ts";
import { ApiError, formatApiError } from "../services/httpClient.ts";
import type { FieldErrors } from "../services/httpClient.ts";

function firstFieldError(errors: FieldErrors, key: string): string | undefined {
  return errors[key]?.[0];
}

export function SignInPage() {
  useDocumentTitle("Sign in");
  const { setSession } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const nextSession = await signInAccount({ email: email.trim(), password });
      setSession(nextSession);
      if (nextSession.user?.role === "employer") {
        navigate("/employer");
      } else if (nextSession.user?.role === "administrator") {
        navigate("/admin");
      } else {
        navigate(params.get("cv-map") === "1" ? "/?cv-map=1" : "/vacancies");
      }
    } catch (reason) {
      if (reason instanceof ApiError) {
        setFieldErrors(reason.fieldErrors);
      }
      setError(formatApiError(reason, "Unable to sign in. Check your email and password."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-container">
      <section className="surface-card auth-card form-stack" aria-labelledby="main-content">
        <div>
          <span className="auth-brand-row">
            <BrandLogo size={24} />
            <span>InternRadar</span>
          </span>
          <h1 id="main-content" tabIndex={-1} className="page-title">
            Sign in to InternRadar
          </h1>
          <p className="muted text-sm" style={{ margin: "6px 0 0" }}>
            Use your verified email and password to access candidate, employer, or admin workflows.
          </p>
        </div>

        {error && <ErrorBanner title="Sign-in failed" message={error} />}

        <form className="form-stack" onSubmit={handleSubmit} method="POST">
          <FormField
            id="signin-email"
            label="Email address"
            required
            error={firstFieldError(fieldErrors, "email")}
          >
            <input
              id="signin-email"
              name="email"
              type="email"
              className="input"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
              aria-invalid={Boolean(firstFieldError(fieldErrors, "email")) || undefined}
              aria-describedby={firstFieldError(fieldErrors, "email") ? "signin-email-error" : undefined}
              required
            />
          </FormField>

          <FormField
            id="signin-password"
            label="Password"
            required
            error={firstFieldError(fieldErrors, "password")}
          >
            <div className="password-input-row">
              <input
                id="signin-password"
                name="password"
                type={showPassword ? "text" : "password"}
                className="input"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                enterKeyHint="done"
                aria-invalid={Boolean(firstFieldError(fieldErrors, "password")) || undefined}
                aria-describedby={
                  firstFieldError(fieldErrors, "password") ? "signin-password-error" : undefined
                }
                required
              />
              <Button
                variant="secondary"
                size="sm"
                aria-pressed={showPassword}
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((prev) => !prev)}
              >
                {showPassword ? "Hide" : "Show"}
              </Button>
            </div>
          </FormField>

          <Button type="submit" variant="primary" loading={busy}>
            Sign in
          </Button>
        </form>

        <div className="auth-footer-links">
          <Link to="/auth/register">Create an account</Link>
          <Link to="/auth/verify-email">Resend verification</Link>
          <Link to="/auth/reset-password">Forgot password?</Link>
        </div>
      </section>
    </div>
  );
}

export function RegisterPage() {
  useDocumentTitle("Create account");
  const [searchParams] = useSearchParams();
  const initialRole = searchParams.get("role") === "employer" ? "employer" : "candidate";

  const [role, setRole] = useState<"candidate" | "employer">(initialRole);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [resendStatus, setResendStatus] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErrors({});
    setResendStatus(null);
    setResendError(null);
    try {
      await registerAccount({ email: email.trim(), password, role });
      setSubmittedEmail(email.trim());
      setPassword("");
    } catch (reason) {
      if (reason instanceof ApiError) {
        setFieldErrors(reason.fieldErrors);
      }
      setError(formatApiError(reason, "Could not create your account. Review the fields below."));
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerification = async () => {
    if (!submittedEmail) return;
    setResending(true);
    setResendStatus(null);
    setResendError(null);
    try {
      const response = await requestVerification(submittedEmail);
      setResendStatus(response.detail);
    } catch (reason) {
      setResendError(
        formatApiError(reason, "Could not queue a new verification email. Please try again."),
      );
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="auth-container">
      <section className="surface-card auth-card form-stack" aria-labelledby="main-content">
        <div>
          <span className="auth-brand-row">
            <BrandLogo size={24} />
            <span>InternRadar</span>
          </span>
          <h1 id="main-content" tabIndex={-1} className="page-title">
            Create your account
          </h1>
          <p className="muted text-sm" style={{ margin: "6px 0 0" }}>
            Candidate profiles stay private by default. Email verification is required before
            signing in.
          </p>
        </div>

        {submittedEmail ? (
          <InlineNotice tone="success" title="Check your email for next steps" role="status">
            <p className="text-sm" style={{ margin: "0 0 12px" }}>
              If <strong>{submittedEmail}</strong> can be registered, a verification email has been
              queued. Delivery may take a moment—check your inbox and spam folder. If you already
              have an account, sign in or reset your password.
            </p>
            {resendStatus && (
              <p className="text-sm" role="status" aria-live="polite" style={{ margin: "0 0 12px" }}>
                {resendStatus}
              </p>
            )}
            {resendError && (
              <p className="form-error-text" role="alert" style={{ margin: "0 0 12px" }}>
                {resendError}
              </p>
            )}
            <div className="notice-actions">
              <Link to="/auth/sign-in" className="btn btn-primary btn-sm">
                Go to sign in
              </Link>
              <Button
                variant="secondary"
                size="sm"
                loading={resending}
                onClick={handleResendVerification}
              >
                Resend verification email
              </Button>
              <Link to="/auth/verify-email" className="btn btn-ghost btn-sm">
                Enter verification token
              </Link>
            </div>
          </InlineNotice>
        ) : (
          <>
            {error && <ErrorBanner title="Registration failed" message={error} />}

            <form className="form-stack" onSubmit={handleSubmit} method="POST">
              <fieldset className="radio-group">
                <legend>Account role</legend>
                <label className="radio-option">
                  <input
                    type="radio"
                    name="role"
                    value="candidate"
                    checked={role === "candidate"}
                    onChange={() => setRole("candidate")}
                  />
                  <span>
                    <strong className="inline-meta" style={{ color: "var(--text-primary)" }}>
                      <GraduationCapIcon size={15} />
                      <span>Candidate</span>
                    </strong>
                    <span className="muted text-sm" style={{ display: "block", marginTop: 2 }}>
                      Search IT roles, check fit, and track applications.
                    </span>
                  </span>
                </label>
                <label className="radio-option">
                  <input
                    type="radio"
                    name="role"
                    value="employer"
                    checked={role === "employer"}
                    onChange={() => setRole("employer")}
                  />
                  <span>
                    <strong className="inline-meta" style={{ color: "var(--text-primary)" }}>
                      <BuildingIcon size={15} />
                      <span>Employer</span>
                    </strong>
                    <span className="muted text-sm" style={{ display: "block", marginTop: 2 }}>
                      Verify company, publish roles, review applicants.
                    </span>
                  </span>
                </label>
              </fieldset>

              <FormField
                id="register-email"
                label="Email address"
                required
                error={firstFieldError(fieldErrors, "email")}
              >
                <input
                  id="register-email"
                  name="email"
                  type="email"
                  className="input"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="next"
                  aria-invalid={Boolean(firstFieldError(fieldErrors, "email")) || undefined}
                  aria-describedby={
                    firstFieldError(fieldErrors, "email") ? "register-email-error" : undefined
                  }
                  required
                />
              </FormField>

              <FormField
                id="register-password"
                label="Password"
                hint="Use at least 8 characters. Avoid common or all-numeric passwords."
                required
                error={firstFieldError(fieldErrors, "password")}
              >
                <div className="password-input-row">
                  <input
                    id="register-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    className="input"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete="new-password"
                    minLength={8}
                    enterKeyHint="done"
                    aria-invalid={Boolean(firstFieldError(fieldErrors, "password")) || undefined}
                    aria-describedby={
                      firstFieldError(fieldErrors, "password")
                        ? "register-password-hint register-password-error"
                        : "register-password-hint"
                    }
                    required
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-pressed={showPassword}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPassword((prev) => !prev)}
                  >
                    {showPassword ? "Hide" : "Show"}
                  </Button>
                </div>
              </FormField>

              <Button type="submit" variant="primary" loading={busy}>
                Create account
              </Button>
            </form>
          </>
        )}

        <div className="auth-footer-links">
          <Link to="/auth/sign-in">Already have an account? Sign in</Link>
        </div>
      </section>
    </div>
  );
}

export function VerifyEmailPage() {
  useDocumentTitle("Verify email");
  const [searchParams, setSearchParams] = useSearchParams();
  const [token, setToken] = useState(searchParams.get("token") ?? "");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const clearTokenFromUrl = () => {
    if (searchParams.has("token")) {
      const next = new URLSearchParams(searchParams);
      next.delete("token");
      setSearchParams(next, { replace: true });
    }
  };

  const confirmToken = async (value: string) => {
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const response = await verifyEmail(value.trim());
      setStatusMessage(response.detail);
      setToken("");
      clearTokenFromUrl();
    } catch (reason) {
      setError(formatApiError(reason, "This verification link is invalid or expired."));
      clearTokenFromUrl();
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void confirmToken(token);
  };

  // A link from the verification e-mail carries the token: confirm it right away
  // instead of asking the user to press a button next to a token field (#266).
  const autoConfirmed = useRef(false);
  useEffect(() => {
    const linkToken = searchParams.get("token");
    if (autoConfirmed.current || !linkToken) return;
    autoConfirmed.current = true;
    void confirmToken(linkToken);
    // Runs once, for the token the page was opened with.
  }, []);

  const handleResend = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const response = await requestVerification(email.trim());
      setStatusMessage(response.detail);
    } catch (reason) {
      setError(formatApiError(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-container">
      <section className="surface-card auth-card form-stack" aria-labelledby="main-content">
        <div>
          <span className="auth-brand-row">
            <BrandLogo size={24} />
            <span>InternRadar</span>
          </span>
          <h1 id="main-content" tabIndex={-1} className="page-title">
            Verify your email
          </h1>
        </div>

        {statusMessage && (
          <InlineNotice tone="success" role="status">
            <span>{statusMessage}</span>
          </InlineNotice>
        )}
        {error && <ErrorBanner title="Verification error" message={error} />}

        <form className="form-stack" onSubmit={handleConfirm} method="POST">
          <FormField id="verify-token" label="One-time verification token" required>
            <input
              id="verify-token"
              name="token"
              type="text"
              className="input"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              spellCheck={false}
              autoCapitalize="none"
              required
            />
          </FormField>
          <Button type="submit" variant="primary" loading={busy}>
            Confirm email
          </Button>
        </form>

        <hr className="divider" />

        <form className="form-stack" onSubmit={handleResend} method="POST">
          <h2 className="card-title">Need a new verification link?</h2>
          <FormField id="resend-email" label="Account email" required>
            <input
              id="resend-email"
              name="email"
              type="email"
              className="input"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
            />
          </FormField>
          <Button type="submit" variant="secondary" loading={busy}>
            Send verification link
          </Button>
        </form>

        <div className="auth-footer-links">
          <Link to="/auth/sign-in">Back to sign in</Link>
        </div>
      </section>
    </div>
  );
}

export function ResetPasswordPage() {
  useDocumentTitle("Reset password");
  const [searchParams, setSearchParams] = useSearchParams();
  const initialToken = searchParams.get("token") ?? "";

  const [email, setEmail] = useState("");
  const [token, setToken] = useState(initialToken);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const clearTokenFromUrl = () => {
    if (searchParams.has("token")) {
      const next = new URLSearchParams(searchParams);
      next.delete("token");
      setSearchParams(next, { replace: true });
    }
  };

  const handleRequestReset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const response = await requestPasswordReset(email.trim());
      setStatusMessage(response.detail);
    } catch (reason) {
      setError(formatApiError(reason));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const response = await resetPassword(token.trim(), password);
      setStatusMessage(response.detail);
      setToken("");
      setPassword("");
      clearTokenFromUrl();
    } catch (reason) {
      setError(formatApiError(reason));
      clearTokenFromUrl();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-container">
      <section className="surface-card auth-card form-stack" aria-labelledby="main-content">
        <div>
          <span className="auth-brand-row">
            <BrandLogo size={24} />
            <span>InternRadar</span>
          </span>
          <h1 id="main-content" tabIndex={-1} className="page-title">
            Recover your account
          </h1>
        </div>

        {statusMessage && (
          <InlineNotice tone="success" role="status">
            <span>{statusMessage}</span>
          </InlineNotice>
        )}
        {error && <ErrorBanner title="Password recovery failed" message={error} />}

        <form className="form-stack" onSubmit={handleRequestReset} method="POST">
          <h2 className="card-title">Request a recovery link</h2>
          <FormField id="reset-email" label="Email address" required>
            <input
              id="reset-email"
              name="email"
              type="email"
              className="input"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
            />
          </FormField>
          <Button type="submit" variant="secondary" loading={busy}>
            Send recovery email
          </Button>
        </form>

        <hr className="divider" />

        <form className="form-stack" onSubmit={handleConfirmReset} method="POST">
          <h2 className="card-title">Set a new password with your token</h2>
          <FormField id="reset-token" label="One-time reset token" required>
            <input
              id="reset-token"
              name="token"
              type="text"
              className="input"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              spellCheck={false}
              autoCapitalize="none"
              required
            />
          </FormField>
          <FormField
            id="reset-new-password"
            label="New password"
            hint="Use at least 8 characters."
            required
          >
            <div className="password-input-row">
              <input
                id="reset-new-password"
                name="password"
                type={showPassword ? "text" : "password"}
                className="input"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
              />
              <Button
                variant="secondary"
                size="sm"
                aria-pressed={showPassword}
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((prev) => !prev)}
              >
                {showPassword ? "Hide" : "Show"}
              </Button>
            </div>
          </FormField>
          <Button type="submit" variant="primary" loading={busy}>
            Update password
          </Button>
        </form>

        <div className="auth-footer-links">
          <Link to="/auth/sign-in">Back to sign in</Link>
        </div>
      </section>
    </div>
  );
}
