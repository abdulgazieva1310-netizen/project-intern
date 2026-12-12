export type CompanyLocation = { city: string; country: string };
export type CompanyPayload = {
  id?: number;
  name: string;
  description: string;
  website: string;
  size: string;
  headquarters_city: string;
  headquarters_country: string;
  locations: CompanyLocation[];
};
export type CompanyMembership = {
  id: number;
  email: string;
  role: "owner" | "admin" | "recruiter";
  is_active: boolean;
  created_at: string;
};
export function loadEmployerCompanies(): Promise<CompanyPayload[]>;
export function createEmployerCompany(company: CompanyPayload): Promise<CompanyPayload>;
export function saveEmployerCompany(id: number, company: CompanyPayload): Promise<CompanyPayload>;
export function loadCompanyMemberships(id: number): Promise<CompanyMembership[]>;
export function addCompanyMembership(id: number, email: string, role: string): Promise<CompanyMembership>;
export function deactivateCompanyMembership(companyId: number, membershipId: number): Promise<void>;
