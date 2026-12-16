import { apiRequest } from "./httpClient.ts";
import type {
  BasicVacancyFilters,
  EmploymentType,
  EnglishRequirement,
  OpportunityType,
  PaginatedResponse,
  PublicCompanyProfile,
  PublicVacancyDetail,
  PublicVacancySummary,
  WorkFormat,
} from "./apiTypes.ts";

export interface LoadVacanciesOptions {
  filters?: Partial<BasicVacancyFilters>;
  page?: number;
  pageSize?: number;
  signal?: AbortSignal;
}

export function buildPublicVacancySearchParams(
  filters: Partial<BasicVacancyFilters> = {},
  page = 1,
  pageSize = 20,
): URLSearchParams {
  const params = new URLSearchParams();
  if (page > 1) params.set("page", String(page));
  if (pageSize !== 20) params.set("page_size", String(pageSize));

  const trimmedQ = filters.q?.trim();
  const trimmedCountry = filters.country?.trim();
  const trimmedCity = filters.city?.trim();

  if (trimmedQ) params.set("q", trimmedQ);
  if (trimmedCountry) params.set("country", trimmedCountry);
  if (trimmedCity) params.set("city", trimmedCity);
  if (filters.work_format) params.set("work_format", filters.work_format);
  if (filters.opportunity_type) params.set("opportunity_type", filters.opportunity_type);
  if (filters.experience_required) params.set("experience_required", filters.experience_required);

  return params;
}

export function loadPublicVacancies(
  options: LoadVacanciesOptions = {},
): Promise<PaginatedResponse<PublicVacancySummary> & { jooble_available?: boolean }> {
  const params = buildPublicVacancySearchParams(
    options.filters,
    options.page ?? 1,
    options.pageSize ?? 20,
  );
  const query = params.toString();
  return apiRequest<PaginatedResponse<PublicVacancySummary> & { jooble_available?: boolean }>(
    `/api/vacancies/${query ? `?${query}` : ""}`,
    { method: "GET", signal: options.signal },
  );
}

export function requiresExternalApplication(vacancy: PublicVacancyDetail): boolean {
  return vacancy.source_type === "ats" && vacancy.application_delivery_verified !== true;
}

export function safeExternalHttpUrl(rawUrl: string | undefined | null): string | null {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl) || !URL.canParse(rawUrl)) {
    return null;
  }
  const parsed = new URL(rawUrl);
  return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
}

export function loadPublicVacancy(
  vacancyId: number,
  signal?: AbortSignal,
): Promise<PublicVacancyDetail> {
  return apiRequest<PublicVacancyDetail>(`/api/vacancies/${vacancyId}/`, {
    method: "GET",
    signal,
  });
}

export function loadPublicCompany(
  companyId: number,
  signal?: AbortSignal,
): Promise<PublicCompanyProfile> {
  return apiRequest<PublicCompanyProfile>(`/api/companies/${companyId}/`, {
    method: "GET",
    signal,
  });
}

const WORK_FORMAT_LABELS: Record<WorkFormat, string> = {
  remote: "Remote",
  hybrid: "Hybrid",
  on_site: "On-site",
};

const OPPORTUNITY_TYPE_LABELS: Record<OpportunityType, string> = {
  internship: "Internship",
  trainee: "Trainee",
  junior: "Junior",
};

const EMPLOYMENT_TYPE_LABELS: Record<EmploymentType, string> = {
  full_time: "Full-time",
  part_time: "Part-time",
};

const ENGLISH_LABELS: Record<EnglishRequirement, string> = {
  none: "Not required",
  basic: "Basic",
  intermediate: "Intermediate",
  advanced: "Advanced",
  fluent: "Fluent",
};

export function formatWorkFormat(value: WorkFormat): string {
  return WORK_FORMAT_LABELS[value] ?? value;
}

export function formatOpportunityType(value: OpportunityType): string {
  return OPPORTUNITY_TYPE_LABELS[value] ?? value;
}

export function formatEmploymentType(value: EmploymentType): string {
  return EMPLOYMENT_TYPE_LABELS[value] ?? value;
}

export function formatEnglishRequirement(value: EnglishRequirement): string {
  return ENGLISH_LABELS[value] ?? value;
}

export function formatLocation(city: string, country: string, workFormat: WorkFormat): string {
  const place = [city.trim(), country.trim()].filter(Boolean).join(", ");
  if (place) return place;
  return workFormat === "remote" ? "Remote" : "Location not specified";
}

export function formatSalary(
  min: string | null,
  max: string | null,
  currency: string,
): string | null {
  if (!min && !max) return null;
  const code = currency.trim().toUpperCase();
  const formatNum = (raw: string) => {
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed.toLocaleString("en-US", { maximumFractionDigits: 0 }) : raw;
  };
  if (min && max) {
    return `${formatNum(min)} – ${formatNum(max)}${code ? ` ${code}` : ""}`;
  }
  if (min) return `From ${formatNum(min)}${code ? ` ${code}` : ""}`;
  return `Up to ${formatNum(max!)}${code ? ` ${code}` : ""}`;
}

export function formatDeadlineDate(isoDate: string | null): string | null {
  if (!isoDate) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  const [, y, m, d] = match;
  const parsed = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}
