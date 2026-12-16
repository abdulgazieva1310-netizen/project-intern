import { Suspense } from "react";
import { Link, Outlet } from "react-router-dom";
import { useAuth } from "../context/AuthContext.tsx";
import { AppHeader } from "./AppHeader.tsx";
import { BrandLogo } from "./BrandLogo.tsx";
import { LoadingState } from "./ui.tsx";

export function AppLayout() {
  const { session, loading } = useAuth();

  return (
    <div className="app-shell">
      <AppHeader />
      <main className="app-main">
        <div className="container">
          <Suspense fallback={<LoadingState label="Loading page..." />}>
            <Outlet />
          </Suspense>
        </div>
      </main>
      <footer className="site-footer">
        <div className="container footer-inner">
          <div className="footer-brand">
            <BrandLogo size={24} />
            <span>InternRadar</span>
            <span className="muted" style={{ fontWeight: 400 }}>
              Early-career IT opportunities in Kazakhstan
            </span>
          </div>
          <ul className="footer-links">
            <li>
              <Link to="/vacancies">Vacancies</Link>
            </li>
            <li>
              <Link to="/employer">For Employers</Link>
            </li>
            {loading ? null : session.authenticated ? (
              session.user?.role === "candidate" ? (
                <>
                  <li>
                    <Link to="/candidate/applications">My Applications</Link>
                  </li>
                  <li>
                    <Link to="/candidate/profile">Profile &amp; CVs</Link>
                  </li>
                </>
              ) : session.user?.role === "administrator" ? (
                <li>
                  <Link to="/admin">Admin Moderation</Link>
                </li>
              ) : null
            ) : (
              <>
                <li>
                  <Link to="/auth/sign-in">Sign in</Link>
                </li>
                <li>
                  <Link to="/auth/register">Create account</Link>
                </li>
              </>
            )}
          </ul>
        </div>
      </footer>
    </div>
  );
}
