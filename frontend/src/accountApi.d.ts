export type Account = { id: number; email: string; role: "candidate" | "employer" | "administrator" };
export type Session = { authenticated: boolean; user: Account | null };
export type Registration = { email: string; password: string; role: "candidate" | "employer" };
export type Credentials = { email: string; password: string };

export function currentSession(): Promise<Session>;
export function registerAccount(payload: Registration): Promise<Session>;
export function signInAccount(payload: Credentials): Promise<Session>;
export function signOutAccount(): Promise<Session>;
export function formatApiError(error: unknown): string;
export function requestVerification(email: string): Promise<{ detail: string }>;
export function verifyEmail(token: string): Promise<{ detail: string }>;
export function requestPasswordReset(email: string): Promise<{ detail: string }>;
export function resetPassword(token: string, password: string): Promise<{ detail: string }>;
export type CandidateProfile = Record<string, unknown>;
export function loadCandidateProfile(): Promise<CandidateProfile>;
export function saveCandidateProfile(profile: Partial<CandidateProfile>): Promise<CandidateProfile>;
