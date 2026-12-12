export interface VerificationSubmission {
  id: number;
  company_id: number;
  company_name: string;
  email: string;
  domain: string;
  submitted_by: string;
  submitted_at: string;
}

export function loadEmployerVerificationQueue(): Promise<VerificationSubmission[]>;
export function submitCompanyVerification(companyId: number, evidence: { email?: string; domain?: string }): Promise<VerificationSubmission>;
export function approveEmployerVerification(companyId: number): Promise<unknown>;
export function rejectEmployerVerification(companyId: number, reason: string): Promise<unknown>;
export function formatVerificationError(error: unknown): string;
