export interface PendingVacancy {
  id: number;
  company_id: number;
  company_name: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface VacancyModerationDecision {
  id: number;
  action: "approved" | "rejected";
  actor: string;
  decided_at: string;
  reason: string;
}

export interface AdminVacancyDetail {
  id: number;
  company_id: number;
  company_name: string;
  title: string;
  description: string;
  required_skills: string[];
  opportunity_type: string;
  experience_required: boolean;
  salary_min: string | null;
  salary_max: string | null;
  salary_currency: string;
  city: string;
  country: string;
  work_format: string;
  employment_type: string;
  application_deadline: string | null;
  english_requirement: string;
  position_count: number;
  status: string;
  moderation_reason: string;
  moderation_history: VacancyModerationDecision[];
  created_at: string;
  updated_at: string;
}

export function loadPendingVacancies(): Promise<PendingVacancy[]>;
export function loadAdminVacancyDetail(vacancyId: number): Promise<AdminVacancyDetail>;
export function approveVacancy(vacancyId: number): Promise<unknown>;
export function rejectVacancy(vacancyId: number, reason?: string): Promise<unknown>;
export function formatModerationError(error: unknown): string;
