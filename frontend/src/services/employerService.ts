import { apiRequest, buildApiUrl } from "./httpClient.ts";
import type {
  CompanyApprovalStatus,
  CompanyVerificationStatus,
  EmployerMembershipRole,
  EmploymentType,
  EnglishRequirement,
  OpportunityType,
  PaginatedResponse,
  VacancyStatus,
  WorkFormat,
} from "./apiTypes.ts";
import type {
  ApplicationStatus,
  CandidateDocument,
  InterviewItem,
} from "./candidateService.ts";

export type {
  CompanyApprovalStatus,
  CompanyVerificationStatus,
  EmployerMembershipRole,
  VacancyStatus,
};
export type VacancyModerationStatus = VacancyStatus;

export interface EmployerCompany {
  readonly id: number;
  readonly name: string;
  readonly description: string;
  readonly website: string;
  readonly size: string;
  readonly headquarters_city: string;
  readonly headquarters_country: string;
  readonly locations: readonly { readonly city: string; readonly country: string }[];
  readonly membership_role: EmployerMembershipRole;
  readonly can_manage: boolean;
  readonly verification_status: CompanyVerificationStatus;
  readonly approval_status: CompanyApprovalStatus;
}

export interface EmployerVacancy {
  readonly id: number;
  readonly title: string;
  readonly description: string;
  readonly required_skills: readonly string[];
  readonly opportunity_type: OpportunityType | "";
  readonly experience_required: boolean;
  readonly salary_min: string | number | null;
  readonly salary_max: string | number | null;
  readonly salary_currency: string;
  readonly city: string;
  readonly country: string;
  readonly work_format: WorkFormat | "";
  readonly employment_type: EmploymentType | "";
  readonly application_deadline: string | null;
  readonly english_requirement: EnglishRequirement;
  readonly position_count: number;
  readonly status: VacancyModerationStatus;
  readonly moderation_reason: string;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface EmployerVacancyInput {
  title: string;
  description: string;
  required_skills: string[];
  opportunity_type: OpportunityType | "";
  experience_required: boolean;
  salary_min: string | null;
  salary_max: string | null;
  salary_currency: string;
  city: string;
  country: string;
  work_format: WorkFormat | "";
  employment_type: EmploymentType | "";
  application_deadline: string | null;
  english_requirement: EnglishRequirement;
  position_count: number;
}

export interface EmployerApplicationReview {
  readonly id: number;
  readonly status: ApplicationStatus;
  readonly submitted_at: string;
  readonly vacancy: {
    readonly id: number;
    readonly title: string;
    readonly opportunity_type: OpportunityType;
    readonly city: string;
    readonly country: string;
  };
  readonly candidate_profile: Record<string, unknown>;
  readonly cv_document: CandidateDocument;
  readonly portfolio_links: readonly string[];
  readonly supporting_documents: readonly CandidateDocument[];
}

export interface VerificationSubmissionResponse {
  readonly id: number;
  readonly company_id: number;
  readonly company_name: string;
  readonly email: string;
  readonly domain: string;
  readonly submitted_by: string;
  readonly submitted_at: string;
}

export const EMPLOYER_STATUS_TRANSITIONS: Record<ApplicationStatus, readonly ApplicationStatus[]> = {
  applied: ["under_review", "rejected"],
  under_review: ["interview", "accepted", "rejected"],
  interview: ["accepted", "rejected"],
  accepted: [],
  rejected: [],
};

export const COMPANY_SIZE_OPTIONS = [
  { value: "", label: "Not stated" },
  { value: "1-10", label: "1–10" },
  { value: "11-50", label: "11–50" },
  { value: "51-200", label: "51–200" },
  { value: "201-500", label: "201–500" },
  { value: "501-1000", label: "501–1,000" },
  { value: "1001+", label: "1,001+" },
] as const;

export function loadEmployerCompanies(signal?: AbortSignal): Promise<readonly EmployerCompany[]> {
  return apiRequest<readonly EmployerCompany[]>("/api/employer/companies/", {
    method: "GET",
    signal,
  });
}

export function createEmployerCompany(payload: {
  name: string;
  description?: string;
  website?: string;
  size?: string;
  headquarters_city?: string;
  headquarters_country?: string;
}): Promise<EmployerCompany> {
  return apiRequest<EmployerCompany>("/api/employer/companies/", {
    method: "POST",
    body: payload,
  });
}

export function updateEmployerCompany(
  companyId: number,
  payload: Partial<{
    name: string;
    description: string;
    website: string;
    size: string;
    headquarters_city: string;
    headquarters_country: string;
  }>,
): Promise<EmployerCompany> {
  return apiRequest<EmployerCompany>(`/api/employer/companies/${companyId}/`, {
    method: "PATCH",
    body: payload,
  });
}

export function submitCompanyVerification(
  companyId: number,
  payload: { email?: string; domain?: string },
): Promise<VerificationSubmissionResponse> {
  return apiRequest<VerificationSubmissionResponse>(
    `/api/employer/companies/${companyId}/verification/`,
    {
      method: "POST",
      body: payload,
    },
  );
}

export function loadEmployerVacancies(
  companyId: number,
  signal?: AbortSignal,
): Promise<readonly EmployerVacancy[]> {
  return apiRequest<readonly EmployerVacancy[]>(`/api/employer/companies/${companyId}/vacancies/`, {
    method: "GET",
    signal,
  });
}

export function createEmployerVacancy(
  companyId: number,
  payload: Partial<EmployerVacancyInput>,
): Promise<EmployerVacancy> {
  return apiRequest<EmployerVacancy>(`/api/employer/companies/${companyId}/vacancies/`, {
    method: "POST",
    body: payload,
  });
}

export function updateEmployerVacancy(
  companyId: number,
  vacancyId: number,
  payload: Partial<EmployerVacancyInput>,
): Promise<EmployerVacancy> {
  return apiRequest<EmployerVacancy>(
    `/api/employer/companies/${companyId}/vacancies/${vacancyId}/`,
    {
      method: "PATCH",
      body: payload,
    },
  );
}

export function submitEmployerVacancy(
  companyId: number,
  vacancyId: number,
): Promise<EmployerVacancy> {
  return apiRequest<EmployerVacancy>(
    `/api/employer/companies/${companyId}/vacancies/${vacancyId}/submit/`,
    {
      method: "POST",
    },
  );
}

export function loadEmployerApplications(
  companyId: number,
  options?: { status?: ApplicationStatus | ""; vacancyId?: number; page?: number },
  signal?: AbortSignal,
): Promise<PaginatedResponse<EmployerApplicationReview>> {
  const params = new URLSearchParams();
  if (options?.status) params.set("status", options.status);
  if (options?.vacancyId) params.set("vacancy_id", String(options.vacancyId));
  if (options?.page && options.page > 1) params.set("page", String(options.page));
  const qs = params.toString();
  return apiRequest<PaginatedResponse<EmployerApplicationReview>>(
    `/api/employer/companies/${companyId}/applications/${qs ? `?${qs}` : ""}`,
    { method: "GET", signal },
  );
}

export function updateEmployerApplicationStatus(
  companyId: number,
  applicationId: number,
  status: ApplicationStatus,
): Promise<{ readonly id: number; readonly status: ApplicationStatus }> {
  return apiRequest<{ readonly id: number; readonly status: ApplicationStatus }>(
    `/api/employer/companies/${companyId}/applications/${applicationId}/status/`,
    {
      method: "POST",
      body: { status },
    },
  );
}

export function getEmployerApplicationCvUrl(companyId: number, applicationId: number): string {
  return buildApiUrl(`/api/employer/companies/${companyId}/applications/${applicationId}/cv/`);
}

export function createEmployerInterview(
  companyId: number,
  applicationId: number,
  payload: {
    start_at: string;
    end_at: string;
    timezone_name: string;
    meeting_url?: string;
    location?: string;
    notes?: string;
  },
): Promise<InterviewItem> {
  return apiRequest<InterviewItem>(
    `/api/employer/companies/${companyId}/applications/${applicationId}/interviews/`,
    {
      method: "POST",
      body: payload,
    },
  );
}

export function cancelEmployerInterview(
  companyId: number,
  interviewId: number,
): Promise<InterviewItem> {
  return apiRequest<InterviewItem>(
    `/api/employer/companies/${companyId}/interviews/${interviewId}/cancel/`,
    {
      method: "POST",
      body: {},
    },
  );
}

export function formatVacancyStatus(status: VacancyModerationStatus): string {
  switch (status) {
    case "draft":
      return "Draft";
    case "pending_review":
      return "Pending review";
    case "approved":
      return "Approved";
    case "rejected":
      return "Changes requested";
    case "closed":
      return "Closed";
    case "expired":
      return "Expired";
  }
}

export function vacancyStatusTone(
  status: VacancyModerationStatus,
): "neutral" | "accent" | "success" | "warning" | "danger" {
  switch (status) {
    case "approved":
      return "success";
    case "pending_review":
      return "accent";
    case "rejected":
      return "danger";
    case "expired":
      return "warning";
    default:
      return "neutral";
  }
}
