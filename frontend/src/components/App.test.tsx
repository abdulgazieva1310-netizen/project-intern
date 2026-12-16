import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../App.tsx";
import { AuthProvider } from "../context/AuthContext.tsx";
import { ThemeProvider } from "../context/ThemeContext.tsx";
import type { PublicVacancyDetail, PublicVacancySummary, SessionState } from "../services/apiTypes.ts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const SAMPLE_VACANCY_SUMMARY: PublicVacancySummary = {
  id: 11,
  title: "Backend Python Intern",
  opportunity_type: "internship",
  experience_required: false,
  salary_min: "200000.00",
  salary_max: "300000.00",
  salary_currency: "KZT",
  city: "Almaty",
  country: "Kazakhstan",
  work_format: "on_site",
  employment_type: "full_time",
  application_deadline: "2026-12-30",
  english_requirement: "intermediate",
  position_count: 2,
  company: { id: 4, name: "Steppe Tech" },
};

const SAMPLE_VACANCY_DETAIL: PublicVacancyDetail = {
  ...SAMPLE_VACANCY_SUMMARY,
  company_id: 4,
  description: "Work with Django, PostgreSQL, and REST APIs.",
  required_skills: ["Python", "Django"],
  company: {
    id: 4,
    name: "Steppe Tech",
    description: "Product engineering company in Almaty.",
    website: "https://steppe.example.kz",
    size: "51-200",
    headquarters_city: "Almaty",
    headquarters_country: "Kazakhstan",
    locations: [],
  },
};

function renderApp(initialEntries: string[], initialSession?: SessionState) {
  return render(
    <ThemeProvider>
      <AuthProvider initialSession={initialSession ?? { authenticated: false, user: null }}>
        <MemoryRouter initialEntries={initialEntries}>
          <AppRoutes />
        </MemoryRouter>
      </AuthProvider>
    </ThemeProvider>,
  );
}

