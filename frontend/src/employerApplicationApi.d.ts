export type EmployerApplication = {
  id: number;
  status: string;
  submitted_at: string;
  vacancy: { id: number; title: string; opportunity_type: string; city: string; country: string };
  candidate_profile: Record<string, unknown>;
  cv_document: { id: number; filename: string; content_type: string; size: number };
  portfolio_links: string[];
  supporting_documents: Array<{ id: number; filename: string; content_type: string; size: number }>;
};
export type EmployerApplicationPage = {
  count: number; page: number; page_size: number; next: number | null; previous: number | null;
  results: EmployerApplication[];
};
export function loadEmployerApplications(companyId: number, filters?: { status?: string; vacancyId?: string; page?: number }): Promise<EmployerApplicationPage>;
export function downloadEmployerApplicationCv(companyId: number, applicationId: number): Promise<Blob>;
export function updateEmployerApplicationStatus(companyId: number, applicationId: number, status: string): Promise<{ id: number; status: string }>;
export function formatEmployerApplicationError(error: unknown): string;
