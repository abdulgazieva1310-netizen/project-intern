import { apiRequest } from "./httpClient.ts";
import type { PaginatedResponse } from "./apiTypes.ts";
import type {
  CompanyApprovalStatus,
  CompanyVerificationStatus,
  EmployerVacancy,
  VacancyModerationStatus,
  VerificationSubmissionResponse,
} from "./employerService.ts";

export interface AdminDashboardSummary {
  readonly users: number;
  readonly employers: number;
  readonly vacancies: Partial<Record<VacancyModerationStatus, number>>;
  readonly applications: Record<string, number>;
}

export interface AdminPendingVacancyRow {
  readonly id: number;
  readonly company_id: number;
  readonly company_name: string;
  readonly title: string;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface AdminVacancyDetail extends EmployerVacancy {
  readonly company_name: string;
  readonly moderation_history: readonly {
    readonly id: number;
    readonly action: string;
    readonly actor: string;
    readonly decided_at: string;
    readonly reason: string;
  }[];
}

export interface AdminDashboardUser {
  readonly id: number;
  readonly email: string;
  readonly role: string;
  readonly is_active: boolean;
  readonly email_verified: boolean;
  readonly date_joined: string;
}

export interface AdminDashboardEmployer {
  readonly id: number;
  readonly name: string;
  readonly verification_status: CompanyVerificationStatus;
  readonly approval_status: CompanyApprovalStatus;
  readonly active_member_count: number;
  readonly created_at: string;
}

export interface AdminDashboardVacancyRow {
  readonly id: number;
  readonly title: string;
  readonly company: { readonly id: number; readonly name: string };
  readonly status: VacancyModerationStatus;
  readonly created_at: string;
  readonly updated_at: string;
}

export function loadAdminDashboardSummary(signal?: AbortSignal): Promise<AdminDashboardSummary> {
  return apiRequest<AdminDashboardSummary>("/api/admin/dashboard/summary/", {
    method: "GET",
    signal,
  });
}

export function loadAdminVerificationQueue(
  signal?: AbortSignal,
): Promise<readonly VerificationSubmissionResponse[]> {
  return apiRequest<readonly VerificationSubmissionResponse[]>(
    "/api/admin/employer-verifications/",
    { method: "GET", signal },
  );
}

export function approveAdminEmployer(companyId: number): Promise<unknown> {
  return apiRequest(`/api/admin/employer-verifications/${companyId}/approve/`, {
    method: "POST",
    body: {},
  });
}

export function rejectAdminEmployer(companyId: number, reason: string): Promise<unknown> {
  return apiRequest(`/api/admin/employer-verifications/${companyId}/reject/`, {
    method: "POST",
    body: { reason },
  });
}

export function loadAdminPendingVacancies(
  signal?: AbortSignal,
): Promise<readonly AdminPendingVacancyRow[]> {
  return apiRequest<readonly AdminPendingVacancyRow[]>("/api/admin/vacancies/pending/", {
    method: "GET",
    signal,
  });
}

export function loadAdminVacancyDetail(
  vacancyId: number,
  signal?: AbortSignal,
): Promise<AdminVacancyDetail> {
  return apiRequest<AdminVacancyDetail>(`/api/admin/vacancies/${vacancyId}/`, {
    method: "GET",
    signal,
  });
}

export function approveAdminVacancy(vacancyId: number): Promise<unknown> {
  return apiRequest(`/api/admin/vacancies/${vacancyId}/approve/`, {
    method: "POST",
    body: {},
  });
}

export function rejectAdminVacancy(vacancyId: number, reason: string): Promise<unknown> {
  return apiRequest(`/api/admin/vacancies/${vacancyId}/reject/`, {
    method: "POST",
    body: { reason },
  });
}

export function loadAdminUsers(
  page = 1,
  signal?: AbortSignal,
): Promise<PaginatedResponse<AdminDashboardUser>> {
  const qs = page > 1 ? `?page=${page}` : "";
  return apiRequest<PaginatedResponse<AdminDashboardUser>>(`/api/admin/dashboard/users/${qs}`, {
    method: "GET",
    signal,
  });
}

export function loadAdminEmployers(
  page = 1,
  signal?: AbortSignal,
): Promise<PaginatedResponse<AdminDashboardEmployer>> {
  const qs = page > 1 ? `?page=${page}` : "";
  return apiRequest<PaginatedResponse<AdminDashboardEmployer>>(
    `/api/admin/dashboard/employers/${qs}`,
    { method: "GET", signal },
  );
}

export function loadAdminVacancies(
  page = 1,
  signal?: AbortSignal,
): Promise<PaginatedResponse<AdminDashboardVacancyRow>> {
  const qs = page > 1 ? `?page=${page}` : "";
  return apiRequest<PaginatedResponse<AdminDashboardVacancyRow>>(
    `/api/admin/dashboard/vacancies/${qs}`,
    { method: "GET", signal },
  );
}