describe("InternRadar Milestone 1 UI flows", () => {
  it("renders search-first landing page, toggles light/dark theme, and opens/closes mobile menu with focus return", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({
        count: 1,
        page: 1,
        page_size: 6,
        next: null,
        previous: null,
        results: [SAMPLE_VACANCY_SUMMARY],
      }),
    );

    renderApp(["/"]);

    expect(
      screen.getByRole("heading", { level: 1, name: /find your first it opportunity/i }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Backend Python Intern")).toBeInTheDocument();

    // Theme toggle updates <meta name="color-scheme">
    const themeBtn = screen.getAllByRole("button", { name: /switch to dark theme/i })[0];
    fireEvent.click(themeBtn);
    expect(
      document.querySelector('meta[name="color-scheme"]')?.getAttribute("content"),
    ).toBe("dark");

    // Accessible mobile menu opens and returns focus to Menu trigger on Close
    const menuBtn = screen.getByRole("button", { name: "Open menu" });
    fireEvent.click(menuBtn);
    expect(menuBtn).toHaveAttribute("aria-expanded", "true");
    const closeBtn = screen.getByRole("button", { name: "Close menu" });
    fireEvent.click(closeBtn);
    expect(menuBtn).toHaveAttribute("aria-expanded", "false");
    expect(document.activeElement).toBe(menuBtn);
  });

  it("closes mobile menu on route navigation without stealing focus back to Open menu", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({
        count: 0,
        page: 1,
        page_size: 6,
        next: null,
        previous: null,
        results: [],
      }),
    );

    renderApp(["/"]);

    expect(await screen.findByText(/no published vacancies yet/i)).toBeInTheDocument();

    const dialog = document.getElementById("mobile-nav-drawer") as HTMLDialogElement;
    // Simulate native Chromium <dialog> showModal/close lifecycle, including focus restore on close.
    const menuBtn = screen.getByRole("button", { name: "Open menu" });
    dialog.showModal = () => {
      dialog.setAttribute("open", "");
    };
    dialog.close = () => {
      dialog.removeAttribute("open");
      menuBtn.focus();
      dialog.dispatchEvent(new Event("close"));
    };

    fireEvent.click(menuBtn);
    expect(menuBtn).toHaveAttribute("aria-expanded", "true");

    const employerLink = within(dialog).getByRole("link", { name: "For Employers" });
    fireEvent.click(employerLink);

    expect(
      await screen.findByRole("heading", { level: 1, name: /employer workspace/i }),
    ).toBeInTheDocument();
    expect(menuBtn).toHaveAttribute("aria-expanded", "false");
    expect(dialog.hasAttribute("open")).toBe(false);
    expect(document.activeElement).not.toBe(menuBtn);
  });

  it("handles vacancy search empty state (clear filters) and error state (retry retaining filters)", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({ count: 0, page: 1, page_size: 20, next: null, previous: null, results: [] }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          count: 1,
          page: 1,
          page_size: 20,
          next: null,
          previous: null,
          results: [SAMPLE_VACANCY_SUMMARY],
        }),
      );

    renderApp(["/vacancies?q=Nonexistent&work_format=on_site"]);

    expect(await screen.findByText(/no matching vacancies/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/keyword/i)).toHaveValue("Nonexistent");
    expect(screen.getByLabelText(/work format/i)).toHaveValue("on_site");

    // Clear filters triggers fresh unfiltered search
    const clearButtons = screen.getAllByRole("button", { name: /clear filters/i });
    fireEvent.click(clearButtons[clearButtons.length - 1]);

    expect(await screen.findByText("Backend Python Intern")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenLastCalledWith("/api/vacancies/", expect.anything());
  });

  it("retains search inputs and offers Retry when vacancy search fails", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new TypeError("Network offline"))
      .mockResolvedValueOnce(
        jsonResponse({
          count: 1,
          page: 1,
          page_size: 20,
          next: null,
          previous: null,
          results: [SAMPLE_VACANCY_SUMMARY],
        }),
      );

    renderApp(["/vacancies?q=Python"]);

    expect(await screen.findByRole("alert")).toHaveTextContent(/could not load search results/i);
    expect(screen.getByLabelText(/keyword/i)).toHaveValue("Python");

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Backend Python Intern")).toBeInTheDocument();
  });

  it("shows transparency notice, runs live fit assessment, and keeps apply available if AI fails", async () => {
    const candidateSession: SessionState = {
      authenticated: true,
      user: { id: 9, email: "alice@example.kz", role: "candidate" },
    };

    let matchCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/vacancies/11/") return jsonResponse(SAMPLE_VACANCY_DETAIL);
      // CV selection loads independently; this test exercises profile-skills mode.
      if (url === "/api/candidate/documents/") return jsonResponse([]);
      if (url === "/api/candidate/favorites/") return jsonResponse({ count: 0, results: [] });
      if (url === "/api/auth/csrf/") return jsonResponse({ csrfToken: `csrf-${matchCalls + 1}` });
      if (url === "/api/candidate/vacancies/11/match/") {
        matchCalls += 1;
        if (matchCalls === 1) {
          return jsonResponse({ detail: "Service unavailable." }, 503);
        }
        return jsonResponse({
          match_level: "moderate",
          matched_skills: ["Python"],
          skill_gaps: ["Django"],
          explanation: "Your listed skills match 1 of 2 requirements; 1 listed skill gaps remain.",
          source: "rule_based",
          notice: "This skills comparison is advisory and is not a hiring prediction.",
        });
      }
      return jsonResponse({ detail: "Not found" }, 404);
    });

    renderApp(["/vacancies/11"], candidateSession);

    expect(await screen.findByRole("heading", { level: 1, name: "Backend Python Intern" })).toBeInTheDocument();
    expect(screen.getByText(/what data is used/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /apply with cv/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /check my fit/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/fit assessment unavailable/i);
    // Vacancy details & Apply CTA remain accessible after AI error
    expect(screen.getByRole("link", { name: /apply with cv/i })).toBeInTheDocument();
    expect(screen.getByText(/work with django, postgresql/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText(/moderate skill overlap/i)).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: /matched skills/i })).getByText("Python"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: /gaps to review/i })).getByText("Django"),
    ).toBeInTheDocument();
    expect(matchCalls).toBe(2);
  });

  it("hydrates saved bookmark state on vacancy detail and surfaces retryable bookmark errors", async () => {
    const candidateSession: SessionState = {
      authenticated: true,
      user: { id: 9, email: "alice@example.kz", role: "candidate" },
    };

    let favGetCount = 0;
    let favDeleteCount = 0;
    let favPostCount = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/vacancies/11/") return jsonResponse(SAMPLE_VACANCY_DETAIL);
      if (url === "/api/candidate/documents/") return jsonResponse([]);
      if (url === "/api/candidate/favorites/" && (!init?.method || init.method === "GET")) {
        favGetCount += 1;
        if (favGetCount === 1) {
          return jsonResponse({ detail: "Favorites temporarily unavailable." }, 503);
        }
        return jsonResponse({
          count: 1,
          results: [{ created_at: "2026-12-10T10:00:00Z", vacancy: SAMPLE_VACANCY_SUMMARY }],
        });
      }
      if (url === "/api/auth/csrf/") return jsonResponse({ csrfToken: "csrf-fav" });
      if (url === "/api/candidate/favorites/11/" && init?.method === "DELETE") {
        favDeleteCount += 1;
        if (favDeleteCount === 1) {
          return jsonResponse({ detail: "Could not reach favorites service." }, 503);
        }
        return new Response(null, { status: 204 });
      }
      if (url === "/api/candidate/favorites/" && init?.method === "POST") {
        favPostCount += 1;
        if (favPostCount === 1) {
          return jsonResponse({ detail: "Save failed temporarily." }, 503);
        }
        return jsonResponse(
          { created_at: "2026-12-10T10:05:00Z", vacancy: SAMPLE_VACANCY_SUMMARY },
          201,
        );
      }
      return jsonResponse({ detail: "Not found" }, 404);
    });

    renderApp(["/vacancies/11"], candidateSession);

    expect(
      await screen.findByRole("heading", { level: 1, name: "Backend Python Intern" }),
    ).toBeInTheDocument();
    // Initial hydration error is visible and non-blocking with Retry
    expect(await screen.findByRole("alert")).toHaveTextContent(/favorites temporarily unavailable/i);
    expect(screen.getByRole("link", { name: /apply with cv/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    const savedBtn = await screen.findByRole("button", { name: /saved: backend python intern/i });
    expect(savedBtn).toHaveAttribute("aria-pressed", "true");

    // Remove failure surfaces alert + Retry and succeeds on retry
    fireEvent.click(savedBtn);
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not reach favorites service/i);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    const saveBtn = await screen.findByRole("button", { name: /save: backend python intern/i });
    expect(saveBtn).toHaveAttribute("aria-pressed", "false");

    // Re-save failure surfaces alert + Retry and succeeds on retry
    fireEvent.click(saveBtn);
    expect(await screen.findByRole("alert")).toHaveTextContent(/save failed temporarily/i);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /saved: backend python intern/i }),
      ).toHaveAttribute("aria-pressed", "true");
    });
  });

  it("preserves sign-in input on error and supports Show/Hide password toggle", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-auth" }))
      .mockResolvedValueOnce(jsonResponse({ detail: "Invalid email or password." }, 400));

    renderApp(["/auth/sign-in"]);

    const emailInput = await screen.findByLabelText(/email address/i);
    const passwordInput = screen.getByLabelText(/^password/i);
    const toggleBtn = screen.getByRole("button", { name: /show password/i });

    fireEvent.change(emailInput, { target: { value: "student@example.kz" } });
    fireEvent.change(passwordInput, { target: { value: "wrongpass" } });

    expect(passwordInput).toHaveAttribute("type", "password");
    fireEvent.click(toggleBtn);
    expect(passwordInput).toHaveAttribute("type", "text");
    expect(toggleBtn).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/invalid email or password/i);
    });
    // Preserves entered email on failure
    expect(emailInput).toHaveValue("student@example.kz");
  });

  it("shows clearly labeled illustrative fit preview for guests without fabricated scores or duplicate CTAs", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse(SAMPLE_VACANCY_DETAIL));

    renderApp(["/vacancies/11"]);

    expect(
      await screen.findByRole("heading", { level: 1, name: "Backend Python Intern" }),
    ).toBeInTheDocument();
    const fitPanel = screen.getByRole("complementary", { name: /fit assessment/i });
    expect(within(fitPanel).getByText(/illustrative preview/i)).toBeInTheDocument();
    expect(within(fitPanel).getByText(/not your personal score/i)).toBeInTheDocument();
    expect(within(fitPanel).queryByRole("link", { name: /create account/i })).not.toBeInTheDocument();
    expect(
      within(fitPanel).getByRole("link", { name: /sign in to assess your fit/i }),
    ).toBeInTheDocument();
  });

  it("shows skeleton loading state and recovers via Retry when landing vacancies API fails", async () => {
    let rejectFirst!: (reason?: unknown) => void;
    const pendingFirst = new Promise<Response>((_, reject) => {
      rejectFirst = reject;
    });

    vi.spyOn(globalThis, "fetch")
      .mockReturnValueOnce(pendingFirst)
      .mockResolvedValueOnce(
        jsonResponse({
          count: 1,
          page: 1,
          page_size: 6,
          next: null,
          previous: null,
          results: [{ ...SAMPLE_VACANCY_SUMMARY, required_skills: ["Python", "SQL", "Git", "Docker", "Linux"] }],
        }),
      );

    renderApp(["/"]);

    // Skeleton loading state visible while initial fetch is pending
    expect(screen.getByRole("progressbar", { name: /loading published vacancies/i })).toBeInTheDocument();

    rejectFirst(new TypeError("Offline"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not load opportunities/i);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Backend Python Intern")).toBeInTheDocument();
    // Optional skill preview renders up to 4 skills + "+1" overflow when present in payload
    const skillPreview = screen.getByRole("list", { name: /required skills preview/i });
    expect(within(skillPreview).getByText("Python")).toBeInTheDocument();
    expect(within(skillPreview).getByText("+1")).toBeInTheDocument();
  });

  it.each([undefined, "javascript:alert(1)"])("withholds apply when the ATS URL is %s", async (source_url) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ ...SAMPLE_VACANCY_DETAIL, source_type: "ats", source_url }),
    );
    renderApp(["/vacancies/11"]);
    expect(await screen.findByText(/original listing link is unavailable/i)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /apply|open original listing/i })).toBeNull();
  });

  it("disables apply and displays demo-only notice on synthetic demo vacancies while keeping fit assessment", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ ...SAMPLE_VACANCY_DETAIL, is_demo: true }),
    );
    renderApp(["/vacancies/11"]);

    expect(await screen.findByText("Demo data")).toBeInTheDocument();
    expect(screen.getByText(/demo vacancy — assessment only/i)).toBeInTheDocument();
    const applyButton = screen.getByRole("button", { name: /apply disabled \(demo\)/i });
    expect(applyButton).toBeDisabled();
    expect(screen.queryByRole("link", { name: /apply with cv|sign in to apply/i })).toBeNull();
    expect(screen.getByRole("complementary", { name: /fit assessment/i })).toBeInTheDocument();
  });
  it("handles vacancy detail loading, 404 not found, API error with Retry, and ATS external source notice", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ detail: "Not found." }, 404));

    const { unmount } = renderApp(["/vacancies/9999"]);
    expect(await screen.findByRole("heading", { level: 1, name: /vacancy unavailable/i })).toBeInTheDocument();
    unmount();

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ detail: "Temporary error." }, 500))
      .mockResolvedValueOnce(
        jsonResponse({
          ...SAMPLE_VACANCY_DETAIL,
          source_type: "ats",
          source_name: "Greenhouse",
          source_url: "https://boards.example.kz/job/11",
          application_delivery_verified: false,
        }),
      );

    renderApp(["/vacancies/11"]);
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not load vacancy/i);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText(/external source listing/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open original listing/i })).toHaveAttribute(
      "href",
      "https://boards.example.kz/job/11",
    );
  });

  it("loads company profile, handles 404, and recovers on API error", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ detail: "Server error." }, 502))
      .mockResolvedValueOnce(jsonResponse(SAMPLE_VACANCY_DETAIL.company));

    renderApp(["/companies/4"]);
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not load company profile/i);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Steppe Tech" })).toBeInTheDocument();
    expect(screen.getByText("Approved company")).toBeInTheDocument();
    expect(screen.queryByText("Verified employer")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open roles at steppe tech/i })).toBeInTheDocument();
  });

  it("supports active filter chip removal, mobile filter toggle, and pagination on search page", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({
          count: 25,
          page: 1,
          page_size: 20,
          next: 2,
          previous: null,
          results: [SAMPLE_VACANCY_SUMMARY],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          count: 25,
          page: 2,
          page_size: 20,
          next: null,
          previous: 1,
          results: [{ ...SAMPLE_VACANCY_SUMMARY, id: 12, title: "Frontend React Intern" }],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          count: 1,
          page: 1,
          page_size: 20,
          next: null,
          previous: null,
          results: [SAMPLE_VACANCY_SUMMARY],
        }),
      );

    renderApp(["/vacancies?work_format=on_site"]);

    expect(await screen.findByText("Backend Python Intern")).toBeInTheDocument();
    expect(screen.getByText(/page 1 of 2/i)).toBeInTheDocument();

    const filterToggle = screen.getByRole("button", { name: /filters \(1\)/i });
    expect(filterToggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(filterToggle);
    expect(filterToggle).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Frontend React Intern")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /remove on-site filter/i }));
    expect(await screen.findByText("Backend Python Intern")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenLastCalledWith("/api/vacancies/", expect.anything());
  });

  it("completes registration, email verification, password reset, and 404 route flows", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-reg" }))
      .mockResolvedValueOnce(
        jsonResponse(
          { detail: "If this email address can be registered, check your inbox for next steps." },
          202,
        ),
      )
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-resend" }))
      .mockResolvedValueOnce(
        jsonResponse({ detail: "If the account can be verified, a verification email has been queued." }),
      );

    const r1 = renderApp(["/auth/register?role=employer"]);
    fireEvent.change(await screen.findByLabelText(/email address/i), {
      target: { value: "new@example.kz" },
    });
    fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: "StrongPass123!" } });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText(/check your email for next steps/i)).toBeInTheDocument();
    expect(screen.getByText("new@example.kz").closest("p")).toHaveTextContent(
      /can be registered, a verification email has been queued/i,
    );
    fireEvent.click(screen.getByRole("button", { name: /resend verification email/i }));
    expect(
      await screen.findByText(/if the account can be verified, a verification email has been queued/i),
    ).toBeInTheDocument();
    r1.unmount();

    // Registration 503 surfaces an alert and does not show the verification-queued success notice
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-503" }))
      .mockResolvedValueOnce(
        jsonResponse(
          { detail: "Email verification delivery is temporarily unavailable. Please try again later." },
          503,
        ),
      );
    const r503 = renderApp(["/auth/register"]);
    fireEvent.change(await screen.findByLabelText(/email address/i), {
      target: { value: "blocked@example.kz" },
    });
    fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: "StrongPass123!" } });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /email verification delivery is temporarily unavailable/i,
    );
    expect(screen.queryByText(/check your email for next steps/i)).not.toBeInTheDocument();
    r503.unmount();

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-ver" }))
      .mockResolvedValueOnce(jsonResponse({ detail: "Email verified." }));
    const r2 = renderApp(["/auth/verify-email?token=abc123"]);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm email" }));
    expect(await screen.findByText("Email verified.")).toBeInTheDocument();
    r2.unmount();

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-rst" }))
      .mockResolvedValueOnce(jsonResponse({ detail: "Recovery link sent." }));
    const r3 = renderApp(["/auth/reset-password"]);
    fireEvent.change(await screen.findByLabelText(/email address/i), {
      target: { value: "new@example.kz" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send recovery email" }));
    expect(await screen.findByText("Recovery link sent.")).toBeInTheDocument();
    r3.unmount();

    renderApp(["/does-not-exist"]);
    expect(screen.getByRole("heading", { level: 1, name: /page not found/i })).toBeInTheDocument();
  });

  it("holds a stable auth placeholder during session hydration without flashing guest auth actions (#144)", async () => {
    let resolveMe!: (response: Response) => void;
    const pendingMe = new Promise<Response>((resolve) => {
      resolveMe = resolve;
    });

    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url === "/api/auth/me/") return pendingMe;
      if (url.startsWith("/api/vacancies/")) {
        return Promise.resolve(
          jsonResponse({
            count: 1,
            page: 1,
            page_size: 6,
            next: null,
            previous: null,
            results: [SAMPLE_VACANCY_SUMMARY],
          }),
        );
      }
      return Promise.resolve(jsonResponse({ detail: "Not found" }, 404));
    });

    const { container } = render(
      <ThemeProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={["/"]}>
            <AppRoutes />
          </MemoryRouter>
        </AuthProvider>
      </ThemeProvider>,
    );

    const header = container.querySelector<HTMLElement>("header.site-header")!;
    const footer = container.querySelector<HTMLElement>("footer.site-footer")!;
    expect(header.querySelector(".header-auth-placeholder")).toBeInTheDocument();
    expect(within(header).queryByRole("link", { name: /^sign in$/i })).not.toBeInTheDocument();
    expect(within(footer).queryByRole("link", { name: /^sign in$/i })).not.toBeInTheDocument();

    resolveMe(
      jsonResponse({
        authenticated: true,
        user: { id: 9, email: "candidate0@load.internradar.test", role: "candidate" },
      }),
    );

    expect(
      (await within(header).findAllByRole("button", { name: /sign out/i })).length,
    ).toBeGreaterThan(0);
    expect(header.querySelector(".header-auth-placeholder")).not.toBeInTheDocument();
    expect(header.querySelector(".user-pill")).toHaveTextContent(
      "candidate0@load.internradar.test",
    );
    expect(
      within(header).getAllByRole("link", { name: /my applications/i }).length,
    ).toBeGreaterThan(0);
  });
});
