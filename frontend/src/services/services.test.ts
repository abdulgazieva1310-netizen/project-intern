import { describe, expect, it, vi } from "vitest";
import { formatDateTimeLocal } from "./candidateService.ts";
import { registerAccount, signInAccount, signOutAccount } from "./authService.ts";
import { ApiError } from "./httpClient.ts";
import { evaluateVacancyMatch } from "./matchingService.ts";
import {
  formatNotificationDescription,
  formatNotificationTitle,
  loadNotifications,
  notificationActionTarget,
  setNotificationReadState,
} from "./notificationService.ts";
import {
  APPLICATION_STATUS_VALUES,
  ASSESSMENT_MODE_VALUES,
  ASSESSMENT_STATUS_VALUES,
  COMPANY_APPROVAL_STATUS_VALUES,
  COMPANY_VERIFICATION_STATUS_VALUES,
  ENGLISH_REQUIREMENT_VALUES,
  EVIDENCE_ITEM_STATUS_VALUES,
  INTERVIEW_RESPONSE_STATUS_VALUES,
  MATCH_LEVEL_VALUES,
  MATCH_SOURCE_VALUES,
  NOTIFICATION_EVENT_TYPE_VALUES,
  OPENAPI_CONTRACT_VERSION,
  REQUIREMENT_PRIORITY_VALUES,
  VACANCY_STATUS_VALUES,
  WORK_FORMAT_VALUES,
} from "./openapi.generated.ts";
import type {
  CandidateVacancyMatchRequest,
  CandidateVacancyMatchResponse,
  OpenApiPathMethods,
} from "./openapi.generated.ts";
import {
  buildPublicVacancySearchParams,
  formatDeadlineDate,
  formatSalary,
  formatWorkFormat,
  loadPublicVacancies,
  safeExternalHttpUrl,
} from "./vacancyService.ts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("OpenAPI generated contract & service layer", () => {
  it("exports reconciled OpenAPI 3.1 enums and complete frontend route methods", () => {
    expect(OPENAPI_CONTRACT_VERSION).toBe("3.1.0");
    expect(WORK_FORMAT_VALUES).toEqual(["remote", "hybrid", "on_site"]);
    expect(ENGLISH_REQUIREMENT_VALUES).toEqual(["none", "basic", "intermediate", "advanced", "fluent"]);
    expect(APPLICATION_STATUS_VALUES).toEqual([
      "applied",
      "under_review",
      "interview",
      "rejected",
      "accepted",
    ]);
    expect(VACANCY_STATUS_VALUES).toContain("closed");
    expect(COMPANY_VERIFICATION_STATUS_VALUES).toEqual([
      "unverified",
      "pending",
      "verified",
      "rejected",
    ]);
    expect(COMPANY_APPROVAL_STATUS_VALUES).toEqual(["pending", "approved", "rejected"]);
    expect(INTERVIEW_RESPONSE_STATUS_VALUES).toEqual(["pending", "accepted", "declined"]);
    expect(NOTIFICATION_EVENT_TYPE_VALUES).toContain("interview_invitation");
    expect(MATCH_LEVEL_VALUES).toEqual(["strong", "moderate", "developing", "insufficient_data"]);
    expect(MATCH_SOURCE_VALUES).toEqual(["ai", "rule_based"]);
    expect(ASSESSMENT_MODE_VALUES).toEqual(["profile_skills", "cv_evidence"]);
    expect(ASSESSMENT_STATUS_VALUES).toEqual([
      "complete",
      "provider_fallback",
      "insufficient_evidence",
    ]);
    expect(REQUIREMENT_PRIORITY_VALUES).toEqual(["mandatory", "preferred", "unknown"]);
    expect(EVIDENCE_ITEM_STATUS_VALUES).toEqual(["matched", "gap", "uncertain"]);
    expect(formatWorkFormat("on_site")).toBe("On-site");

    // Compile-time check for #78 CV match request/response generated contracts.
    const profileReq: CandidateVacancyMatchRequest = {};
    const cvReq: CandidateVacancyMatchRequest = { cv_document_id: 7, consent: true };
    const sampleCvResp: CandidateVacancyMatchResponse = {
      match_level: "moderate",
      matched_skills: ["Python"],
      skill_gaps: ["Django"],
      explanation: "Cited evidence.",
      source: "ai",
      notice: "Advisory.",
      assessment_mode: "cv_evidence",
      assessment_status: "complete",
      evidence_items: [
        {
          requirement: "Python",
          priority: "mandatory",
          status: "matched",
          cv_evidence: "Built APIs in Python",
          vacancy_evidence: "Required skill: Python",
          note: "Verified quote.",
        },
      ],
      uncertainty_notes: ["Only supplied CV text was analyzed."],
    };
    expect(profileReq).toEqual({});
    expect(cvReq.consent).toBe(true);
    expect(sampleCvResp.assessment_mode).toBe("cv_evidence");

    // Compile-time check that key frontend-consumed routes and methods are in the generated contract.
    const verifiedMethods: {
      favorites: OpenApiPathMethods["/api/candidate/favorites/"];
      favoriteDelete: OpenApiPathMethods["/api/candidate/favorites/{vacancy_id}/"];
      notifications: OpenApiPathMethods["/api/notifications/"];
      notificationPatch: OpenApiPathMethods["/api/notifications/{notification_id}/"];
      employerCompanies: OpenApiPathMethods["/api/employer/companies/"];
      employerVacancies: OpenApiPathMethods["/api/employer/companies/{company_id}/vacancies/"];
      adminApprove: OpenApiPathMethods["/api/admin/vacancies/{vacancy_id}/approve/"];
    } = {
      favorites: "POST",
      favoriteDelete: "DELETE",
      notifications: "GET",
      notificationPatch: "PATCH",
      employerCompanies: "POST",
      employerVacancies: "POST",
      adminApprove: "POST",
    };
    expect(verifiedMethods.favorites).toBe("POST");
  });

  it("serializes basic MVP vacancy filters cleanly", async () => {
    const params = buildPublicVacancySearchParams(
      {
        q: "  Python ",
        country: "Kazakhstan",
        city: "Almaty",
        work_format: "on_site",
        opportunity_type: "internship",
        experience_required: "false",
      },
      2,
      10,
    );

    expect(params.get("q")).toBe("Python");
    expect(params.get("work_format")).toBe("on_site");
    expect(params.get("opportunity_type")).toBe("internship");
    expect(params.get("experience_required")).toBe("false");
    expect(params.get("page")).toBe("2");
    expect(params.get("page_size")).toBe("10");

    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({
        count: 0,
        page: 1,
        page_size: 20,
        next: null,
        previous: null,
        results: [],
      }),
    );

    await loadPublicVacancies({ filters: { work_format: "on_site", q: "Django" } });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/vacancies/?q=Django&work_format=on_site",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
  });

  it("fetches CSRF token and sends credentials on sign-in, register, and sign-out", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-123" }))
      .mockResolvedValueOnce(
        jsonResponse({ user: { id: 1, email: "student@example.test", role: "candidate" } }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          authenticated: true,
          user: { id: 1, email: "student@example.test", role: "candidate" },
        }),
      );

    const session = await signInAccount({
      email: "student@example.test",
      password: "StrongPassword123!",
    });

    expect(session.authenticated).toBe(true);
    expect(session.user?.email).toBe("student@example.test");
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/auth/csrf/",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/auth/sign-in/",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: expect.objectContaining({
          "Content-Type": "application/json",
          "X-CSRFToken": "csrf-123",
        }),
      }),
    );

    fetchMock
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-456" }))
      .mockResolvedValueOnce(
        jsonResponse(
          { detail: "If this email address can be registered, check your inbox for next steps." },
          202,
        ),
      );

    const registered = await registerAccount({
      email: "e@test.kz",
      password: "StrongPassword123!",
      role: "employer",
    });
    expect(registered.authenticated).toBe(false);

    fetchMock
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-789" }))
      .mockResolvedValueOnce(jsonResponse({ authenticated: false }))
      .mockResolvedValueOnce(jsonResponse({ authenticated: false, user: null }));

    const signedOut = await signOutAccount();
    expect(signedOut.authenticated).toBe(false);
  });

  it("accepts the generic registration response without an account payload", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-1" }))
      .mockResolvedValueOnce(
        jsonResponse(
          { detail: "If this email address can be registered, check your inbox for next steps." },
          202,
        ),
      );

    await expect(
      registerAccount({ email: "user@example.test", password: "StrongPassword123!", role: "candidate" }),
    ).resolves.toMatchObject({
      authenticated: false,
      user: null,
    });
  });

  it("calls POST /api/candidate/vacancies/{id}/match/ with CSRF and empty JSON body", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-match" }))
      .mockResolvedValueOnce(
        jsonResponse({
          match_level: "moderate",
          matched_skills: ["Python"],
          skill_gaps: ["Django"],
          explanation: "Your listed skills match 1 of 2 requirements; 1 listed skill gaps remain.",
          source: "rule_based",
          notice: "This skills comparison is advisory and is not a hiring prediction.",
        }),
      );

    const match = await evaluateVacancyMatch(42);
    expect(match.match_level).toBe("moderate");
    expect(match.source).toBe("rule_based");
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/candidate/vacancies/42/match/",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: expect.objectContaining({ "X-CSRFToken": "csrf-match" }),
        body: "{}",
      }),
    );

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-match-2" }))
      .mockResolvedValueOnce(jsonResponse({ detail: "Request was throttled." }, 429));

    try {
      await evaluateVacancyMatch(42);
      expect.unreachable("Expected rate limit error");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).isRateLimited).toBe(true);
    }

    const controller = new AbortController();
    const cvFetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-match-cv" }))
      .mockResolvedValueOnce(
        jsonResponse({
          match_level: "moderate",
          matched_skills: ["Python"],
          skill_gaps: [],
          explanation: "CV evidence supports 1 of 2 structured skill requirements.",
          source: "rule_based",
          notice: "Advisory evidence summary only.",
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
          ],
          uncertainty_notes: ["AI evidence review was unavailable."],
        }),
      );

    const cvMatch = await evaluateVacancyMatch(
      42,
      { cvDocumentId: 7, consent: true },
      controller.signal,
    );
    expect(cvMatch.assessment_mode).toBe("cv_evidence");
    expect(cvMatch.assessment_status).toBe("provider_fallback");
    expect(cvFetchMock).toHaveBeenLastCalledWith(
      "/api/candidate/vacancies/42/match/",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        signal: controller.signal,
        headers: expect.objectContaining({ "X-CSRFToken": "csrf-match-cv" }),
        body: JSON.stringify({ cv_document_id: 7, consent: true }),
      }),
    );

    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new DOMException("Aborted", "AbortError"));
    await expect(evaluateVacancyMatch(42, undefined, controller.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
  });

  it("validates external ATS source URLs and rejects unsafe or malformed values", () => {
    expect(safeExternalHttpUrl("https://job-boards.greenhouse.io/acme/jobs/123")).toBe(
      "https://job-boards.greenhouse.io/acme/jobs/123",
    );
    expect(safeExternalHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeExternalHttpUrl("https://")).toBeNull();
    expect(safeExternalHttpUrl("")).toBeNull();
    expect(safeExternalHttpUrl(undefined)).toBeNull();
  });

  it("formats salary ranges and natural deadline dates cleanly", () => {
    expect(formatSalary("250000.00", "400000.00", "KZT")).toBe("250,000 – 400,000 KZT");
    expect(formatSalary(null, null, "")).toBeNull();
    expect(formatDeadlineDate("2027-01-04")).toBe("Jan 4, 2027");
    expect(formatDeadlineDate(null)).toBeNull();
  });

  it("formats interview timestamps with explicit timezone names across day boundaries", () => {
    const utcFormatted = formatDateTimeLocal("2027-01-10T21:00:00Z", "UTC", true);
    const almatyFormatted = formatDateTimeLocal("2027-01-10T21:00:00Z", "Asia/Almaty", true);
    expect(utcFormatted).toContain("Jan 10, 2027");
    expect(utcFormatted).toContain("UTC");
    expect(almatyFormatted).toContain("Jan 11, 2027");
    expect(almatyFormatted).toMatch(/GMT\+5|UTC\+5|\+05/);
  });

  it("loads recipient notifications with filter params and toggles read state with CSRF", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({
          count: 1,
          page: 1,
          page_size: 20,
          next: null,
          previous: null,
          results: [
            {
              id: 7,
              event_type: "interview_invitation",
              application_id: null,
              interview_id: 12,
              created_at: "2027-01-10T21:00:00Z",
              is_read: false,
              read_at: null,
              href: "/applications/3/",
            },
          ],
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "csrf-notif" }))
      .mockResolvedValueOnce(
        jsonResponse({
          id: 7,
          event_type: "interview_invitation",
          application_id: null,
          interview_id: 12,
          created_at: "2027-01-10T21:00:00Z",
          is_read: true,
          read_at: "2027-01-10T21:05:00Z",
          href: "/applications/3/",
        }),
      );

    const page = await loadNotifications({ filter: "unread" });
    expect(page.count).toBe(1);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/notifications/?unread_only=true",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );

    const updated = await setNotificationReadState(7, true);
    expect(updated.is_read).toBe(true);
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "/api/notifications/7/",
      expect.objectContaining({
        method: "PATCH",
        credentials: "include",
        headers: expect.objectContaining({ "X-CSRFToken": "csrf-notif" }),
        body: JSON.stringify({ is_read: true }),
      }),
    );

    expect(formatNotificationTitle(updated.event_type)).toBe("Interview invitation");
    expect(formatNotificationDescription(updated)).toContain("Interview #12");
    expect(notificationActionTarget(updated, "candidate")).toEqual({
      to: "/candidate/applications?tab=interviews",
      label: "View interview",
    });
    expect(notificationActionTarget(updated, "employer")).toEqual({
      to: "/employer",
      label: "Open employer workspace",
    });
  });
});
