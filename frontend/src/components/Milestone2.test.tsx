import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../App.tsx";
import { AuthProvider } from "../context/AuthContext.tsx";
import { ThemeProvider } from "../context/ThemeContext.tsx";
import type { SessionState } from "../services/apiTypes.ts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderWithSession(initialEntries: string[], session: SessionState) {
  return render(
    <ThemeProvider>
      <AuthProvider initialSession={session}>
        <MemoryRouter initialEntries={initialEntries}>
          <AppRoutes />
        </MemoryRouter>
      </AuthProvider>
    </ThemeProvider>,
  );
}

describe("InternRadar Milestone 2 authenticated workspaces", () => {
  it("gates employer and admin workspaces cleanly by authentication and role", async () => {
    const r1 = renderWithSession(["/employer"], { authenticated: false, user: null });
    expect(await screen.findByRole("heading", { level: 1, name: /employer workspace/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /create employer account/i })).toBeInTheDocument();
    r1.unmount();

    const anonymousAdmin = renderWithSession(["/admin"], { authenticated: false, user: null });
    expect(await screen.findByRole("heading", { level: 1, name: /administrator moderation/i })).toBeInTheDocument();
    expect(within(screen.getByRole("main")).getByRole("link", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /create administrator account/i })).not.toBeInTheDocument();
    anonymousAdmin.unmount();

    renderWithSession(["/admin"], {
      authenticated: true,
      user: { id: 1, email: "student@example.kz", role: "candidate" },
    });
    expect(await screen.findByText(/restricted to/i)).toBeInTheDocument();
    expect(screen.getByText(/role access required/i)).toBeInTheDocument();
  });

  it("loads and updates candidate profile, privacy settings, and CV vault", async () => {
    const profile = {
      first_name: "Amina",
      last_name: "Nurlan",
      headline: "CS student",
      biography: "Backend enthusiast",
      city: "Almaty",
      country: "Kazakhstan",
      skills: ["Python", "SQL"],
      education: [],
      experience: [],
      links: [],
      visible_to_employers: false,
      employer_visible_sections: ["skills"],
    };

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/candidate/profile/" && (!init?.method || init.method === "GET")) {
        return jsonResponse(profile);
      }
      if (url === "/api/candidate/documents/") {
        return jsonResponse([
          {
            id: 3,
            filename: "amina_cv.pdf",
            content_type: "application/pdf",
            size: 124000,
            created_at: "2026-12-01T10:00:00Z",
          },
        ]);
      }
      if (url === "/api/candidate/favorites/") {
        return jsonResponse({ count: 0, results: [] });
      }
      if (url === "/api/candidate/saved-searches/") {
        return jsonResponse({ count: 0, results: [] });
      }
      if (url === "/api/auth/csrf/") {
        return jsonResponse({ csrfToken: "csrf-prof" });
      }
      if (url === "/api/candidate/profile/" && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        return jsonResponse({ ...profile, ...body });
      }
      return jsonResponse({ detail: "Unexpected request" }, 404);
    });

    renderWithSession(["/candidate/profile"], {
      authenticated: true,
      user: { id: 9, email: "amina@example.kz", role: "candidate" },
    });

    expect(
      await screen.findByRole("heading", { level: 1, name: /candidate profile & cvs/i }),
    ).toBeInTheDocument();
    expect(screen.getByDisplayValue("Amina")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/skills \(used for fit assessment\)/i), {
      target: { value: "Django" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(screen.getByRole("button", { name: /save profile changes/i }));

    expect(await screen.findByText(/profile saved/i)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/candidate/profile/",
      expect.objectContaining({ method: "PATCH" }),
    );

    // Switch to CV vault tab
    fireEvent.click(screen.getByRole("tab", { name: /private cv vault/i }));
    expect(await screen.findByText("amina_cv.pdf")).toBeInTheDocument();
  });

  it("submits direct candidate application with CV and accepts pending interview", async () => {
    let uploadAttempts = 0;
    let submitAttempts = 0;
    let token = 0;
    const createdApplication = {
      id: 44,
      status: "applied",
      submitted_at: "2026-12-10T10:00:00Z",
      vacancy: {
        id: 11,
        title: "Backend Python Intern",
        opportunity_type: "internship",
        experience_required: false,
        salary_min: "220000",
        salary_max: "300000",
        salary_currency: "KZT",
        city: "Almaty",
        country: "Kazakhstan",
        work_format: "on_site",
        employment_type: "part_time",
        application_deadline: "2027-01-04",
        english_requirement: "intermediate",
        position_count: 2,
        company: { id: 1, name: "Steppe Digital" },
      },
      cv_document: { id: 3, filename: "amina_cv.pdf", content_type: "application/pdf", size: 90000 },
      portfolio_links: ["https://github.com/amina"],
      supporting_documents: [],
    };

    const pendingInterview = {
      id: 7,
      application_id: 44,
      vacancy: { id: 11, title: "Backend Python Intern" },
      start_at: "2027-01-10T09:00:00Z",
      end_at: "2027-01-10T09:45:00Z",
      timezone_name: "Asia/Almaty",
      response_status: "pending",
      meeting_url: "https://meet.example.kz/room-1",
      location: "",
      notes: "Technical chat",
      is_cancelled: false,
      cancelled_at: null,
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/candidate/applications/" && (!init?.method || init.method === "GET")) {
        return jsonResponse({ count: 0, page: 1, page_size: 20, next: null, previous: null, results: [] });
      }
      if (url === "/api/interviews/") {
        return jsonResponse({
          count: 1,
          page: 1,
          page_size: 20,
          next: null,
          previous: null,
          results: [pendingInterview],
        });
      }
      if (url === "/api/candidate/documents/") {
        if (init?.method === "POST") {
          if (++uploadAttempts === 1) return jsonResponse({ detail: "Upload unavailable" }, 503);
          return jsonResponse(createdApplication.cv_document, 201);
        }
        return jsonResponse([]);
      }
      if (url === "/api/vacancies/11/") {
        return jsonResponse({
          ...createdApplication.vacancy,
          company_id: 1,
          description: "Build APIs.",
          required_skills: ["Python", "Django"],
          company: {
            id: 1,
            name: "Steppe Digital",
            description: "Fintech team",
            website: "https://steppe.example.kz",
            size: "51-200",
            headquarters_city: "Almaty",
            headquarters_country: "Kazakhstan",
            locations: [],
          },
        });
      }
      if (url === "/api/auth/csrf/") {
        return jsonResponse({ csrfToken: `csrf-app-${++token}` });
      }
      if (url === "/api/candidate/applications/" && init?.method === "POST") {
        if (++submitAttempts === 1) return jsonResponse({ detail: "CSRF Failed: Token incorrect." }, 403);
        if (new Headers(init.headers).get("X-CSRFToken") !== "csrf-app-4") {
          return jsonResponse({ detail: "Stale token" }, 403);
        }
        return jsonResponse(createdApplication, 201);
      }
      if (url === "/api/interviews/7/respond/" && init?.method === "POST") {
        return jsonResponse({ ...pendingInterview, response_status: "accepted" });
      }
      return jsonResponse({ detail: "Not found" }, 404);
    });

    renderWithSession(["/candidate/applications?apply=11"], {
      authenticated: true,
      user: { id: 9, email: "amina@example.kz", role: "candidate" },
    });

    expect(
      await screen.findByRole("heading", { level: 2, name: /apply to backend python intern/i }),
    ).toBeInTheDocument();

    const portfolio = screen.getByLabelText(/portfolio or github links/i);
    fireEvent.change(portfolio, { target: { value: "https://github.com/amina" } });
    fireEvent.change(screen.getByLabelText("Upload PDF or DOCX CV"), {
      target: { files: [new File(["synthetic"], "amina_cv.pdf", { type: "application/pdf" })] },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    const submit = screen.getByRole("button", { name: /submit application/i });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    expect(await screen.findByText(/fresh security token/i)).toBeInTheDocument();
    expect(portfolio).toHaveValue("https://github.com/amina");
    fireEvent.click(submit);
    expect(await screen.findByText(/application submitted/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /interviews/i }));
    expect(await screen.findByText(/awaiting your response/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(await screen.findByText("Accepted")).toBeInTheDocument();
  });

  it("blocks direct tracker links for external listings without confirmed delivery", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/vacancies/11/") return jsonResponse({ id: 11, source_type: "ats" });
      if (url.includes("documents")) return jsonResponse([]);
      return jsonResponse({ count: 0, results: [] });
    });
    renderWithSession(["/candidate/applications?apply=11"], {
      authenticated: true,
      user: { id: 1, email: "student@example.org", role: "candidate" },
    });
    expect(await screen.findByText(/direct applications are unavailable/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /back to vacancy/i })).toHaveAttribute("href", "/vacancies/11");
    expect(screen.queryByRole("button", { name: /submit application/i })).toBeNull();
  });

  it("keeps the saved draft and entered fields when moderation fails", async () => {
    const writes: string[] = [];
    const draft = { id: 41, title: "Python intern", status: "draft", required_skills: [] };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (init?.method === "POST" || init?.method === "PATCH") writes.push(init.method);
      switch (url) {
        case "/api/employer/companies/":
          return jsonResponse([{ id: 7, name: "Labs", can_manage: true, locations: [],
            verification_status: "verified", approval_status: "approved" }]);
        case "/api/interviews/":
        case "/api/employer/companies/7/applications/": return jsonResponse({ count: 0, results: [] });
        case "/api/auth/csrf/": return jsonResponse({ csrfToken: "token" });
        case "/api/employer/companies/7/vacancies/":
          return init?.method === "POST" ? jsonResponse(draft, 201) : jsonResponse([]);
        case "/api/employer/companies/7/vacancies/41/": return jsonResponse(draft);
        case "/api/employer/companies/7/vacancies/41/submit/":
          return writes.length === 2 ? jsonResponse({ detail: "Please retry." }, 503)
            : jsonResponse({ ...draft, status: "pending_review" });
        default: throw new Error(url);
      }
    });
    renderWithSession(["/employer"], {
      authenticated: true,
      user: { id: 2, email: "owner@example.org", role: "employer" },
    });
    const title = await screen.findByLabelText(/vacancy title/i);
    fireEvent.change(title, { target: { value: draft.title } });
    const submit = screen.getByRole("button", { name: /submit for moderation/i });
    fireEvent.click(submit);
    expect(await screen.findByText("Please retry.")).toBeInTheDocument();
    expect(title).toHaveValue(draft.title);
    fireEvent.click(submit);
    expect(await screen.findByText(/submitted for administrator moderation/i)).toBeInTheDocument();
    expect(writes).toEqual(["POST", "POST", "PATCH", "POST"]);
  });

  it("keeps publishing gated through a failed verification and successful retry", async () => {
    const company = {
      id: 7, name: "Steppe", membership_role: "owner", can_manage: true,
      verification_status: "unverified", approval_status: "pending",
      description: "", website: "", size: "", headquarters_country: "Kazakhstan",
      headquarters_city: "Almaty", locations: [],
    };
    const submissions: unknown[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      switch (String(input)) {
        case "/api/employer/companies/": return jsonResponse([company]);
        case "/api/employer/companies/7/vacancies/": return jsonResponse([]);
        case "/api/interviews/":
        case "/api/employer/companies/7/applications/": return jsonResponse({ count: 0, results: [] });
        case "/api/auth/csrf/": return jsonResponse({ csrfToken: "token" });
        case "/api/employer/companies/7/verification/":
          submissions.push(JSON.parse(String(init?.body)));
          return submissions.length === 1
            ? jsonResponse({ detail: "Please retry." }, 503)
            : jsonResponse({ id: 1 }, 201);
        default: throw new Error(String(input));
      }
    });
    renderWithSession(["/employer"], {
      authenticated: true,
      user: { id: 2, email: "owner@example.org", role: "employer" },
    });
    expect(await screen.findByRole("button", { name: "Save as draft" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Go to verification" }));
    const domain = screen.getByPlaceholderText("steppetech.kz");
    fireEvent.change(domain, { target: { value: "example.org" } });
    const submit = screen.getByRole("button", { name: "Submit verification evidence" });
    fireEvent.click(submit);
    expect(await screen.findByText("Verification failed")).toBeInTheDocument();
    expect(domain).toHaveValue("example.org");
    fireEvent.click(submit);
    expect(await screen.findByText(/evidence submitted for administrator review/i)).toBeInTheDocument();
    expect(submissions).toEqual([{ domain: "example.org" }, { domain: "example.org" }]);
    expect(screen.getByText("Company verification required to publish vacancies")).toBeInTheDocument();
  });

  it("loads the initial employer workspace only once and still refetches when switching companies", async () => {
    const firstCompany = {
      id: 7, name: "Steppe Alpha", membership_role: "owner", can_manage: true,
      verification_status: "unverified", approval_status: "pending",
      description: "", website: "", size: "11-50", headquarters_country: "Kazakhstan",
      headquarters_city: "Almaty", locations: [],
    };
    const secondCompany = {
      ...firstCompany,
      id: 8,
      name: "Steppe Beta",
      verification_status: "verified",
      approval_status: "approved",
    };
    const requestedUrls: string[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      switch (url) {
        case "/api/employer/companies/":
          return jsonResponse([firstCompany, secondCompany]);
        case "/api/employer/companies/7/vacancies/":
        case "/api/employer/companies/8/vacancies/":
          return jsonResponse([]);
        case "/api/interviews/":
        case "/api/employer/companies/7/applications/":
        case "/api/employer/companies/8/applications/":
          return jsonResponse({ count: 0, results: [] });
        default:
          throw new Error(`Unexpected URL: ${url}`);
      }
    });

    renderWithSession(["/employer"], {
      authenticated: true,
      user: { id: 2, email: "owner@example.org", role: "employer" },
    });

    expect(await screen.findByRole("heading", { level: 1, name: "Steppe Alpha" })).toBeInTheDocument();

    // Immediately switching tabs must not race with a redundant loading cycle.
    fireEvent.click(screen.getByRole("button", { name: "Go to verification" }));
    expect(screen.queryByRole("progressbar", { name: /loading employer workspace/i })).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText("steppetech.kz")).toBeInTheDocument();

    // Wait a tick to ensure initializing selectedCompanyId does not trigger a second initial fetch.
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(requestedUrls).toEqual([
      "/api/employer/companies/",
      "/api/employer/companies/7/vacancies/",
      "/api/employer/companies/7/applications/",
      "/api/interviews/",
    ]);

    // Explicitly switching companies must load the newly selected company's workspace.
    fireEvent.change(screen.getByLabelText("Switch company"), { target: { value: "8" } });
    expect(await screen.findByRole("heading", { level: 1, name: "Steppe Beta" })).toBeInTheDocument();
    await waitFor(() => {
      expect(requestedUrls).toContain("/api/employer/companies/8/vacancies/");
      expect(requestedUrls).toContain("/api/employer/companies/8/applications/");
    });
  });

  it("leads employer workspace with Applicants when applications exist and updates applicant status", async () => {
    const company = {
      id: 1,
      name: "Steppe Digital",
      description: "Fintech team",
      website: "https://steppe.example.kz",
      size: "51-200",
      headquarters_city: "Almaty",
      headquarters_country: "Kazakhstan",
      locations: [],
      membership_role: "recruiter",
      can_manage: false,
      verification_status: "verified",
      approval_status: "approved",
    };

    let filterAttempts = 0;
    const reviewApp = {
      id: 55,
      status: "applied",
      submitted_at: "2026-12-10T12:00:00Z",
      vacancy: {
        id: 11,
        title: "Backend Python Intern",
        opportunity_type: "internship",
        city: "Almaty",
        country: "Kazakhstan",
      },
      candidate_profile: { headline: "4th-year CS student", skills: ["Python", "SQL"] },
      cv_document: { id: 3, filename: "amina_cv.pdf", content_type: "application/pdf", size: 90000 },
      portfolio_links: [],
      supporting_documents: [],
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/employer/companies/") return jsonResponse([company]);
      if (url === "/api/employer/companies/1/vacancies/") return jsonResponse([{ id: 11, title: "Backend Python Intern", description: "APIs", required_skills: ["Python"], opportunity_type: "internship", experience_required: false, salary_min: null, salary_max: null, salary_currency: "", city: "Almaty", country: "Kazakhstan", work_format: "hybrid", employment_type: "full_time", application_deadline: null, english_requirement: "intermediate", position_count: 1, status: "approved", moderation_reason: "", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" }]);
      if (url === "/api/employer/companies/1/applications/?vacancy_id=11") {
        if (++filterAttempts === 1) return jsonResponse({ detail: "Try later" }, 503);
        return jsonResponse({ count: 2, page: 1, page_size: 1, next: 2, previous: null, results: [reviewApp] });
      }
      if (url === "/api/employer/companies/1/applications/?vacancy_id=11&page=2") {
        return jsonResponse({ count: 2, page: 2, page_size: 1, next: null, previous: 1,
          results: [{ ...reviewApp, id: 56 }] });
      }
      if (url === "/api/employer/companies/1/applications/") {
        return jsonResponse({ count: 1, page: 1, page_size: 20, next: null, previous: null, results: [reviewApp] });
      }
      if (url === "/api/interviews/") {
        return jsonResponse({ count: 0, page: 1, page_size: 20, next: null, previous: null, results: [] });
      }
      if (url === "/api/auth/csrf/") return jsonResponse({ csrfToken: "csrf-emp" });
      if (url === "/api/employer/companies/1/applications/55/status/" && init?.method === "POST") {
        return jsonResponse({ id: 55, status: "under_review" });
      }
      return jsonResponse({ detail: "Not found" }, 404);
    });

    renderWithSession(["/employer"], {
      authenticated: true,
      user: { id: 2, email: "recruiter@steppetech.kz", role: "employer" },
    });

    expect(await screen.findByRole("heading", { level: 1, name: "Steppe Digital" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /applicants \(1\)/i })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("button", { name: /move to under review/i }));
    await waitFor(() => {
      expect(screen.getByText(/updated to "under review"/i)).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText("Vacancy"), { target: { value: "11" } });
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    expect(await screen.findByLabelText("Vacancy")).toHaveValue("11");
    fireEvent.click(screen.getByRole("button", { name: "Load more applications" }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: /move to under review/i })).toHaveLength(2));
    expect(screen.queryByText("Load more applications")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Post vacancy" }));
    expect(screen.getByRole("button", { name: "Save as draft" })).toBeEnabled();
    expect(screen.getByRole("button", { name: /submit for moderation/i })).toBeEnabled();
    fireEvent.click(screen.getByRole("tab", { name: /company & verification/i }));
    expect(screen.getByDisplayValue("Steppe Digital")).toBeDisabled();
  });

  it("loads administrator summary counts and approves a pending vacancy", async () => {
    let pending = [
      {
        id: 21,
        company_id: 1,
        company_name: "Steppe Digital",
        title: "Data Analyst Intern",
        created_at: "2026-12-10T10:00:00Z",
        updated_at: "2026-12-10T10:00:00Z",
      },
    ];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/admin/dashboard/summary/") {
        return jsonResponse({
          users: 12,
          employers: 3,
          vacancies: {
            draft: 1,
            pending_review: pending.length,
            approved: 4,
            rejected: 0,
            closed: 2,
            expired: 0,
          },
          applications: { applied: 5, under_review: 2, interview: 1, rejected: 3, accepted: 4 },
        });
      }
      if (url === "/api/admin/vacancies/pending/") return jsonResponse(pending);
      if (url === "/api/admin/employer-verifications/") return jsonResponse([]);
      if (url.startsWith("/api/admin/dashboard/")) {
        return jsonResponse({ count: 0, page: 1, page_size: 20, next: null, previous: null, results: [] });
      }
      if (url === "/api/auth/csrf/") return jsonResponse({ csrfToken: "csrf-adm" });
      if (url === "/api/admin/vacancies/21/approve/" && init?.method === "POST") {
        pending = [];
        return jsonResponse({ vacancy_id: 21, status: "approved" });
      }
      return jsonResponse({ detail: "Not found" }, 404);
    });

    renderWithSession(["/admin"], {
      authenticated: true,
      user: { id: 1, email: "admin@internradar.kz", role: "administrator" },
    });

    expect(
      await screen.findByRole("heading", { level: 1, name: /moderation & platform overview/i }),
    ).toBeInTheDocument();
    expect(screen.getByText("Data Analyst Intern")).toBeInTheDocument();
    for (const [label, count] of [
      ["Vacancies · Draft", "1"],
      ["Vacancies · Pending Review", "1"],
      ["Vacancies · Approved", "4"],
      ["Vacancies · Rejected", "0"],
      ["Vacancies · Closed", "2"],
      ["Vacancies · Expired", "0"],
      ["Applications · Applied", "5"],
      ["Applications · Under Review", "2"],
      ["Applications · Interview", "1"],
      ["Applications · Rejected", "3"],
      ["Applications · Accepted", "4"],
    ]) {
      expect(screen.getByText(label).parentElement).toHaveTextContent(count);
    }

    fireEvent.click(screen.getByRole("button", { name: /approve & publish/i }));
    expect(await screen.findByText(/vacancy #21 approved and published/i)).toBeInTheDocument();
  });

  it("loads subsequent pages independently for each administrator directory", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/admin/dashboard/summary/") {
        return jsonResponse({
          users: 2,
          employers: 2,
          vacancies: { pending_review: 0, approved: 2 },
          applications: {},
        });
      }
      if (url === "/api/admin/vacancies/pending/") return jsonResponse([]);
      if (url === "/api/admin/employer-verifications/") return jsonResponse([]);
      if (url.startsWith("/api/admin/dashboard/employers/")) {
        const secondPage = url.endsWith("?page=2");
        return jsonResponse({
          count: 2,
          page: secondPage ? 2 : 1,
          page_size: 1,
          next: secondPage ? null : 2,
          previous: secondPage ? 1 : null,
          results: [{
            id: secondPage ? 2 : 1,
            name: secondPage ? "Second Company" : "First Company",
            verification_status: "verified",
            approval_status: "approved",
            active_member_count: 1,
            created_at: "2026-12-01T00:00:00Z",
          }],
        });
      }
      if (url.startsWith("/api/admin/dashboard/vacancies/")) {
        const secondPage = url.endsWith("?page=2");
        return jsonResponse({
          count: 2,
          page: secondPage ? 2 : 1,
          page_size: 1,
          next: secondPage ? null : 2,
          previous: secondPage ? 1 : null,
          results: [{
            id: secondPage ? 2 : 1,
            title: secondPage ? "Second Vacancy" : "First Vacancy",
            company: { id: 1, name: "First Company" },
            status: "approved",
            created_at: "2026-12-01T00:00:00Z",
            updated_at: "2026-12-01T00:00:00Z",
          }],
        });
      }
      if (url.startsWith("/api/admin/dashboard/users/")) {
        const secondPage = url.endsWith("?page=2");
        return jsonResponse({
          count: 2,
          page: secondPage ? 2 : 1,
          page_size: 1,
          next: secondPage ? null : 2,
          previous: secondPage ? 1 : null,
          results: [{
            id: secondPage ? 2 : 1,
            email: secondPage ? "second@example.com" : "first@example.com",
            role: "candidate",
            is_active: true,
            email_verified: true,
            date_joined: "2026-12-01T00:00:00Z",
          }],
        });
      }
      return jsonResponse({ detail: "Not found" }, 404);
    });

    renderWithSession(["/admin"], {
      authenticated: true,
      user: { id: 1, email: "admin@internradar.kz", role: "administrator" },
    });

    fireEvent.click(await screen.findByRole("tab", { name: /platform directory/i }));
    expect(await screen.findAllByText("First Company")).toHaveLength(2);
    expect(screen.getByText("Showing 1 of 2 employers")).toBeInTheDocument();
    expect(screen.getByText("First Vacancy")).toBeInTheDocument();
    expect(screen.getByText("first@example.com")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Load more employers" }));
    expect(await screen.findByText("Second Company")).toBeInTheDocument();
    expect(screen.getByText("Showing 2 of 2 employers")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/dashboard/employers/?page=2",
      expect.any(Object),
    );

    fireEvent.click(screen.getByRole("button", { name: "Load more vacancies" }));
    expect(await screen.findByText("Second Vacancy")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/dashboard/vacancies/?page=2",
      expect.any(Object),
    );

    fireEvent.click(screen.getByRole("button", { name: "Load more users" }));
    expect(await screen.findByText("second@example.com")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/dashboard/users/?page=2",
      expect.any(Object),
    );
  });

  it("renders recipient-scoped notifications with error retry, read/unread toggle, and filter tabs", async () => {
    let failInitial = true;
    let failPatchOnce = true;
    const notifications: Array<{
      id: number;
      event_type: string;
      application_id: number | null;
      interview_id: number | null;
      created_at: string;
      is_read: boolean;
      read_at: string | null;
      href: string | null;
    }> = [
      {
        id: 101,
        event_type: "interview_invitation",
        application_id: null,
        interview_id: 9,
        created_at: "2027-01-10T21:00:00Z",
        is_read: false,
        read_at: null,
        href: "/applications/5/",
      },
      {
        id: 102,
        event_type: "application_submitted",
        application_id: 5,
        interview_id: null,
        created_at: "2027-01-09T12:00:00Z",
        is_read: true,
        read_at: "2027-01-09T12:15:00Z",
        href: "/applications/5/",
      },
    ];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/notifications/" && failInitial) {
        failInitial = false;
        return jsonResponse({ detail: "Temporary notification outage." }, 503);
      }
      if (url === "/api/notifications/") {
        return jsonResponse({
          count: notifications.length,
          page: 1,
          page_size: 20,
          next: null,
          previous: null,
          results: notifications,
        });
      }
      if (url === "/api/notifications/?unread_only=true") {
        const unread = notifications.filter((n) => !n.is_read);
        return jsonResponse({
          count: unread.length,
          page: 1,
          page_size: 20,
          next: null,
          previous: null,
          results: unread,
        });
      }
      if (url === "/api/auth/csrf/") return jsonResponse({ csrfToken: "csrf-notif-ui" });
      if (url === "/api/notifications/101/" && init?.method === "PATCH") {
        if (failPatchOnce) {
          failPatchOnce = false;
          return jsonResponse({ detail: "Temporary toggle failure." }, 503);
        }
        const parsed = JSON.parse(String(init.body)) as { is_read: boolean };
        notifications[0] = {
          ...notifications[0],
          is_read: parsed.is_read,
          read_at: parsed.is_read ? "2027-01-10T21:10:00Z" : null,
        };
        return jsonResponse(notifications[0]);
      }
      return jsonResponse({ detail: "Not found" }, 404);
    });

    renderWithSession(["/notifications"], {
      authenticated: true,
      user: { id: 3, email: "student@example.kz", role: "candidate" },
    });

    expect(await screen.findByRole("alert")).toHaveTextContent(/temporary notification outage/i);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("Interview invitation")).toBeInTheDocument();
    expect(screen.getByText("Application submitted")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /mark as read: interview invitation/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/temporary toggle failure/i);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /mark as unread: interview invitation/i }),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("tab", { name: /^unread/i }));
    expect(await screen.findByText(/no unread notifications/i)).toBeInTheDocument();
  });

  it("gates /notifications behind sign-in for anonymous visitors", async () => {
    renderWithSession(["/notifications"], { authenticated: false, user: null });

    expect(await screen.findByRole("heading", { level: 1, name: "Notifications" })).toBeInTheDocument();
    expect(screen.getByText(/sign in to view your recipient-scoped/i)).toBeInTheDocument();
  });

  it("handles saved bookmark removal error with Retry on candidate profile Saved tab", async () => {
    let deleteAttempts = 0;
    const savedVacancy = {
      id: 11,
      title: "Backend Python Intern",
      opportunity_type: "internship",
      experience_required: false,
      salary_min: "220000",
      salary_max: "300000",
      salary_currency: "KZT",
      city: "Almaty",
      country: "Kazakhstan",
      work_format: "on_site",
      employment_type: "part_time",
      application_deadline: "2027-01-04",
      english_requirement: "intermediate",
      position_count: 2,
      company: { id: 1, name: "Steppe Digital" },
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/candidate/profile/") {
        return jsonResponse({
          first_name: "Amina",
          last_name: "Nurlan",
          headline: "",
          biography: "",
          city: "",
          country: "",
          skills: [],
          education: [],
          experience: [],
          links: [],
          visible_to_employers: false,
          employer_visible_sections: [],
        });
      }
      if (url === "/api/candidate/documents/") return jsonResponse([]);
      if (url === "/api/candidate/favorites/") {
        return jsonResponse({
          count: 1,
          results: [{ created_at: "2026-12-10T10:00:00Z", vacancy: savedVacancy }],
        });
      }
      if (url === "/api/candidate/saved-searches/") return jsonResponse({ count: 0, results: [] });
      if (url === "/api/auth/csrf/") return jsonResponse({ csrfToken: "csrf-saved" });
      if (url === "/api/candidate/favorites/11/" && init?.method === "DELETE") {
        deleteAttempts += 1;
        if (deleteAttempts === 1) {
          return jsonResponse({ detail: "Temporary bookmark removal error." }, 503);
        }
        return new Response(null, { status: 204 });
      }
      return jsonResponse({ detail: "Not found" }, 404);
    });

    renderWithSession(["/candidate/profile"], {
      authenticated: true,
      user: { id: 9, email: "amina@example.kz", role: "candidate" },
    });

    expect(
      await screen.findByRole("heading", { level: 1, name: /candidate profile & cvs/i }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /saved \(1\)/i }));
    expect(await screen.findByText("Backend Python Intern")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /remove bookmark: backend python intern/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/temporary bookmark removal error/i);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText(/no saved vacancies yet/i)).toBeInTheDocument();
  });

  it("supports keyboard tab navigation, roving tabindex, linked tabpanels, and semantic tables across workspaces", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/admin/dashboard/summary/") {
        return jsonResponse({
          users: 4,
          employers: 1,
          vacancies: { draft: 0, pending_review: 0, approved: 1, rejected: 0, closed: 0, expired: 0 },
          applications: { applied: 1 },
        });
      }
      if (url === "/api/admin/vacancies/pending/") return jsonResponse([]);
      if (url === "/api/admin/employer-verifications/") return jsonResponse([]);
      if (url === "/api/admin/dashboard/employers/") {
        return jsonResponse({
          count: 1,
          page: 1,
          page_size: 20,
          next: null,
          previous: null,
          results: [
            {
              id: 1,
              name: "Steppe Digital",
              verification_status: "verified",
              approval_status: "approved",
              active_member_count: 2,
              created_at: "2026-12-01T00:00:00Z",
            },
          ],
        });
      }
      if (url.startsWith("/api/admin/dashboard/")) {
        return jsonResponse({ count: 0, page: 1, page_size: 20, next: null, previous: null, results: [] });
      }
      return jsonResponse({ detail: "Not found" }, 404);
    });

    renderWithSession(["/admin"], {
      authenticated: true,
      user: { id: 1, email: "admin@internradar.kz", role: "administrator" },
    });

    const vacTab = await screen.findByRole("tab", { name: /pending vacancies/i });
    const verTab = screen.getByRole("tab", { name: /employer verifications/i });
    const dirTab = screen.getByRole("tab", { name: /platform directory/i });

    expect(vacTab).toHaveAttribute("tabindex", "0");
    expect(verTab).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", vacTab.id);

    vacTab.focus();
    fireEvent.keyDown(vacTab, { key: "ArrowRight" });
    expect(verTab).toHaveAttribute("aria-selected", "true");
    expect(verTab).toHaveAttribute("tabindex", "0");
    expect(document.activeElement).toBe(verTab);
    expect(screen.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", verTab.id);

    fireEvent.keyDown(verTab, { key: "End" });
    expect(dirTab).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(dirTab);

    const tables = screen.getAllByRole("table");
    expect(tables).toHaveLength(3);
    for (const table of tables) {
      expect(table.querySelector("caption")).not.toBeNull();
      const headers = Array.from(table.querySelectorAll("th"));
      expect(headers.length).toBeGreaterThan(0);
      for (const th of headers) {
        expect(th).toHaveAttribute("scope", "col");
      }
    }
  });
});
