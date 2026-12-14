import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { AppLayout } from "./components/AppLayout.tsx";
import { EmptyState, useDocumentTitle } from "./components/ui.tsx";
import { AuthProvider } from "./context/AuthContext.tsx";
import { ThemeProvider } from "./context/ThemeContext.tsx";
import {
  RegisterPage,
  ResetPasswordPage,
  SignInPage,
  VerifyEmailPage,
} from "./pages/AuthPages.tsx";
import { CompanyDetailPage } from "./pages/CompanyDetailPage.tsx";
import { LandingPage } from "./pages/LandingPage.tsx";
import { VacancyDetailPage } from "./pages/VacancyDetailPage.tsx";
import { VacancySearchPage } from "./pages/VacancySearchPage.tsx";
import { WorkspacePlaceholderPage } from "./pages/WorkspacePlaceholderPage.tsx";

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

        {/* Milestone 2 workspace routes (wired so navigation never 404s) */}
        <Route
          path="/candidate/applications"
          element={
            <WorkspacePlaceholderPage
              title="Candidate Applications"
              description="Submit applications with private CVs and track employer status updates."
              requiredRole="candidate"
            />
          }
        />
        <Route
          path="/candidate/profile"
          element={
            <WorkspacePlaceholderPage
              title="Candidate Profile & CVs"
              description="Manage your private profile, employer visibility, and PDF/DOCX CVs."
              requiredRole="candidate"
            />
          }
        />
        <Route
          path="/employer"
          element={
            <WorkspacePlaceholderPage
              title="Employer Workspace"
              description="Verify your company, publish moderated vacancies, review applicants, and schedule interviews internally."
              requiredRole="employer"
            />
          }
        />
        <Route
          path="/admin"
          element={
            <WorkspacePlaceholderPage
              title="Administrator Moderation"
              description="Review employer verifications, moderate pending vacancies, and view platform summaries."
              requiredRole="administrator"
            />
          }
        />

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
