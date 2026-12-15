import type {
  ApplicationStatus,
  CandidateVacancyMatchResponse,
  CompanyApprovalStatus,
  CompanySize,
  CompanyVerificationStatus,
  EmployerMembershipRole,
  EmploymentType,
  EnglishRequirement,
  InterviewResponseStatus,
  MatchLevel,
  MatchSource,
  NotificationEventType,
  NotificationItem,
  OpportunityType,
  PublicVacancyQueryParams,
  UserRole,
  VacancySourceAttribution,
  VacancyStatus,
  WorkFormat,
} from "./openapi.generated.ts";

export type {
  ApplicationStatus,
  CandidateVacancyMatchResponse,
  CompanyApprovalStatus,
  CompanySize,
  CompanyVerificationStatus,
  EmployerMembershipRole,
  EmploymentType,
  EnglishRequirement,
  InterviewResponseStatus,
  MatchLevel,
  MatchSource,
  NotificationEventType,
  NotificationItem,
  OpportunityType,
  PublicVacancyQueryParams,
  UserRole,
  VacancySourceAttribution,
  VacancyStatus,
  WorkFormat,
};

export interface AuthUser {
  readonly id: number;
  readonly email: string;
  readonly role: UserRole;
}

export interface SessionState {
  readonly authenticated: boolean;
  readonly user: AuthUser | null;
}

export interface RegisterPayload {
  readonly email: string;
  readonly password: string;
  readonly role: "candidate" | "employer";
}

export interface SignInPayload {
  readonly email: string;
  readonly password: string;
}

export interface DetailMessageResponse {
  readonly detail: string;
}

export interface PublicCompanySummary {
  readonly id: number;
  readonly name: string;
}

export interface CompanyLocation {
  readonly city?: string;
  readonly country?: string;
}

export interface PublicCompanyProfile {
  readonly id: number;
  readonly name: string;
  readonly description: string;
  readonly website: string;
  readonly size: string;
  readonly headquarters_city: string;
  readonly headquarters_country: string;
  readonly locations: readonly CompanyLocation[];
}

export interface PublicVacancySummary extends VacancySourceAttribution {
  readonly id: number;
  readonly title: string;
  readonly opportunity_type: OpportunityType;
  readonly experience_required: boolean;
  readonly salary_min: string | null;
  readonly salary_max: string | null;
  readonly salary_currency: string;
  readonly city: string;
  readonly country: string;
  readonly work_format: WorkFormat;
  readonly employment_type: EmploymentType;
  readonly application_deadline: string | null;
  readonly english_requirement: EnglishRequirement;
  readonly position_count: number;
  /** Optional additive field when list API includes skill previews; never fabricated client-side. */
  readonly required_skills?: readonly string[];
  readonly company: PublicCompanySummary;
}

export interface PublicVacancyDetail extends VacancySourceAttribution {
  readonly id: number;
  readonly company_id: number;
  readonly title: string;
  readonly description: string;
  readonly required_skills: readonly string[];
  readonly opportunity_type: OpportunityType;
  readonly experience_required: boolean;
  readonly salary_min: string | null;
  readonly salary_max: string | null;
  readonly salary_currency: string;
  readonly city: string;
  readonly country: string;
  readonly work_format: WorkFormat;
  readonly employment_type: EmploymentType;
  readonly application_deadline: string | null;
  readonly english_requirement: EnglishRequirement;
  readonly position_count: number;
  readonly company: PublicCompanyProfile;
}

export interface PaginatedResponse<T> {
  readonly count: number;
  readonly page: number;
  readonly page_size: number;
  readonly next: number | null;
  readonly previous: number | null;
  readonly results: readonly T[];
}

/** Basic MVP public vacancy filter state (advanced filters deferred per #40/#38). */
export interface BasicVacancyFilters {
  q: string;
  country: string;
  city: string;
  work_format: WorkFormat | "";
  opportunity_type: OpportunityType | "";
  experience_required: "" | "true" | "false";
}

export const EMPTY_BASIC_FILTERS: BasicVacancyFilters = {
  q: "",
  country: "",
  city: "",
  work_format: "",
  opportunity_type: "",
  experience_required: "",
};

/** Additive types coordinated with #78 (evidence-backed CV & vacancy assessment). */
export type RequirementPriority = "mandatory" | "preferred" | "unknown";

export interface EvidenceItem {
  readonly requirement: string;
  readonly priority: RequirementPriority;
  readonly status: "matched" | "gap" | "uncertain";
  readonly cv_evidence: string | null;
  readonly vacancy_evidence: string | null;
  readonly note?: string;
}

export interface FitAssessmentResult extends CandidateVacancyMatchResponse {
  readonly assessment_mode?: "profile_skills" | "cv_evidence";
  readonly assessment_status?: "complete" | "provider_fallback" | "insufficient_evidence";
  readonly evidence_items?: readonly EvidenceItem[];
  readonly uncertainty_notes?: readonly string[];
  /** True ONLY for explicit local development preview fixtures; never true for live API data. */
  readonly is_dev_mock?: boolean;
}
