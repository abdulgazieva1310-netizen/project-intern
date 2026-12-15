import fs from "node:fs";
import path from "node:path";
import { expect } from "@playwright/test";
import type { APIResponse, BrowserContext, Page } from "@playwright/test";

export interface SeedManifest {
  readonly run_id: string;
  readonly domain: string;
  readonly users: {
    readonly admin: { readonly id: number; readonly email: string };
    readonly candidate_other: { readonly id: number; readonly email: string };
    readonly employer_primary: { readonly id: number; readonly email: string };
    readonly employer_unrelated: { readonly id: number; readonly email: string };
    readonly employer_baseline: { readonly id: number; readonly email: string };
  };
  readonly companies: {
    readonly baseline: { readonly id: number; readonly name: string };
    readonly unrelated: { readonly id: number; readonly name: string };
  };
  readonly vacancies: {
    readonly primary: { readonly id: number; readonly title: string };
    readonly secondary: { readonly id: number; readonly title: string };
    readonly ats_external: {
      readonly id: number;
      readonly title: string;
      readonly source_name: string;
      readonly source_url: string;
    };
  };
}

export function loadSeedManifest(): SeedManifest {
  const seedPath = process.env.E2E_SEED_FILE || path.resolve(process.cwd(), ".seed.json");
  if (!fs.existsSync(seedPath)) {
    throw new Error(
      `E2E seed manifest not found at ${seedPath}. Run manage.py seed_e2e and write its JSON output there first.`,
    );
  }
  return JSON.parse(fs.readFileSync(seedPath, "utf-8")) as SeedManifest;
}

export function getE2EPassword(): string {
  const password = process.env.E2E_PASSWORD;
  if (!password || password.length < 8) {
    throw new Error("E2E_PASSWORD must be set (at least 8 characters) when running Playwright E2E.");
  }
  return password;
}

export function getMailDir(): string {
  return process.env.E2E_MAIL_DIR || path.resolve(process.cwd(), ".mail");
}

/**
 * Construct a minimal structurally valid PDF matching domain/document_api.py:_is_pdf
 * with a Type1 Helvetica font resource so pypdf extracts `markerText` cleanly in #78 CV tests.
 */
export function buildSyntheticPdf(markerText = "Synthetic InternRadar CV"): Buffer {
  const textLines = markerText
    .split(/\r?\n/)
    .map((line) => `(${line.replace(/[()\\]/g, "")}) Tj`)
    .join("\nT*\n");
  const header = "%PDF-1.4\n";
  const obj1 = "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n";
  const obj2 = "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n";
  const obj3 =
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>\nendobj\n";
  const streamBody = `BT /F1 12 Tf 14 TL 40 720 Td\n${textLines}\nET\n`;
  const obj4 = `4 0 obj\n<< /Length ${Buffer.byteLength(streamBody, "utf-8")} >>\nstream\n${streamBody}endstream\nendobj\n`;
  const obj5 = "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n";

  const objects = [obj1, obj2, obj3, obj4, obj5];
  const offsets: number[] = [];
  let body = header;
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, "utf-8"));
    body += obj;
  }

  const xrefOffset = Buffer.byteLength(body, "utf-8");
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    xref += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(body + xref + trailer, "utf-8");
}

/**
 * Construct a structurally valid PDF containing no extractable text stream (simulating an
 * image-only scan) so live CV assessment exercises the insufficient_evidence path (#78).
 */
export function buildUnreadableSyntheticPdf(): Buffer {
  const header = "%PDF-1.4\n";
  const obj1 = "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n";
  const obj2 = "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n";
  const obj3 = "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] >>\nendobj\n";

  const objects = [obj1, obj2, obj3];
  const offsets: number[] = [];
  let body = header;
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, "utf-8"));
    body += obj;
  }

  const xrefOffset = Buffer.byteLength(body, "utf-8");
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    xref += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(body + xref + trailer, "utf-8");
}

