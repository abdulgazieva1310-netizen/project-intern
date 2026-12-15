import { apiRequest } from "./httpClient.ts";
import type {
  DetailMessageResponse,
  RegisterPayload,
  SessionState,
  SignInPayload,
} from "./apiTypes.ts";

export function currentSession(signal?: AbortSignal): Promise<SessionState> {
  return apiRequest<SessionState>("/api/auth/me/", { method: "GET", signal });
}

export async function registerAccount(payload: RegisterPayload): Promise<SessionState> {
  await apiRequest("/api/auth/register/", { method: "POST", body: payload });
  return { authenticated: false, user: null };
}

export async function signInAccount(payload: SignInPayload): Promise<SessionState> {
  await apiRequest("/api/auth/sign-in/", { method: "POST", body: payload });
  return currentSession();
}

export async function signOutAccount(): Promise<SessionState> {
  await apiRequest("/api/auth/sign-out/", { method: "POST", body: {} });
  return currentSession();
}

export function requestVerification(email: string): Promise<DetailMessageResponse> {
  return apiRequest<DetailMessageResponse>("/api/auth/verification/request/", {
    method: "POST",
    body: { email },
  });
}

export function verifyEmail(token: string): Promise<DetailMessageResponse> {
  return apiRequest<DetailMessageResponse>("/api/auth/verification/confirm/", {
    method: "POST",
    body: { token },
  });
}

export function requestPasswordReset(email: string): Promise<DetailMessageResponse> {
  return apiRequest<DetailMessageResponse>("/api/auth/password-reset/request/", {
    method: "POST",
    body: { email },
  });
}

export function resetPassword(token: string, password: string): Promise<DetailMessageResponse> {
  return apiRequest<DetailMessageResponse>("/api/auth/password-reset/confirm/", {
    method: "POST",
    body: { token, password },
  });
}
