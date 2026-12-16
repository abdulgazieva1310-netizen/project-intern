import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "../context/AuthContext.tsx";
import type {
  FitAssessmentResult,
  PublicVacancyDetail,
  SessionState,
} from "../services/apiTypes.ts";
import { computeFitSummary, FitAssessmentPanel } from "./FitAssessmentPanel.tsx";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const PDF_MIME = "application/pdf";
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const VACANCY: PublicVacancyDetail = {
  id: 11,
  company_id: 4,
  title: "Backend Python Intern",
  description: "Required: Python, Django, SQL. Nice to have: Docker.",
  required_skills: ["Python", "Django", "SQL"],
  opportunity_type: "internship",
  experience_required: false,
  salary_min: "200000.00",
  salary_max: "300000.00",
  salary_currency: "KZT",
  city: "Almaty",
  country: "Kazakhstan",
  work_format: "on_site",
  employment_type: "full_time",
  application_deadline: "2027-01-15",
  english_requirement: "intermediate",
  position_count: 2,
  company: {
    id: 4,
    name: "Steppe Tech",
    description: "Product engineering company.",
    website: "https://steppe.example.kz",
    size: "51-200",
    headquarters_city: "Almaty",
    headquarters_country: "Kazakhstan",
    locations: [],
  },
};

const CANDIDATE_A: SessionState = {
  authenticated: true,
  user: { id: 9, email: "cand-a@example.kz", role: "candidate" },
};

const CANDIDATE_B: SessionState = {
  authenticated: true,
  user: { id: 10, email: "cand-b@example.kz", role: "candidate" },
};

const GUEST: SessionState = { authenticated: false, user: null };

