// Auto-generated from ../openapi.yaml by `npm run generate:api-types`.
// Do not edit manually; CI and `npm run build` run `npm run check:api-types` to prevent drift.

export const OPENAPI_CONTRACT_VERSION = "3.1.0" as const;
export const OPENAPI_API_VERSION = "1.0.0" as const;

export type VacancySourceAttribution = {
  readonly "source_type"?: "ats" | "employer" | "curated";
  readonly "source_name"?: string;
  readonly "source_url"?: string;
  readonly "last_fetched_at"?: string;
  readonly "application_delivery_verified"?: boolean;
};

export type SecuritySchemeName = "sessionCookie" | "csrfCookie";

export const WORK_FORMAT_VALUES = ["remote","hybrid","on_site"] as const;
export type WorkFormat = (typeof WORK_FORMAT_VALUES)[number];

export const OPPORTUNITY_TYPE_VALUES = ["internship","trainee","junior"] as const;
export type OpportunityType = (typeof OPPORTUNITY_TYPE_VALUES)[number];

export const EMPLOYMENT_TYPE_VALUES = ["full_time","part_time"] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPE_VALUES)[number];

export const ENGLISH_REQUIREMENT_VALUES = ["none","basic","intermediate","advanced","fluent"] as const;
export type EnglishRequirement = (typeof ENGLISH_REQUIREMENT_VALUES)[number];

export const MATCH_LEVEL_VALUES = ["strong","moderate","developing","insufficient_data"] as const;
export type MatchLevel = (typeof MATCH_LEVEL_VALUES)[number];

export const MATCH_SOURCE_VALUES = ["ai","rule_based"] as const;
export type MatchSource = (typeof MATCH_SOURCE_VALUES)[number];

export interface PublicVacancyQueryParams {
  readonly page?: number;
  readonly page_size?: number;
  readonly q?: string;
  readonly country?: string;
  readonly city?: string;
  readonly work_format?: WorkFormat;
  readonly opportunity_type?: OpportunityType;
  readonly employment_type?: EmploymentType;
  readonly experience_required?: boolean;
  readonly salary_min?: number;
  readonly salary_max?: number;
  readonly salary_currency?: string;
  readonly skills?: readonly (string)[];
  readonly deadline_from?: string;
  readonly deadline_to?: string;
  readonly english_requirement?: EnglishRequirement;
}

export interface CandidateVacancyMatchResponse {
  readonly match_level: MatchLevel;
  readonly matched_skills: readonly string[];
  readonly skill_gaps: readonly string[];
  readonly explanation: string;
  readonly source: MatchSource;
  readonly notice: string;
}

export interface OpenApiPathMethods {
  readonly "/api/health/": "GET";
  readonly "/api/auth/csrf/": "GET";
  readonly "/api/auth/register/": "POST";
  readonly "/api/auth/sign-in/": "POST";
  readonly "/api/auth/me/": "GET";
  readonly "/api/auth/sign-out/": "POST";
  readonly "/api/auth/verification/request/": "POST";
  readonly "/api/auth/verification/confirm/": "POST";
  readonly "/api/auth/password-reset/request/": "POST";
  readonly "/api/auth/password-reset/confirm/": "POST";
  readonly "/api/vacancies/": "GET";
  readonly "/api/vacancies/{vacancy_id}/": "GET";
  readonly "/api/candidate/profile/": "GET" | "PATCH";
  readonly "/api/candidate/vacancies/{vacancy_id}/match/": "POST";
  readonly "/api/candidate/applications/": "GET" | "POST";
  readonly "/api/candidate/applications/{application_id}/": "GET";
  readonly "/api/candidate/documents/": "GET" | "POST";
  readonly "/api/candidate/favorites/": "GET";
  readonly "/api/candidate/saved-searches/": "GET" | "POST";
  readonly "/api/candidate/saved-searches/{saved_search_id}/": "PATCH" | "DELETE";
  readonly "/api/interviews/": "GET";
  readonly "/api/employer/companies/{company_id}/vacancies/{vacancy_id}/": "GET" | "PATCH";
  readonly "/api/employer/companies/{company_id}/vacancies/{vacancy_id}/submit/": "POST";
  readonly "/api/employer/companies/{company_id}/applications/": "GET";
  readonly "/api/admin/vacancies/pending/": "GET";
  readonly "/api/admin/dashboard/summary/": "GET";
  readonly "/api/admin/dashboard/users/": "GET";
  readonly "/api/admin/dashboard/employers/": "GET";
  readonly "/api/admin/dashboard/vacancies/": "GET";
}

export type DocumentedApiPath = keyof OpenApiPathMethods;
