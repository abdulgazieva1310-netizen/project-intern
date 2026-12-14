import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.tsx";
import { useTheme } from "../context/ThemeContext.tsx";
import { Button } from "./ui.tsx";

export function AppHeader() {
  const { session, signOut } = useAuth();
  const { resolvedTheme, toggleTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();

  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  const openMenu = () => {
    setMenuOpen(true);
    const dialog = dialogRef.current;
    if (dialog) {
      if (typeof dialog.showModal === "function" && !dialog.open) {
        dialog.showModal();
      } else {
        dialog.setAttribute("open", "");
      }
      closeButtonRef.current?.focus();
    }
  };

  const closeMenu = (restoreFocus = true) => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      if (typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
    }
    setMenuOpen(false);
    if (restoreFocus) {
      menuButtonRef.current?.focus();
    }
  };

  // Close mobile drawer when route changes.
  useEffect(() => {
    if (menuOpen) {
      closeMenu(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, location.search]);

  // Keep menuOpen synced when native dialog closes via Escape.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleClose = () => {
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && menuOpen) {
        closeMenu(true);
      }
    };
    dialog.addEventListener("close", handleClose);
    dialog.addEventListener("keydown", handleKeyDown);
    return () => {
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
      closeMenu(false);
      navigate("/");
    } finally {
      setSigningOut(false);
    }
  };

  const nextThemeLabel = resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme";
  const currentThemeText = resolvedTheme === "dark" ? "Light theme" : "Dark theme";

  const isOnVacancies = location.pathname.startsWith("/vacancies");

  return (
    <header className="site-header">
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>

      <div className="container header-inner">
        <Link to="/" className="brand-link">
          <span className="brand-mark" aria-hidden="true">
            IR
          </span>
          <span>InternRadar</span>
        </Link>

        <nav className="desktop-nav" aria-label="Primary">
          <ul className="nav-list">
            <li>
              <NavLink to="/vacancies" className="nav-link">
                Vacancies
              </NavLink>
            </li>
            <li>
              <NavLink to="/employer" className="nav-link">
                For Employers
              </NavLink>
            </li>
            {session.authenticated && session.user?.role === "candidate" && (
              <li>
                <NavLink to="/candidate/applications" className="nav-link">
                  My Applications
                </NavLink>
              </li>
            )}
            {session.authenticated && session.user?.role === "administrator" && (
              <li>
                <NavLink to="/admin" className="nav-link">
                  Admin
                </NavLink>
              </li>
            )}
          </ul>
        </nav>

        <div className="desktop-actions">
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleTheme}
            aria-label={nextThemeLabel}
          >
            <span aria-hidden="true">{resolvedTheme === "dark" ? "☀" : "☾"}</span>
            <span>{currentThemeText}</span>
          </Button>

          {session.authenticated && session.user ? (
            <>
              <span className="text-sm muted" title={session.user.email}>
                {session.user.email}
              </span>
              <Button variant="secondary" size="sm" loading={signingOut} onClick={handleSignOut}>
                Sign out
              </Button>
            </>
          ) : (
            <>
              <Link to="/auth/sign-in" className="btn btn-ghost btn-sm">
                Sign in
              </Link>
              <Link to="/auth/register" className="btn btn-primary btn-sm">
                Create account
              </Link>
            </>
          )}
        </div>

        {/* Mobile: prioritize current primary task CTA + accessible expandable menu */}
        <div className="mobile-actions">
          {!isOnVacancies ? (
            <Link to="/vacancies" className="btn btn-primary btn-sm">
              Search
            </Link>
          ) : !session.authenticated ? (
            <Link to="/auth/sign-in" className="btn btn-secondary btn-sm">
              Sign in
            </Link>
          ) : null}

          <Button
            ref={menuButtonRef}
            variant="secondary"
            size="sm"
            onClick={openMenu}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav-drawer"
            aria-label="Open menu"
          >
            Menu
          </Button>
        </div>
      </div>

      <dialog
        ref={dialogRef}
        id="mobile-nav-drawer"
        className="mobile-drawer"
        aria-label="Site menu"
        onClick={(event) => {
          if (event.target === dialogRef.current) {
            closeMenu(true);
          }
        }}
      >
        <div className="mobile-drawer-inner">
          <div className="mobile-drawer-header">
            <span style={{ fontWeight: 700 }}>Menu</span>
            <Button
              ref={closeButtonRef}
              variant="secondary"
              size="sm"
              onClick={() => closeMenu(true)}
              aria-label="Close menu"
            >
              Close
            </Button>
          </div>

          <nav aria-label="Mobile">
            <ul className="mobile-nav-list">
              <li>
                <NavLink to="/" end className="nav-link">
                  Home
                </NavLink>
              </li>
              <li>
                <NavLink to="/vacancies" className="nav-link">
                  Search Vacancies
                </NavLink>
              </li>
              <li>
                <NavLink to="/employer" className="nav-link">
                  For Employers
                </NavLink>
              </li>
              {session.authenticated && session.user?.role === "candidate" && (
                <>
                  <li>
                    <NavLink to="/candidate/applications" className="nav-link">
                      My Applications
                    </NavLink>
                  </li>
                  <li>
                    <NavLink to="/candidate/profile" className="nav-link">
                      Candidate Profile
                    </NavLink>
                  </li>
                </>
              )}
              {session.authenticated && session.user?.role === "administrator" && (
                <li>
                  <NavLink to="/admin" className="nav-link">
                    Admin Dashboard
                  </NavLink>
                </li>
              )}
            </ul>
          </nav>

          <div className="mobile-drawer-footer">
            <Button variant="secondary" onClick={toggleTheme} aria-label={nextThemeLabel}>
              <span aria-hidden="true">{resolvedTheme === "dark" ? "☀" : "☾"}</span>
              <span>{currentThemeText}</span>
            </Button>

            {session.authenticated && session.user ? (
              <>
                <span className="text-sm muted">{session.user.email}</span>
                <Button variant="secondary" loading={signingOut} onClick={handleSignOut}>
                  Sign out
                </Button>
              </>
            ) : (
              <>
                <Link to="/auth/sign-in" className="btn btn-secondary">
                  Sign in
                </Link>
                <Link to="/auth/register" className="btn btn-primary">
                  Create account
                </Link>
              </>
            )}
          </div>
        </div>
      </dialog>
    </header>
  );
}
