import { apiRequest, buildApiUrl } from "./httpClient.ts";
import type { PaginatedResponse, PublicVacancySummary } from "./apiTypes.ts";

export type VisibleProfileSection =
  | "headline"
  | "biography"
  | "city"
  | "country"
  | "skills"
  | "education"
  | "experience"
  | "links";

export const ALL_VISIBLE_PROFILE_SECTIONS: readonly {
  readonly key: VisibleProfileSection;
  readonly label: string;
}[] = [
  { key: "headline", label: "Headline" },
  { key: "biography", label: "Biography" },
  { key: "city", label: "City" },
  { key: "country", label: "Country" },
  { key: "skills", label: "Skills" },
  { key: "education", label: "Education" },
  { key: "experience", label: "Experience" },
  { key: "links", label: "Portfolio & links" },
];

export interface ProfileLinkItem {
  readonly label: string;
  readonly url: string;
}

export interface ProfileEducationItem {
  readonly institution: string;
  readonly qualification: string;
  readonly field_of_study: string;
  readonly start_date: string;
  readonly end_date: string;
}

export interface ProfileExperienceItem {
  readonly organization: string;
  readonly title: string;
  readonly description: string;
  readonly start_date: string;
  readonly end_date: string;
}

export interface CandidateProfile {
  readonly first_name: string;
  readonly last_name: string;
  readonly headline: string;
  readonly biography: string;
  readonly city: string;
  readonly country: string;
  readonly skills: readonly string[];
  readonly education: readonly ProfileEducationItem[];
  readonly experience: readonly ProfileExperienceItem[];
  readonly links: readonly ProfileLinkItem[];
  readonly visible_to_employers: boolean;
  readonly employer_visible_sections: readonly VisibleProfileSection[];
}

export interface CandidateDocument {
  readonly id: number;
  readonly filename: string;
  readonly content_type: string;
  readonly size: number;
  readonly created_at?: string;
  readonly updated_at?: string;
}

export type ApplicationStatus =
  | "applied"
  | "under_review"
  | "interview"
  | "rejected"
  | "accepted";

export interface ApplicationStatusEvent {
  readonly previous_status: ApplicationStatus | "";
  readonly new_status: ApplicationStatus;
  readonly actor_id: number | null;
  readonly created_at: string;
}

export interface CandidateApplication {
  readonly id: number;
  readonly status: ApplicationStatus;
  readonly submitted_at: string;
  readonly vacancy: PublicVacancySummary;
  readonly cv_document: CandidateDocument;
  readonly portfolio_links: readonly string[];
  readonly supporting_documents: readonly CandidateDocument[];
  readonly status_history?: readonly ApplicationStatusEvent[];
}

export interface CandidateFavorite {
  readonly created_at: string;
  readonly vacancy: PublicVacancySummary;
}

export interface CandidateSavedSearch {
  readonly id: number;
  readonly name: string;
  readonly criteria: Record<string, string | readonly string[]>;
  readonly search_url: string;
  readonly created_at: string;
  readonly updated_at: string;
}

export type InterviewResponseStatus = "pending" | "accepted" | "declined";

export interface InterviewItem {
  readonly id: number;
  readonly application_id: number;
  readonly vacancy: { readonly id: number; readonly title: string };
  readonly start_at: string;
  readonly end_at: string;
  readonly timezone_name: string;
  readonly response_status: InterviewResponseStatus;
  readonly meeting_url: string;
  readonly location: string;
  readonly notes: string;
  readonly is_cancelled: boolean;
  readonly cancelled_at: string | null;
}

export function loadCandidateProfile(signal?: AbortSignal): Promise<CandidateProfile> {
  return apiRequest<CandidateProfile>("/api/candidate/profile/", { method: "GET", signal });
}

export function updateCandidateProfile(
  payload: Partial<CandidateProfile>,
): Promise<CandidateProfile> {
  return apiRequest<CandidateProfile>("/api/candidate/profile/", {
    method: "PATCH",
    body: payload,
  });
}

export function loadCandidateDocuments(signal?: AbortSignal): Promise<readonly CandidateDocument[]> {
  return apiRequest<readonly CandidateDocument[]>("/api/candidate/documents/", {
    method: "GET",
    signal,
  });
}

export function uploadCandidateDocument(file: File): Promise<CandidateDocument> {
  const formData = new FormData();
  formData.append("file", file);
  return apiRequest<CandidateDocument>("/api/candidate/documents/", {
    method: "POST",
    body: formData,
  });
}

export function deleteCandidateDocument(documentId: number): Promise<null> {
  return apiRequest<null>(`/api/candidate/documents/${documentId}/`, {
    method: "DELETE",
  });
}

