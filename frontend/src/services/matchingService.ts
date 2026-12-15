import { apiRequest } from "./httpClient.ts";
import type {
  CandidateVacancyMatchResponse,
  FitAssessmentResult,
  PublicVacancyDetail,
} from "./apiTypes.ts";

/**
 * Call the live Django advisory matching endpoint (`POST /api/candidate/vacancies/{id}/match/`).
 * Reconciled in PR #83 (#79); additive evidence fields from #78 are tolerated automatically.
 */
export function evaluateVacancyMatch(
  vacancyId: number,
  options?: { readonly cvDocumentId: number; readonly consent: true },
  signal?: AbortSignal,
): Promise<FitAssessmentResult> {
  return apiRequest<CandidateVacancyMatchResponse>(
    `/api/candidate/vacancies/${vacancyId}/match/`,
    {
      method: "POST",
      body: options
        ? { cv_document_id: options.cvDocumentId, consent: options.consent }
        : {},
      signal,
    },
  );
}

/**
 * Development-only preview toggle for the unfinished #78 evidence-backed CV assessment contract.
 * Strictly guarded by `import.meta.env.DEV` so production builds can NEVER emit synthetic data.
 */
export function isDevMockEvidenceEnabled(): boolean {
  return Boolean(import.meta.env.DEV) && import.meta.env.VITE_DEV_MOCK_AI_EVIDENCE === "true";
}

export function createDevMockEvidenceAssessment(
  vacancy: Pick<PublicVacancyDetail, "title" | "required_skills">,
): FitAssessmentResult {
  if (!import.meta.env.DEV) {
    throw new Error("Development mock assessment is disabled outside development builds.");
  }

  const skills = vacancy.required_skills.length > 0 ? vacancy.required_skills : ["Python", "SQL"];
  const matched = skills.slice(0, Math.max(1, Math.ceil(skills.length / 2)));
  const gaps = skills.slice(matched.length);

  return {
    match_level: gaps.length === 0 ? "strong" : "moderate",
    matched_skills: matched,
    skill_gaps: gaps,
    explanation:
      "Synthetic development preview illustrating the #78 evidence-backed assessment layout. Not generated from a real candidate CV.",
    source: "rule_based",
    notice:
      "Development mock preview only (synthetic data). Live evidence-backed CV analysis is being built in #78.",
    is_dev_mock: true,
    evidence_items: [
      ...matched.map((skill) => ({
        requirement: skill,
        priority: "unknown" as const,
        status: "matched" as const,
        cv_evidence: `[Synthetic preview] Sample project mentions ${skill} coursework.`,
        vacancy_evidence: `Listed in required_skills for "${vacancy.title}".`,
        note: "Mandatory vs. preferred classification is unknown when the listing does not separate them.",
      })),
      ...gaps.map((skill) => ({
        requirement: skill,
        priority: "unknown" as const,
        status: "gap" as const,
        cv_evidence: null,
        vacancy_evidence: `Listed in required_skills for "${vacancy.title}".`,
        note: "No supporting evidence found in the synthetic sample profile.",
      })),
    ],
    uncertainty_notes: [
      "Synthetic preview only: real CV evidence extraction and consent handling are pending #78.",
      "Vacancy text does not explicitly separate mandatory from preferred requirements; marked unknown.",
    ],
  };
}
