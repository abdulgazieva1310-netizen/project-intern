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
  readonly "is_demo"?: boolean;
};

export type SkillGapResponse = {
  readonly "assessment_status": "complete" | "insufficient_evidence";
  readonly "uncertainty": string;
  readonly "cv_notes"?: readonly (string)[];
  readonly "active_vacancy_count"?: number;
  readonly "missing_skills": readonly ({
  readonly "skill": string;
  readonly "active_vacancies_unlocked": number;
  readonly "resources": readonly ({
  readonly "title": string;
  readonly "url": string;
  readonly "free": true;
})[];
})[];
  readonly "ranked_vacancies"?: readonly ({
  readonly "id": number;
  readonly "title": string;
  readonly "match_percent": number;
  readonly "requirements": readonly ({
  readonly "skill": string;
  readonly "status": "matched" | "gap" | "uncertain";
  readonly "cv_quote": string | null;
})[];
})[];
};

export type SecuritySchemeName = "sessionCookie" | "csrfCookie";

export const USER_ROLE_VALUES = ["candidate","employer","administrator"] as const;
export type UserRole = (typeof USER_ROLE_VALUES)[number];

export const COMPANY_SIZE_VALUES = ["1-10","11-50","51-200","201-500","501-1000","1001+"] as const;
export type CompanySize = (typeof COMPANY_SIZE_VALUES)[number];

export const COMPANY_VERIFICATION_STATUS_VALUES = ["unverified","pending","verified","rejected"] as const;
export type CompanyVerificationStatus = (typeof COMPANY_VERIFICATION_STATUS_VALUES)[number];

export const COMPANY_APPROVAL_STATUS_VALUES = ["pending","approved","rejected"] as const;
export type CompanyApprovalStatus = (typeof COMPANY_APPROVAL_STATUS_VALUES)[number];

export const EMPLOYER_MEMBERSHIP_ROLE_VALUES = ["owner","admin","recruiter"] as const;
export type EmployerMembershipRole = (typeof EMPLOYER_MEMBERSHIP_ROLE_VALUES)[number];

export const VACANCY_STATUS_VALUES = ["draft","pending_review","approved","rejected","closed","expired"] as const;
export type VacancyStatus = (typeof VACANCY_STATUS_VALUES)[number];

export const APPLICATION_STATUS_VALUES = ["applied","under_review","interview","rejected","accepted"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUS_VALUES)[number];

export const INTERVIEW_RESPONSE_STATUS_VALUES = ["pending","accepted","declined"] as const;
export type InterviewResponseStatus = (typeof INTERVIEW_RESPONSE_STATUS_VALUES)[number];

export const NOTIFICATION_EVENT_TYPE_VALUES = ["application_submitted","application_status_changed","interview_invitation","interview_updated","interview_cancelled"] as const;
export type NotificationEventType = (typeof NOTIFICATION_EVENT_TYPE_VALUES)[number];

export type NotificationItem = {
  readonly "id": number;
  readonly "event_type": NotificationEventType;
  readonly "application_id": number | null;
  readonly "interview_id": number | null;
  readonly "created_at": string;
  readonly "is_read": boolean;
  readonly "read_at": string | null;
  readonly "href": string | null;
};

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

export const ASSESSMENT_MODE_VALUES = ["profile_skills","cv_evidence"] as const;
export type AssessmentMode = (typeof ASSESSMENT_MODE_VALUES)[number];

export const ASSESSMENT_STATUS_VALUES = ["complete","provider_fallback","insufficient_evidence"] as const;
export type AssessmentStatus = (typeof ASSESSMENT_STATUS_VALUES)[number];

export const REQUIREMENT_PRIORITY_VALUES = ["mandatory","preferred","unknown"] as const;
export type RequirementPriority = (typeof REQUIREMENT_PRIORITY_VALUES)[number];

export const EVIDENCE_ITEM_STATUS_VALUES = ["matched","gap","uncertain"] as const;
export type EvidenceItemStatus = (typeof EVIDENCE_ITEM_STATUS_VALUES)[number];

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

export interface JoobleVacancy {
  readonly id: string;
  readonly title: string;
  readonly company: string;
  readonly location: string;
  readonly opportunity_type: "internship" | "trainee" | "graduate" | "junior";
  readonly source: "Jooble";
  readonly source_url: string;
}

export type CandidateVacancyMatchRequest = Record<string, never> | {
  readonly "cv_document_id": number;
  readonly "consent": true;
};

export interface CandidateVacancyEvidenceItem {
  readonly requirement: string;
  readonly priority: RequirementPriority;
  readonly status: EvidenceItemStatus;
  readonly cv_evidence: string | null;
  readonly vacancy_evidence: string;
  readonly note: string;
}