export function getCandidateDocumentDownloadUrl(documentId: number): string {
  return buildApiUrl(`/api/candidate/documents/${documentId}/`);
}

export function loadCandidateApplications(
  page = 1,
  signal?: AbortSignal,
): Promise<PaginatedResponse<CandidateApplication>> {
  const qs = page > 1 ? `?page=${page}` : "";
  return apiRequest<PaginatedResponse<CandidateApplication>>(
    `/api/candidate/applications/${qs}`,
    { method: "GET", signal },
  );
}

export function loadCandidateApplicationDetail(
  applicationId: number,
  signal?: AbortSignal,
): Promise<CandidateApplication> {
  return apiRequest<CandidateApplication>(`/api/candidate/applications/${applicationId}/`, {
    method: "GET",
    signal,
  });
}

export function submitCandidateApplication(payload: {
  vacancy_id: number;
  cv_document_id: number;
  portfolio_links: readonly string[];
  supporting_document_ids?: readonly number[];
}): Promise<CandidateApplication> {
  return apiRequest<CandidateApplication>("/api/candidate/applications/", {
    method: "POST",
    body: {
      vacancy_id: payload.vacancy_id,
      cv_document_id: payload.cv_document_id,
      portfolio_links: payload.portfolio_links,
      supporting_document_ids: payload.supporting_document_ids ?? [],
    },
  });
}

export function loadCandidateFavorites(
  signal?: AbortSignal,
): Promise<{ readonly count: number; readonly results: readonly CandidateFavorite[] }> {
  return apiRequest<{ readonly count: number; readonly results: readonly CandidateFavorite[] }>(
    "/api/candidate/favorites/",
    { method: "GET", signal },
  );
}

export function addCandidateFavorite(vacancyId: number): Promise<CandidateFavorite> {
  return apiRequest<CandidateFavorite>("/api/candidate/favorites/", {
    method: "POST",
    body: { vacancy_id: vacancyId },
  });
}

export function removeCandidateFavorite(vacancyId: number): Promise<null> {
  return apiRequest<null>(`/api/candidate/favorites/${vacancyId}/`, {
    method: "DELETE",
  });
}

export function loadCandidateSavedSearches(
  signal?: AbortSignal,
): Promise<{ readonly count: number; readonly results: readonly CandidateSavedSearch[] }> {
  return apiRequest<{ readonly count: number; readonly results: readonly CandidateSavedSearch[] }>(
    "/api/candidate/saved-searches/",
    { method: "GET", signal },
  );
}

export function createCandidateSavedSearch(
  name: string,
  criteria: Record<string, string | readonly string[]>,
): Promise<CandidateSavedSearch> {
  return apiRequest<CandidateSavedSearch>("/api/candidate/saved-searches/", {
    method: "POST",
    body: { name, criteria },
  });
}

export function deleteCandidateSavedSearch(savedSearchId: number): Promise<null> {
  return apiRequest<null>(`/api/candidate/saved-searches/${savedSearchId}/`, {
    method: "DELETE",
  });
}

export function loadInterviews(
  page = 1,
  signal?: AbortSignal,
): Promise<PaginatedResponse<InterviewItem>> {
  const qs = page > 1 ? `?page=${page}` : "";
  return apiRequest<PaginatedResponse<InterviewItem>>(`/api/interviews/${qs}`, {
    method: "GET",
    signal,
  });
}

export function respondToInterview(
  interviewId: number,
  responseStatus: "accepted" | "declined",
): Promise<InterviewItem> {
  return apiRequest<InterviewItem>(`/api/interviews/${interviewId}/respond/`, {
    method: "POST",
    body: { response_status: responseStatus },
  });
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatApplicationStatus(status: ApplicationStatus): string {
  switch (status) {
    case "applied":
      return "Applied";
    case "under_review":
      return "Under review";
    case "interview":
      return "Interview";
    case "accepted":
      return "Accepted";
    case "rejected":
      return "Rejected";
  }
}

export function applicationStatusTone(
  status: ApplicationStatus,
): "neutral" | "accent" | "success" | "warning" | "danger" {
  switch (status) {
    case "accepted":
      return "success";
    case "interview":
      return "accent";
    case "under_review":
      return "warning";
    case "rejected":
      return "danger";
    default:
      return "neutral";
  }
}

export function formatDateTimeLocal(
  iso: string,
  timeZone?: string,
  includeTimeZoneName = false,
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const options: Intl.DateTimeFormatOptions = {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    ...(includeTimeZoneName ? { timeZoneName: "short" } : {}),
  };
  try {
    return new Intl.DateTimeFormat("en-US", {
      ...options,
      timeZone: timeZone || undefined,
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-US", options).format(date);
  }
}
