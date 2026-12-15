import { lazy } from "react";
import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { AppLayout } from "./components/AppLayout.tsx";
import { EmptyState, useDocumentTitle } from "./components/ui.tsx";
import { AuthProvider } from "./context/AuthContext.tsx";
import { ThemeProvider } from "./context/ThemeContext.tsx";
import { LandingPage } from "./pages/LandingPage.tsx";

const VacancySearchPage = lazy(() =>
  import("./pages/VacancySearchPage.tsx").then((m) => ({ default: m.VacancySearchPage })),
);
const VacancyDetailPage = lazy(() =>
  import("./pages/VacancyDetailPage.tsx").then((m) => ({ default: m.VacancyDetailPage })),
);
const CompanyDetailPage = lazy(() =>
  import("./pages/CompanyDetailPage.tsx").then((m) => ({ default: m.CompanyDetailPage })),
);
const SignInPage = lazy(() =>
  import("./pages/AuthPages.tsx").then((m) => ({ default: m.SignInPage })),
);
const RegisterPage = lazy(() =>
  import("./pages/AuthPages.tsx").then((m) => ({ default: m.RegisterPage })),
);
const VerifyEmailPage = lazy(() =>
  import("./pages/AuthPages.tsx").then((m) => ({ default: m.VerifyEmailPage })),
);
const ResetPasswordPage = lazy(() =>
  import("./pages/AuthPages.tsx").then((m) => ({ default: m.ResetPasswordPage })),
);
const CandidateApplicationsPage = lazy(() =>
  import("./pages/CandidateApplicationsPage.tsx").then((m) => ({
    default: m.CandidateApplicationsPage,
  })),
);
const CandidateProfilePage = lazy(() =>
  import("./pages/CandidateProfilePage.tsx").then((m) => ({ default: m.CandidateProfilePage })),
);
const EmployerWorkspacePage = lazy(() =>
  import("./pages/EmployerWorkspacePage.tsx").then((m) => ({ default: m.EmployerWorkspacePage })),
);
const AdminDashboardPage = lazy(() =>
  import("./pages/AdminDashboardPage.tsx").then((m) => ({ default: m.AdminDashboardPage })),
);
const NotificationsPage = lazy(() =>
  import("./pages/NotificationsPage.tsx").then((m) => ({ default: m.NotificationsPage })),
);

function NotFoundPage() {
  useDocumentTitle("Page not found");
  return (
    <div className="form-stack">
      <h1 id="main-content" tabIndex={-1} className="page-title">
        Page not found
      </h1>
      <EmptyState
        title="We could not find that page"
        description="The link may be outdated or mistyped. Return to public vacancy search to continue."
        action={
          <Link to="/vacancies" className="btn btn-primary">
            Search vacancies
          </Link>
        }
      />
    </div>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/" element={<LandingPage />} />
        <Route path="/vacancies" element={<VacancySearchPage />} />
        <Route path="/vacancies/:vacancyId" element={<VacancyDetailPage />} />
        <Route path="/companies/:companyId" element={<CompanyDetailPage />} />

        <Route path="/auth/sign-in" element={<SignInPage />} />
        <Route path="/auth/register" element={<RegisterPage />} />
        <Route path="/auth/verify-email" element={<VerifyEmailPage />} />
        <Route path="/auth/reset-password" element={<ResetPasswordPage />} />

        {/* Milestone 2 authenticated workspaces */}
        <Route path="/candidate/applications" element={<CandidateApplicationsPage />} />
        <Route path="/candidate/profile" element={<CandidateProfilePage />} />
        <Route path="/employer" element={<EmployerWorkspacePage />} />
        <Route path="/admin" element={<AdminDashboardPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />

        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
