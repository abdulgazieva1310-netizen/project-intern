import { afterEach, expect, it, vi } from "vitest";
import {
  cancelEmployerInterview, createEmployerInterview, loadEmployerApplications,
  submitEmployerVacancy, updateEmployerCompany,
} from "./employerService.ts";
import {
  createDevMockEvidenceAssessment, evaluateVacancyMatch, isDevMockEvidenceEnabled,
} from "./matchingService.ts";

afterEach(() => { vi.unstubAllEnvs(); });

it("scopes applicant filters and pagination to the selected company", async () => {
  const signal = new AbortController().signal;
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ results: [] }));
  await loadEmployerApplications(7, { status: "applied", vacancyId: 4, page: 2 }, signal);
  expect(fetch).toHaveBeenCalledWith(
    "/api/employer/companies/7/applications/?status=applied&vacancy_id=4&page=2",
    expect.objectContaining({ method: "GET", signal, credentials: "include" }),
  );
});

const interview = {
  start_at: "2026-12-16T10:00:00Z", end_at: "2026-12-16T11:00:00Z",
  timezone_name: "Asia/Almaty", location: "Office",
};

it.each([
  ["PATCH", "", { name: "Steppe" }, () => updateEmployerCompany(7, { name: "Steppe" })],
  ["POST", "vacancies/4/submit/", undefined, () => submitEmployerVacancy(7, 4)],
  ["POST", "applications/3/interviews/", interview, () => createEmployerInterview(7, 3, interview)],
  ["POST", "interviews/9/cancel/", {}, () => cancelEmployerInterview(7, 9)],
] as const)("sends authenticated %s to company route %s", async (method, path, body, send) => {
  const fetch = vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ csrfToken: "token" }))
    .mockResolvedValueOnce(Response.json({ id: 9 }));
  await send();
  expect(fetch).toHaveBeenLastCalledWith(
    "/api/employer/companies/7/" + path,
    expect.objectContaining({
      method, credentials: "include", body: JSON.stringify(body),
      headers: expect.objectContaining({ "X-CSRFToken": "token" }),
    }),
  );
});

it("propagates matching outages even when the preview toggle is enabled", async () => {
  vi.stubEnv("VITE_DEV_MOCK_AI_EVIDENCE", "true");
  vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ csrfToken: "token" }))
    .mockResolvedValueOnce(Response.json({ detail: "Unavailable" }, { status: 503 }));
  await expect(evaluateVacancyMatch(11)).rejects.toMatchObject({ status: 503 });
});

it("labels synthetic evidence and disables it in production", () => {
  vi.stubEnv("DEV", true);
  vi.stubEnv("VITE_DEV_MOCK_AI_EVIDENCE", "true");
  const vacancy = { title: "Intern", required_skills: ["SQL", "Python"] };
  expect(isDevMockEvidenceEnabled()).toBe(true);
  expect(createDevMockEvidenceAssessment(vacancy)).toMatchObject({
    is_dev_mock: true,
    evidence_items: [
      { requirement: "SQL", priority: "unknown", status: "matched" },
      { requirement: "Python", status: "gap", cv_evidence: null },
    ],
  });
  vi.stubEnv("DEV", false);
  expect(isDevMockEvidenceEnabled()).toBe(false);
  expect(() => createDevMockEvidenceAssessment(vacancy)).toThrow(/disabled/);
});