export interface CandidateVacancyMatchResponse {
  readonly match_level: MatchLevel;
  readonly matched_skills: readonly (string)[];
  readonly skill_gaps: readonly (string)[];
  readonly explanation: string;
  readonly source: MatchSource;
  readonly notice: string;
  readonly assessment_mode?: AssessmentMode;
  readonly assessment_status?: AssessmentStatus;
  readonly evidence_items?: readonly (CandidateVacancyEvidenceItem)[];
  readonly uncertainty_notes?: readonly (string)[];
}

export interface OpenApiPathMethods {
  readonly "/api/openapi.json": "GET";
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
  readonly "/api/companies/": "GET";
  readonly "/api/companies/{company_id}/": "GET";
  readonly "/api/vacancies/": "GET";
  readonly "/api/vacancies/jooble/": "GET";
  readonly "/api/vacancies/{vacancy_id}/": "GET";
  readonly "/api/candidate/profile/": "GET" | "PATCH";
  readonly "/api/candidate/vacancies/{vacancy_id}/match/": "POST";
  readonly "/api/candidate/skill-gaps/": "POST";
  readonly "/api/candidate/applications/": "GET" | "POST";
  readonly "/api/candidate/applications/{application_id}/": "GET";
  readonly "/api/candidate/documents/": "GET" | "POST";
  readonly "/api/candidate/documents/{document_id}/": "GET" | "DELETE";
  readonly "/api/candidate/favorites/": "GET" | "POST";
  readonly "/api/candidate/favorites/{vacancy_id}/": "DELETE";
  readonly "/api/candidate/saved-searches/": "GET" | "POST";
  readonly "/api/candidate/saved-searches/{saved_search_id}/": "PATCH" | "DELETE";
  readonly "/api/notifications/": "GET";
  readonly "/api/notifications/{notification_id}/": "PATCH";
  readonly "/api/interviews/": "GET";
  readonly "/api/interviews/{interview_id}/": "GET";
  readonly "/api/interviews/{interview_id}/respond/": "POST";
  readonly "/api/employer/companies/": "GET" | "POST";
  readonly "/api/employer/companies/{company_id}/": "GET" | "PATCH";
  readonly "/api/employer/companies/{company_id}/memberships/": "GET" | "POST";
  readonly "/api/employer/companies/{company_id}/memberships/{membership_id}/": "DELETE";
  readonly "/api/employer/companies/{company_id}/verification/": "POST";
  readonly "/api/employer/companies/{company_id}/vacancies/": "GET" | "POST";
  readonly "/api/employer/companies/{company_id}/vacancies/{vacancy_id}/": "GET" | "PATCH";
  readonly "/api/employer/companies/{company_id}/vacancies/{vacancy_id}/submit/": "POST";
  readonly "/api/employer/companies/{company_id}/applications/": "GET";
  readonly "/api/employer/companies/{company_id}/applications/{application_id}/cv/": "GET";
  readonly "/api/employer/companies/{company_id}/applications/{application_id}/status/": "POST";
  readonly "/api/employer/companies/{company_id}/applications/{application_id}/interviews/": "POST";
  readonly "/api/employer/companies/{company_id}/interviews/{interview_id}/": "PATCH";
  readonly "/api/employer/companies/{company_id}/interviews/{interview_id}/cancel/": "POST";
  readonly "/api/employer/companies/{company_id}/candidates/{user_id}/profile/": "GET";
  readonly "/api/admin/employer-verifications/": "GET";
  readonly "/api/admin/employer-verifications/{company_id}/approve/": "POST";
  readonly "/api/admin/employer-verifications/{company_id}/reject/": "POST";
  readonly "/api/admin/vacancies/pending/": "GET";
  readonly "/api/admin/vacancies/{vacancy_id}/": "GET";
  readonly "/api/admin/vacancies/{vacancy_id}/approve/": "POST";
  readonly "/api/admin/vacancies/{vacancy_id}/reject/": "POST";
  readonly "/api/admin/dashboard/summary/": "GET";
  readonly "/api/admin/dashboard/users/": "GET";
  readonly "/api/admin/dashboard/employers/": "GET";
  readonly "/api/admin/dashboard/vacancies/": "GET";
  readonly "/api/calendar/connections/": "GET";
  readonly "/api/calendar/google/connect/": "GET";
  readonly "/api/calendar/google/callback/": "GET";
  readonly "/api/calendar/google/disconnect/": "DELETE";
  readonly "/api/calendar/google/retry/": "POST";
  readonly "/api/calendar/microsoft/connect/": "GET";
  readonly "/api/calendar/microsoft/callback/": "GET";
  readonly "/api/calendar/microsoft/disconnect/": "DELETE";
  readonly "/api/calendar/microsoft/retry/": "POST";
}

export type DocumentedApiPath = keyof OpenApiPathMethods;
