import { Link } from "react-router-dom";
import { EmptyState, InlineNotice, useDocumentTitle } from "../components/ui.tsx";
import { useAuth } from "../context/AuthContext.tsx";

export function WorkspacePlaceholderPage({
  title,
  description,
  requiredRole,
}: {
  title: string;
  description: string;
  requiredRole?: "candidate" | "employer" | "administrator";
}) {
  useDocumentTitle(title);
  const { session } = useAuth();

  return (
    <div className="form-stack">
      <h1 id="main-content" tabIndex={-1} className="page-title">
        {title}
      </h1>

      {!session.authenticated ? (
        <EmptyState
          title="Sign in required"
          description={description}
          action={
            <>
              <Link to="/auth/sign-in" className="btn btn-primary">
                Sign in
              </Link>
              <Link
                to={
                  requiredRole === "employer"
                    ? "/auth/register?role=employer"
                    : "/auth/register?role=candidate"
                }
                className="btn btn-secondary"
              >
                Create account
              </Link>
            </>
          }
        />
      ) : requiredRole && session.user?.role !== requiredRole ? (
        <InlineNotice tone="warning" title="Role mismatch" role="status">
          <p className="text-sm" style={{ margin: 0 }}>
            This workspace is for <strong>{requiredRole}</strong> accounts. You are signed in as{" "}
            <strong>{session.user?.role}</strong>.
          </p>
        </InlineNotice>
      ) : (
        <EmptyState
          title="Milestone 2 workspace"
          description={`${description} This authenticated workspace is scheduled for the next milestone of #58 while the Django backend endpoints are already live.`}
          action={
            <Link to="/vacancies" className="btn btn-primary">
              Browse vacancies
            </Link>
          }
        />
      )}
    </div>
  );
}
