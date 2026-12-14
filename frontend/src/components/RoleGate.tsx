import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext.tsx";
import type { UserRole } from "../services/apiTypes.ts";
import { LoadingState, StatusBadge } from "./ui.tsx";

const ROLE_LABELS: Record<UserRole, string> = {
  candidate: "Candidate",
  employer: "Employer",
  administrator: "Administrator",
};

export function RoleGate({
  requiredRole,
  title,
  description,
  children,
}: {
  requiredRole: UserRole;
  title: string;
  description: string;
  children: ReactNode;
}) {
  const { session, loading } = useAuth();

  if (loading) {
    return <LoadingState label="Checking your session..." />;
  }

  if (!session.authenticated || !session.user) {
    return (
      <section className="surface-card auth-card form-stack" aria-labelledby="main-content">
        <div className="meta-row">
          <StatusBadge tone="accent">{ROLE_LABELS[requiredRole]} workspace</StatusBadge>
        </div>
        <h1 id="main-content" tabIndex={-1} className="page-title">
          {title}
        </h1>
        <p className="muted" style={{ margin: 0, maxWidth: "60ch" }}>
          {description}
        </p>
        <div className="notice-actions">
          <Link to="/auth/sign-in" className="btn btn-primary btn-sm">
            Sign in
          </Link>
          {requiredRole !== "administrator" && (
            <Link to={`/auth/register?role=${requiredRole}`} className="btn btn-secondary btn-sm">
              Create {requiredRole} account
            </Link>
          )}
        </div>
      </section>
    );
  }

  if (session.user.role !== requiredRole) {
    return (
      <section className="surface-card form-stack" aria-labelledby="main-content">
        <div className="meta-row">
          <StatusBadge tone="warning">Role access required</StatusBadge>
        </div>
        <h1 id="main-content" tabIndex={-1} className="page-title">
          {title}
        </h1>
        <p className="muted" style={{ margin: 0, maxWidth: "60ch" }}>
          This workspace is restricted to <strong>{ROLE_LABELS[requiredRole]}</strong> accounts. You
          are signed in as <strong>{session.user.email}</strong> ({session.user.role}).
        </p>
        <div className="notice-actions">
          <Link to="/vacancies" className="btn btn-primary btn-sm">
            Browse vacancies
          </Link>
          <Link to="/" className="btn btn-secondary btn-sm">
            Back to home
          </Link>
        </div>
      </section>
    );
  }

  return <>{children}</>;
}
