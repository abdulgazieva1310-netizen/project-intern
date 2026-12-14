import { Link, Outlet } from "react-router-dom";
import { AppHeader } from "./AppHeader.tsx";

export function AppLayout() {
  return (
    <div className="app-shell">
      <AppHeader />
      <main className="app-main">
        <div className="container">
          <Outlet />
        </div>
      </main>
      <footer className="site-footer">
        <div className="container footer-inner">
          <span>InternRadar — Early-career IT opportunities in Kazakhstan</span>
          <ul className="footer-links">
            <li>
              <Link to="/vacancies">Vacancies</Link>
            </li>
            <li>
              <Link to="/employer">For Employers</Link>
            </li>
            <li>
              <Link to="/auth/sign-in">Sign in</Link>
            </li>
            <li>
              <Link to="/auth/register">Create account</Link>
            </li>
          </ul>
        </div>
      </footer>
    </div>
  );
}