function decodeQuotedPrintable(input: string): string {
  return input
    .replace(/=\r?\n/g, "")
    .replace(/=([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

/**
 * Poll the isolated Django file-based email directory for a message addressed to `recipientEmail`
 * containing a link matching `pathPattern` (e.g., `/auth/verify-email?token=...`).
 */
export async function waitForEmailLink(
  recipientEmail: string,
  pathPattern: RegExp,
  timeoutMs = 15_000,
): Promise<string> {
  const mailDir = getMailDir();
  const normalizedRecipient = recipientEmail.toLowerCase();
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (fs.existsSync(mailDir)) {
      const files = fs
        .readdirSync(mailDir)
        .map((name) => {
          const full = path.join(mailDir, name);
          return { full, mtimeMs: fs.statSync(full).mtimeMs };
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs || b.full.localeCompare(a.full));

      for (const file of files) {
        const raw = fs.readFileSync(file.full, "utf-8");
        const decoded = decodeQuotedPrintable(raw);
        if (!decoded.toLowerCase().includes(`to: ${normalizedRecipient}`)) {
          continue;
        }
        const match = decoded.match(pathPattern);
        if (match) {
          return match[0];
        }
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  throw new Error(
    `Timed out waiting for email to ${recipientEmail} matching ${pathPattern} in ${mailDir}`,
  );
}

export function uniqueTag(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export async function signInViaUi(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/auth/sign-in");
  await expect(page.getByRole("heading", { level: 1, name: /sign in to internradar/i })).toBeVisible();
  await page.getByLabel("Email address").fill(email);
  await page.locator("#signin-password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/auth\/sign-in/);
}

/**
 * Register a fresh synthetic user through the browser UI, confirm their email via the
 * real verification link written to the isolated E2E mailbox, and sign them in.
 */
export async function registerVerifyAndSignInViaUi(
  page: Page,
  options: { email: string; password: string; role: "candidate" | "employer" },
): Promise<void> {
  const registerUrl = options.role === "employer" ? "/auth/register?role=employer" : "/auth/register";
  await page.goto(registerUrl);
  await expect(page.getByRole("heading", { level: 1, name: /create your account/i })).toBeVisible();

  await page.locator(`input[name="role"][value="${options.role}"]`).check();
  await page.getByLabel("Email address").fill(options.email);
  await page.locator("#register-password").fill(options.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText(/check your email to verify your account/i)).toBeVisible();

  const verificationUrl = await waitForEmailLink(
    options.email,
    /https?:\/\/[^\s]+\/auth\/verify-email\?token=[^\s]+/,
  );
  const parsed = new URL(verificationUrl);
  await page.goto(`${parsed.pathname}${parsed.search}`);
  await expect(page.getByRole("heading", { level: 1, name: /verify your email/i })).toBeVisible();
  await expect(page.getByLabel(/one-time verification token/i)).not.toHaveValue("");

  await page.getByRole("button", { name: "Confirm email" }).click();
  await expect(page.getByText(/email verified/i)).toBeVisible();

  await signInViaUi(page, options.email, options.password);
}

/**
 * Send an authenticated API request using a Playwright BrowserContext's session cookies,
 * automatically obtaining a fresh CSRF token for unsafe methods.
 */
export async function apiWithSession(
  context: BrowserContext,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  urlPath: string,
  data?: unknown,
): Promise<APIResponse> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (method !== "GET") {
    const csrfResp = await context.request.get("/api/auth/csrf/");
    expect(csrfResp.ok(), `CSRF fetch failed with HTTP ${csrfResp.status()}`).toBeTruthy();
    const { csrfToken } = (await csrfResp.json()) as { csrfToken: string };
    headers["X-CSRFToken"] = csrfToken;
  }

  return context.request.fetch(urlPath, {
    method,
    headers,
    ...(data !== undefined ? { data } : {}),
  });
}
