export type Interview = {
  id: number;
  application_id: number;
  vacancy: { id: number; title: string };
  start_at: string;
  end_at: string;
  timezone_name: string;
  response_status: "pending" | "accepted" | "declined";
  meeting_url: string;
  location: string;
  notes: string;
  is_cancelled: boolean;
  cancelled_at: string | null;
};
export type InterviewPage = {
  count: number; page: number; page_size: number;
  next: number | null; previous: number | null; results: Interview[];
};
export function loadInterviews(options?: { applicationId?: number | string; startAfter?: string; startBefore?: string; page?: number; pageSize?: number }): Promise<InterviewPage>;
export function proposeInterview(companyId: number, applicationId: number, payload: Record<string, string>): Promise<Interview>;
export function updateInterview(companyId: number, interviewId: number, payload: Record<string, string>): Promise<Interview>;
export function cancelInterview(companyId: number, interviewId: number): Promise<Interview>;
export function respondToInterview(interviewId: number, responseStatus: "accepted" | "declined"): Promise<Interview>;
export function formatInterviewError(error: unknown): string;
