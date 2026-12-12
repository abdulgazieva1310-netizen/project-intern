import type { PublicVacancyListItem } from "./publicVacancyApi.js";

export type CandidateDocument = {
  id: number;
  filename: string;
  content_type: string;
  size: number;
  created_at: string;
  updated_at: string;
};
export type CandidateApplication = {
  id: number;
  status: string;
  submitted_at: string;
  vacancy: PublicVacancyListItem;
  cv_document: Pick<CandidateDocument, "id" | "filename" | "content_type" | "size">;
  portfolio_links: string[];
  supporting_documents: Array<Pick<CandidateDocument, "id" | "filename" | "content_type" | "size">>;
};
export function loadCandidateDocuments(): Promise<CandidateDocument[]>;
export function uploadCandidateDocument(file: File): Promise<CandidateDocument>;
export function loadCandidateApplications(): Promise<{ count: number; results: CandidateApplication[] }>;
export function submitCandidateApplication(payload: {
  vacancy_id: number;
  cv_document_id: number;
  portfolio_links: string[];
  supporting_document_ids: number[];
}): Promise<CandidateApplication>;
export function formatApplicationError(error: unknown): string;
