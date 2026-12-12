export type Account = { id: number; email: string; role: "candidate" | "employer" };
export type Session = { authenticated: boolean; user: Account | null };
export type Registration = { email: string; password: string; role: "candidate" | "employer" };
export type Credentials = { email: string; password: string };

export function currentSession(): Promise<Session>;
export function registerAccount(payload: Registration): Promise<Session>;
export function signInAccount(payload: Credentials): Promise<Session>;
export function signOutAccount(): Promise<Session>;
export function formatApiError(error: unknown): string;