function renderPanel(session: SessionState, vacancy: PublicVacancyDetail = VACANCY) {
  return render(
    <AuthProvider initialSession={session}>
      <MemoryRouter>
        <FitAssessmentPanel vacancy={vacancy} />
      </MemoryRouter>
    </AuthProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("computeFitSummary", () => {
  it("counts uncertain evidence items in the denominator instead of inflating percentages", () => {
    const result: FitAssessmentResult = {
      match_level: "developing",
      matched_skills: ["Python"],
      skill_gaps: [],
      explanation: "CV evidence supports 1 of 3 structured skill requirements.",
      source: "rule_based",
      notice: "Advisory.",
      assessment_mode: "cv_evidence",
      assessment_status: "provider_fallback",
      evidence_items: [
        {
          requirement: "Python",
          priority: "mandatory",
          status: "matched",
          cv_evidence: "Python",
          vacancy_evidence: "Required skill: Python",
          note: "Exact text overlap found.",
        },
        {
          requirement: "Django",
          priority: "mandatory",
          status: "uncertain",
          cv_evidence: "No experience with Django",
          vacancy_evidence: "Required skill: Django",
          note: "Negative context.",
        },
        {
          requirement: "SQL",
          priority: "mandatory",
          status: "uncertain",
          cv_evidence: "No SQL exposure",
          vacancy_evidence: "Required skill: SQL",
          note: "Negative context.",
        },
      ],
    };

    expect(computeFitSummary(result)).toEqual({
      isCvEvidence: true,
      isInsufficientEvidence: false,
      matchedCount: 1,
      gapCount: 0,
      uncertainCount: 2,
      totalCount: 3,
      percent: 33,
      uncertainRequirements: ["Django", "SQL"],
    });
  });

  it("withholds percentage and score ratio when assessment_status is insufficient_evidence", () => {
    const result: FitAssessmentResult = {
      match_level: "insufficient_data",
      matched_skills: [],
      skill_gaps: [],
      explanation: "CV text could not be extracted.",
      source: "rule_based",
      notice: "Advisory.",
      assessment_mode: "cv_evidence",
      assessment_status: "insufficient_evidence",
      evidence_items: [
        {
          requirement: "Python",
          priority: "mandatory",
          status: "uncertain",
          cv_evidence: null,
          vacancy_evidence: "Required skill: Python",
          note: "CV text could not be extracted.",
        },
      ],
    };

    expect(computeFitSummary(result)).toEqual({
      isCvEvidence: true,
      isInsufficientEvidence: true,
      matchedCount: 0,
      gapCount: 0,
      uncertainCount: 1,
      totalCount: 0,
      percent: null,
      uncertainRequirements: ["Python"],
    });
  });
});

describe("FitAssessmentPanel (#78 audit integration)", () => {
  it("shows CV loading and then links to the profile vault when no supported CV is available", async () => {
    let finishDocuments!: (response: Response) => void;
    const documents = new Promise<Response>((resolve) => {
      finishDocuments = resolve;
    });
    vi.spyOn(globalThis, "fetch").mockReturnValue(documents);
    renderPanel(CANDIDATE_A);

    const select = screen.getByRole("combobox", { name: /cv for this assessment/i });
    expect(select).toHaveAttribute("aria-busy", "true");
    expect(select).toBeDisabled();
    expect(screen.getByRole("button", { name: /check my fit/i })).toBeEnabled();

    finishDocuments(jsonResponse([]));
    const profile = await screen.findByRole("link", { name: /candidate profile/i });
    expect(profile).toHaveAttribute("href", "/candidate/profile");
    expect(select).not.toHaveAttribute("aria-busy");
    expect(select).toBeDisabled();
  });

  it("enforces per-request consent, resets consent after completion, and keeps CV selection usable across multiple CVs and modes", async () => {
    const matchBodies: unknown[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/candidate/documents/") {
        return jsonResponse([
          { id: 101, filename: "backend-cv.pdf", content_type: PDF_MIME, size: 2048 },
          { id: 102, filename: "updated-cv.docx", content_type: DOCX_MIME, size: 4096 },
          { id: 103, filename: "notes.txt", content_type: "text/plain", size: 512 },
        ]);
      }
      if (url === "/api/auth/csrf/") return jsonResponse({ csrfToken: "csrf-1" });
      if (url === "/api/candidate/vacancies/11/match/") {
        const parsed = JSON.parse(String(init?.body ?? "{}"));
        matchBodies.push(parsed);
        if (parsed.cv_document_id === 101) {
          return jsonResponse({
            match_level: "developing",
            matched_skills: ["Python"],
            skill_gaps: [],
            explanation: "CV evidence supports 1 of 3 structured skill requirements.",
            source: "rule_based",
            notice: "Advisory evidence summary only.",
            assessment_mode: "cv_evidence",
            assessment_status: "provider_fallback",
            evidence_items: [
              {
                requirement: "Python",
                priority: "mandatory",
                status: "matched",
                cv_evidence: "Built APIs in Python",
                vacancy_evidence: "Required skill: Python",
                note: "Exact text overlap found.",
              },
              {
                requirement: "Django",
                priority: "mandatory",
                status: "uncertain",
                cv_evidence: "No Django in production",
                vacancy_evidence: "Required skill: Django",
                note: "Negative or unclear context.",
              },
              {
                requirement: "SQL",
                priority: "mandatory",
                status: "uncertain",
                cv_evidence: "Learning SQL basics",
                vacancy_evidence: "Required skill: SQL",
                note: "Unclear context.",
              },
            ],
            uncertainty_notes: ["Obvious contact details were redacted locally."],
          });
        }
        return jsonResponse({
          match_level: "moderate",
          matched_skills: ["Python", "SQL"],
          skill_gaps: ["Django"],
          explanation: "Your listed skills match 2 of 3 requirements.",
          source: "rule_based",
          assessment_mode: "profile_skills",
          notice: "This skills comparison is advisory.",
        });
      }
      return jsonResponse({ detail: "Not found" }, 404);
    });

    renderPanel(CANDIDATE_A);

    const select = (await screen.findByLabelText(/cv for this assessment/i)) as HTMLSelectElement;
    // Only PDF and DOCX are listed; non-CV text/plain is filtered out.
    await waitFor(() => {
      expect(select.options).toHaveLength(3); // placeholder + 2 supported CVs
    });
    expect(select).toHaveClass("select");
    // Multiple CVs require explicit selection (no silent default pick).
    expect(select.value).toBe("");

    const consentCheckbox = screen.getByLabelText(
      /i consent to analyze the selected cv for this request/i,
    ) as HTMLInputElement;
    expect(consentCheckbox).toBeDisabled();
    expect(consentCheckbox.checked).toBe(false);
    expect(consentCheckbox).toHaveAttribute("aria-describedby");

    const assessCvBtn = screen.getByRole("button", { name: /assess selected cv/i });
    expect(assessCvBtn).toBeDisabled();
    expect(assessCvBtn).toHaveAccessibleDescription(/confirm consent for each assessment/i);

    // Select first CV -> consent enables, button still disabled until checked.
    fireEvent.change(select, { target: { value: "101" } });
    expect(consentCheckbox).not.toBeDisabled();
    expect(assessCvBtn).toBeDisabled();

    fireEvent.click(consentCheckbox);
    expect(consentCheckbox.checked).toBe(true);
    expect(assessCvBtn).not.toBeDisabled();

    // Switching CV resets consent back to false.
    fireEvent.change(select, { target: { value: "102" } });
    expect(consentCheckbox.checked).toBe(false);
    expect(assessCvBtn).toBeDisabled();

    // Select CV 101 and confirm consent to run CV assessment.
    fireEvent.change(select, { target: { value: "101" } });
    fireEvent.click(consentCheckbox);
    fireEvent.click(assessCvBtn);

    // Accurate evidence-based scoring: 1/3 (33%) NOT 1/1 (100%) when 2 items are uncertain.
    expect(await screen.findByText(/ai evidence review unavailable/i)).toBeInTheDocument();
    expect(screen.getByText(/33% supported/i)).toBeInTheDocument();
    expect(screen.getByText(/1 matched · 0 gaps · 2 uncertain/i)).toBeInTheDocument();
    expect(screen.getByText("CV: backend-cv.pdf")).toBeInTheDocument();
    expect(
      screen.getByText(/no confirmed skill gaps—review uncertain requirements below manually/i),
    ).toBeInTheDocument();

    const uncertainList = screen.getByRole("list", { name: /uncertain requirements/i });
    expect(within(uncertainList).getByText("Django")).toBeInTheDocument();
    expect(within(uncertainList).getByText("SQL")).toBeInTheDocument();

    const evidenceList = screen.getByRole("list", { name: /requirement evidence/i });
    expect(within(evidenceList).getByText("Built APIs in Python")).toBeInTheDocument();
    expect(within(evidenceList).getAllByText("Priority: Mandatory")).toHaveLength(3);

    // Strict per-request consent: consent resets to false after completion and no Re-run bypasses it.
    expect(consentCheckbox.checked).toBe(false);
    expect(screen.getByRole("button", { name: /assess selected cv/i })).toBeDisabled();
    expect(screen.queryByRole("button", { name: /^re-run$/i })).not.toBeInTheDocument();

    // Candidate can switch to profile-skills comparison without reloading.
    fireEvent.click(screen.getByRole("button", { name: /check my fit/i }));
    expect(await screen.findByText(/moderate skill overlap/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^re-run$/i })).toBeInTheDocument();
    expect(screen.getByText(/rule-based profile-skills comparison/i)).toBeInTheDocument();

    expect(matchBodies).toEqual([{ cv_document_id: 101, consent: true }, {}]);
  });

  it("renders insufficient_evidence without misleading 0% progress or profile-skills empty copy", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/candidate/documents/") {
        return jsonResponse([
          { id: 201, filename: "scanned-image.pdf", content_type: PDF_MIME, size: 1024 },
        ]);
      }
      if (url === "/api/auth/csrf/") return jsonResponse({ csrfToken: "csrf-2" });
      if (url === "/api/candidate/vacancies/11/match/") {
        return jsonResponse({
          match_level: "insufficient_data",
          matched_skills: [],
          skill_gaps: [],
          explanation: "CV text could not be extracted; no conclusions were made.",
          source: "rule_based",
          notice: "Advisory.",
          assessment_mode: "cv_evidence",
          assessment_status: "insufficient_evidence",
          evidence_items: [
            {
              requirement: "Python",
              priority: "mandatory",
              status: "uncertain",
              cv_evidence: null,
              vacancy_evidence: "Required skill: Python",
              note: "CV text could not be extracted; no conclusion was made.",
            },
          ],
          uncertainty_notes: ["CV text could not be extracted (no_extractable_text)."],
        });
      }
      return jsonResponse({ detail: "Not found" }, 404);
    });

    renderPanel(CANDIDATE_A);

    // Single supported CV is auto-selected, but consent remains unchecked.
    const select = (await screen.findByLabelText(/cv for this assessment/i)) as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe("201"));

    const consentCheckbox = screen.getByLabelText(
      /i consent to analyze the selected cv for this request/i,
    );
    fireEvent.click(consentCheckbox);
    fireEvent.click(screen.getByRole("button", { name: /assess selected cv/i }));

    expect(await screen.findByText("Insufficient evidence")).toBeInTheDocument();
    expect(screen.queryByText(/0% supported|0% overlap/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/from your current profile skills/i)).not.toBeInTheDocument();
    expect(
      screen.getByText(/insufficient evidence to mark any skills as matched/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/no confirmed skill gaps—review uncertain requirements below manually/i),
    ).toBeInTheDocument();
  });

  it("isolates candidate sessions and aborts in-flight CV requests on sign-out or account switch", async () => {
    let resolveInFlight!: (res: Response) => void;
    let capturedSignal: AbortSignal | undefined;
    let updateSession!: (next: SessionState) => void;

    function SessionBridge() {
      const { setSession } = useAuth();
      updateSession = setSession;
      return null;
    }

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/candidate/documents/") {
        return jsonResponse([
          { id: 301, filename: "private-cand-a.pdf", content_type: PDF_MIME, size: 1500 },
        ]);
      }
      if (url === "/api/auth/csrf/") return jsonResponse({ csrfToken: "csrf-iso" });
      if (url === "/api/candidate/vacancies/11/match/") {
        capturedSignal = init?.signal ?? undefined;
        return new Promise<Response>((resolve) => {
          resolveInFlight = resolve;
        });
      }
      return jsonResponse({ detail: "Not found" }, 404);
    });

    render(
      <AuthProvider initialSession={CANDIDATE_A}>
        <MemoryRouter>
          <SessionBridge />
          <FitAssessmentPanel vacancy={VACANCY} />
        </MemoryRouter>
      </AuthProvider>,
    );

    const select = (await screen.findByLabelText(/cv for this assessment/i)) as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe("301"));

    fireEvent.click(
      screen.getByLabelText(/i consent to analyze the selected cv for this request/i),
    );
    fireEvent.click(screen.getByRole("button", { name: /assess selected cv/i }));

    await waitFor(() => {
      expect(screen.getByRole("progressbar", { name: /analyzing fit/i })).toBeInTheDocument();
    });
    expect(capturedSignal?.aborted).toBe(false);

    // Candidate A signs out while request is still in flight.
    act(() => {
      updateSession(GUEST);
    });

    expect(capturedSignal?.aborted).toBe(true);
    expect(screen.getByText(/illustrative preview/i)).toBeInTheDocument();

    // Late resolution of Candidate A's aborted request must never leak onto guest view.
    resolveInFlight(
      jsonResponse({
        match_level: "strong",
        matched_skills: ["Python", "Django", "SQL"],
        skill_gaps: [],
        explanation: "Candidate A private secret evidence.",
        source: "ai",
        notice: "Advisory.",
        assessment_mode: "cv_evidence",
        assessment_status: "complete",
        evidence_items: [
          {
            requirement: "Python",
            priority: "mandatory",
            status: "matched",
            cv_evidence: "Secret Candidate A excerpt",
            vacancy_evidence: "Required skill: Python",
            note: "Supported.",
          },
        ],
      }),
    );

    await waitFor(() => {
      expect(screen.queryByText(/secret candidate a excerpt/i)).not.toBeInTheDocument();
      expect(screen.getByText(/illustrative preview/i)).toBeInTheDocument();
    });

    // Switching directly from Candidate A (with loaded result) to Candidate B clears result & consent.
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/candidate/documents/") {
        return jsonResponse([
          { id: 401, filename: "cand-b.pdf", content_type: PDF_MIME, size: 1200 },
        ]);
      }
      if (url === "/api/auth/csrf/") return jsonResponse({ csrfToken: "csrf-b" });
      if (url === "/api/candidate/vacancies/11/match/") {
        return jsonResponse({
          match_level: "strong",
          matched_skills: ["Python"],
          skill_gaps: [],
          explanation: "Candidate A completed assessment.",
          source: "rule_based",
          notice: "Advisory.",
          assessment_mode: "cv_evidence",
          assessment_status: "provider_fallback",
          evidence_items: [
            {
              requirement: "Python",
              priority: "mandatory",
              status: "matched",
              cv_evidence: "Candidate A private text",
              vacancy_evidence: "Required skill: Python",
              note: "Exact match.",
            },
          ],
        });
      }
      return jsonResponse({ detail: "Not found" }, 404);
    });

    act(() => {
      updateSession(CANDIDATE_A);
    });
    await waitFor(() =>
      expect(
        (screen.getByLabelText(/cv for this assessment/i) as HTMLSelectElement).value,
      ).toBe("401"),
    );
    fireEvent.click(
      screen.getByLabelText(/i consent to analyze the selected cv for this request/i),
    );
    fireEvent.click(screen.getByRole("button", { name: /assess selected cv/i }));
    expect(await screen.findByText("Candidate A private text")).toBeInTheDocument();

    act(() => {
      updateSession(CANDIDATE_B);
    });
    expect(screen.queryByText("Candidate A private text")).not.toBeInTheDocument();
  });

  it("recovers from CV list load error, CV match 503 error, and blocks double-submit & unconsented retry", async () => {
    let docCalls = 0;
    let matchCalls = 0;
    let releaseSecondMatch!: () => void;
    const secondMatchGate = new Promise<void>((resolve) => {
      releaseSecondMatch = resolve;
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/candidate/documents/") {
        docCalls += 1;
        if (docCalls === 1) {
          return jsonResponse({ detail: "CV vault temporarily unavailable." }, 503);
        }
        return jsonResponse([
          { id: 501, filename: "recovered-cv.pdf", content_type: PDF_MIME, size: 1024 },
        ]);
      }
      if (url === "/api/auth/csrf/") return jsonResponse({ csrfToken: `csrf-${matchCalls + 1}` });
      if (url === "/api/candidate/vacancies/11/match/") {
        matchCalls += 1;
        if (matchCalls === 1) {
          return jsonResponse({ detail: "CV storage is unavailable." }, 503);
        }
        await secondMatchGate;
        return jsonResponse({
          match_level: "moderate",
          matched_skills: ["Python"],
          skill_gaps: ["Django", "SQL"],
          explanation: "CV evidence supports 1 of 3 structured skill requirements.",
          source: "rule_based",
          notice: "Advisory.",
          assessment_mode: "cv_evidence",
          assessment_status: "provider_fallback",
          evidence_items: [
            {
              requirement: "Python",
              priority: "mandatory",
              status: "matched",
              cv_evidence: "Python scripts",
              vacancy_evidence: "Required skill: Python",
              note: "Supported.",
            },
            {
              requirement: "Django",
              priority: "mandatory",
              status: "gap",
              cv_evidence: null,
              vacancy_evidence: "Required skill: Django",
              note: "Not found.",
            },
            {
              requirement: "SQL",
              priority: "mandatory",
              status: "gap",
              cv_evidence: null,
              vacancy_evidence: "Required skill: SQL",
              note: "Not found.",
            },
          ],
        });
      }
      return jsonResponse({ detail: "Not found" }, 404);
    });

    renderPanel(CANDIDATE_A);

    // CV list load failure surfaces a Retry loading CVs button while profile-only remains usable.
    expect(await screen.findByRole("alert")).toHaveTextContent(/cv vault temporarily unavailable/i);
    expect(screen.getByRole("button", { name: /check my fit/i })).not.toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /retry loading cvs/i }));
    const select = (await screen.findByLabelText(/cv for this assessment/i)) as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe("501"));

    // Consent + rapid double-click on Assess selected CV only sends one request.
    const consentCheckbox = screen.getByLabelText(
      /i consent to analyze the selected cv for this request/i,
    );
    fireEvent.click(consentCheckbox);
    const assessBtn = screen.getByRole("button", { name: /assess selected cv/i });
    fireEvent.click(assessBtn);
    fireEvent.click(assessBtn);

    expect(await screen.findByRole("alert")).toHaveTextContent(/cv storage is unavailable/i);
    expect(matchCalls).toBe(1);

    // Failed requests also consume consent. Retry requires an explicit new confirmation.
    expect(consentCheckbox).not.toBeChecked();
    expect(assessBtn).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();

    // Re-checking consent and retrying succeeds; repeated clicks are guarded while in flight.
    fireEvent.click(consentCheckbox);
    const retry = screen.getByRole("button", { name: "Retry" });
    fireEvent.click(retry);
    fireEvent.click(retry);
    await waitFor(() => {
      expect(screen.getByRole("progressbar", { name: /analyzing fit/i })).toBeInTheDocument();
    });
    expect(matchCalls).toBe(2);

    releaseSecondMatch();
    expect(await screen.findByText("Python scripts")).toBeInTheDocument();
    expect(screen.getByText(/33% supported/i)).toBeInTheDocument();
  });

  it("clears a prior result and refreshes the vault when its CV becomes unavailable", async () => {
    let docCalls = 0;
    let matchCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/candidate/documents/") {
        docCalls += 1;
        return jsonResponse(
          docCalls === 1
            ? [{ id: 601, filename: "deleted-elsewhere.pdf", content_type: PDF_MIME, size: 1024 }]
            : [],
        );
      }
      if (url === "/api/auth/csrf/") return jsonResponse({ csrfToken: "csrf-404" });
      if (url === "/api/candidate/vacancies/11/match/") {
        matchCalls += 1;
        if (matchCalls === 1) {
          return jsonResponse({
            assessment_mode: "cv_evidence",
            assessment_status: "complete",
            match_level: "strong",
            matched_skills: ["Python"],
            skill_gaps: [],
            explanation: "Evidence from the previous CV assessment.",
            source: "ai",
            notice: "Advisory.",
          });
        }
        return jsonResponse({ detail: "Not found." }, 404);
      }
      return jsonResponse({ detail: "Not found" }, 404);
    });

    renderPanel(CANDIDATE_A);

    const select = (await screen.findByLabelText(/cv for this assessment/i)) as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe("601"));

    const consent = screen.getByLabelText(/i consent to analyze the selected cv for this request/i);
    const assess = screen.getByRole("button", { name: /assess selected cv/i });
    fireEvent.click(consent);
    fireEvent.click(assess);
    expect(await screen.findByText("CV: deleted-elsewhere.pdf")).toBeInTheDocument();

    fireEvent.click(consent);
    fireEvent.click(assess);
    expect(await screen.findByRole("alert")).toHaveTextContent(/selected cv is unavailable/i);
    await waitFor(() => expect(docCalls).toBe(2));
    expect(select.value).toBe("");
    expect(consent).not.toBeChecked();
    expect(assess).toBeDisabled();
    expect(screen.queryByText(/previous cv assessment/i)).not.toBeInTheDocument();
    expect(screen.queryByText("CV: deleted-elsewhere.pdf")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /candidate profile/i })).toHaveAttribute(
      "href",
      "/candidate/profile",
    );
  });
});
