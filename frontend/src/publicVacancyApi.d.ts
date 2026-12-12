export type PublicCompanySummary = { id: number; name: string };
export type PublicCompanyProfile = {
  id: number;
  name: string;
  description: string;
  website: string;
  size: string;
  headquarters_city: string;
  headquarters_country: string;
  locations: Array<{ city: string; country: string }>;
};
export type PublicVacancyListItem = {
  id: number;
  title: string;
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
  company: PublicCompanySummary;
};
export type PublicVacancyDetail = Omit<PublicVacancyListItem, "company"> & {
  company_id: number;
  description: string;
  required_skills: string[];
  company: PublicCompanyProfile;
};
export type PublicVacancyPage = {
  count: number;
  page: number;
  page_size: number;
  next: number | null;
  previous: number | null;
  results: PublicVacancyListItem[];
};
export function loadPublicVacancies(params?: URLSearchParams | Record<string, string | number | boolean>): Promise<PublicVacancyPage>;
export function loadPublicVacancy(vacancyId: number): Promise<PublicVacancyDetail>;
export function loadPublicCompany(companyId: number): Promise<PublicCompanyProfile>;
export function formatPublicVacancyError(error: unknown): string;
