/**
 * Centralized typed HTTP client for the InternRadar Django REST API.
 * Preserves Django session cookie authentication and X-CSRFToken verification.
 */

export type FieldErrors = Record<string, readonly string[]>;

export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;
  readonly fieldErrors: FieldErrors;
  readonly rawBody: unknown;

  constructor(
    status: number,
    message: string,
    options?: {
      detail?: string;
      fieldErrors?: FieldErrors;
      rawBody?: unknown;
    },
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = options?.detail ?? "";
    this.fieldErrors = options?.fieldErrors ?? {};
    this.rawBody = options?.rawBody;
  }

  get isUnauthenticated(): boolean {
    return this.status === 401 ||
      (this.status === 403 && this.detail === "Authentication credentials were not provided.");
  }

  get isForbidden(): boolean {
    return this.status === 403;
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }

  get isRateLimited(): boolean {
    return this.status === 429;
  }

  get isNetworkError(): boolean {
    return this.status === 0;
  }
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Skip automatic CSRF header fetch (safe GET requests do not need CSRF). */
  skipCsrf?: boolean;
}

const UNSAFE_METHODS = new Set(["POST", "PATCH", "DELETE"]);

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL?.trim() ?? "";
  return configured.replace(/\/+$/, "");
}

export function buildApiUrl(path: string): string {
  const base = getApiBaseUrl();
  if (!base) return path;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

function normalizeErrorBody(status: number, body: unknown): ApiError {
  const fieldErrors: FieldErrors = {};
  let detail = "";

  if (body && typeof body === "object" && !Array.isArray(body)) {
    for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
      if (key === "detail") {
        detail = Array.isArray(value) ? value.map(String).join(" ") : String(value ?? "");
      } else if (Array.isArray(value)) {
        fieldErrors[key] = value.map((item) =>
          typeof item === "string" ? item : JSON.stringify(item),
        );
      } else if (value != null) {
        fieldErrors[key] = [String(value)];
      }
    }
  }

  const fallback =
    status === 401
      ? "Please sign in to continue."
      : status === 403
        ? "You do not have permission to perform this action."
        : status === 404
          ? "The requested resource could not be found."
          : status === 429
            ? "Too many requests. Please wait a moment and try again."
            : "Something went wrong. Please try again.";

  const flatFieldMessage = Object.entries(fieldErrors)
    .flatMap(([field, messages]) => messages.map((msg) => `${field}: ${msg}`))
    .join(" ");

  const summary = detail || flatFieldMessage || fallback;
  return new ApiError(status, summary, { detail, fieldErrors, rawBody: body });
}

async function parseJsonSafe(response: Response): Promise<unknown> {
  if (response.status === 204) return null;
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function fetchCsrfToken(signal?: AbortSignal): Promise<string> {
  let response: Response;
  try {
    response = await fetch(buildApiUrl("/api/auth/csrf/"), {
      method: "GET",
      credentials: "include",
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new ApiError(0, "Could not reach the server. Check your connection and try again.");
  }

  const body = await parseJsonSafe(response);
  if (!response.ok || !body || typeof body !== "object" || typeof (body as { csrfToken?: unknown }).csrfToken !== "string") {
    throw normalizeErrorBody(response.status, body);
  }
  return (body as { csrfToken: string }).csrfToken;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(options.headers ?? {}),
  };

  if (UNSAFE_METHODS.has(method) && !options.skipCsrf) {
    headers["X-CSRFToken"] = await fetchCsrfToken(options.signal);
  }

  let bodyInit: BodyInit | undefined;
  if (options.body instanceof FormData) {
    bodyInit = options.body;
  } else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    bodyInit = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(buildApiUrl(path), {
      method,
      credentials: "include",
      headers,
      body: bodyInit,
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new ApiError(0, "Could not reach the server. Check your connection and try again.");
  }

  const parsed = await parseJsonSafe(response);
  if (!response.ok) {
    throw normalizeErrorBody(response.status, parsed);
  }
  return parsed as T;
}

export function formatApiError(error: unknown, fallback = "Something went wrong. Please try again."): string {
  if (error instanceof ApiError) {
    if (error.isUnauthenticated) {
      return "Sign in again with the same account in a new tab, then return here and retry.";
    }
    if (error.isForbidden && error.detail.startsWith("CSRF Failed:")) {
      return "The security check failed. Retry to request a fresh security token.";
    }
    return error.message || fallback;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}
