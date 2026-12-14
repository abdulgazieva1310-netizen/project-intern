import { expect, test } from "@playwright/test";
import {
  apiWithSession,
  buildSyntheticPdf,
  getE2EPassword,
  loadSeedManifest,
  signInViaUi,
  waitForEmailLink,
} from "../helpers/fixtures.ts";

test.describe("Candidate journey and isolation (#31, #63)", () => {
  test("candidate signs up, verifies email, uploads CV, evaluates fit, applies, tracks status, and is isolated from other candidates", async ({
    browser,
  }) => {
    const manifest = loadSeedManifest();
    const password = getE2EPassword();
    const candidateAEmail = `candidate-a-${manifest.run_id}-${Date.now()}@${manifest.domain}`;
    const cvFilename = `candidate-a-cv-${manifest.run_id}.pdf`;
    const portfolioUrl = `https://github.com/internradar-e2e-${manifest.run_id}`;

    const candidateAContext = await browser.newContext();
    const candidateBContext = await browser.newContext();

    let uploadedCvId = 0;
    let createdApplicationId = 0;

    try {
      const page = await candidateAContext.newPage();

      await test.step("1. Candidate A registers via UI and confirms email via real verification link", async () => {
        await page.goto("/auth/register");
        await expect(page.getByRole("heading", { level: 1, name: /create your account/i })).toBeVisible();

        await page.locator('input[name="role"][value="candidate"]').check();
        await page.getByLabel("Email address").fill(candidateAEmail);
        await page.locator("#register-password").fill(password);
        await page.getByRole("button", { name: "Create account" }).click();

        await expect(page.getByText(/check your email to verify your account/i)).toBeVisible();

        const verificationUrl = await waitForEmailLink(
          candidateAEmail,
          /https?:\/\/[^\s]+\/auth\/verify-email\?token=[^\s]+/,
        );
        const parsed = new URL(verificationUrl);
        await page.goto(`${parsed.pathname}${parsed.search}`);
        await expect(page.getByRole("heading", { level: 1, name: /verify your email/i })).toBeVisible();
        await expect(page.getByLabel(/one-time verification token/i)).not.toHaveValue("");

        await page.getByRole("button", { name: "Confirm email" }).click();
        await expect(page.getByText(/email verified/i)).toBeVisible();

        await signInViaUi(page, candidateAEmail, password);
        await expect(page).toHaveURL(/\/vacancies/);
      });

      await test.step("2. Candidate A updates skills/privacy and uploads a valid synthetic PDF CV (rejecting invalid file)", async () => {
        await page.goto("/candidate/profile");
        await expect(
          page.getByRole("heading", { level: 1, name: /candidate profile & cvs/i }),
        ).toBeVisible();

        await page.getByLabel(/skills \(used for fit assessment\)/i).fill("Python");
        await page.getByRole("button", { name: "Add", exact: true }).click();
        await page.getByLabel(/skills \(used for fit assessment\)/i).fill("SQL");
        await page.getByRole("button", { name: "Add", exact: true }).click();
        await page.getByRole("button", { name: /save profile changes/i }).click();
        await expect(page.getByText(/profile saved/i)).toBeVisible();

        await page.getByRole("tab", { name: /private cv vault/i }).click();

        // Invalid spoofed PDF is rejected cleanly with an error alert
        await page.locator("#cv-upload-input").setInputFiles({
          name: "spoofed.pdf",
          mimeType: "application/pdf",
          buffer: Buffer.from("not a real pdf document", "utf-8"),
        });
        await expect(page.getByRole("alert")).toContainText(/valid pdf or docx/i);

        // Valid synthetic PDF is accepted and stored in private MinIO bucket
        const uploadResponsePromise = page.waitForResponse(
          (res) =>
            res.url().endsWith("/api/candidate/documents/") &&
            res.request().method() === "POST" &&
            res.status() === 201,
        );
        await page.locator("#cv-upload-input").setInputFiles({
          name: cvFilename,
          mimeType: "application/pdf",
          buffer: buildSyntheticPdf(`Candidate A ${manifest.run_id}`),
        });
        const uploadResp = await uploadResponsePromise;
        const uploadedDoc = (await uploadResp.json()) as { id: number; filename: string };
        uploadedCvId = uploadedDoc.id;
        expect(uploadedCvId).toBeGreaterThan(0);

        await expect(page.getByText(cvFilename, { exact: true })).toBeVisible();

        // Verify Candidate A can stream their own CV bytes
        const selfDownload = await apiWithSession(
          candidateAContext,
          "GET",
          `/api/candidate/documents/${uploadedCvId}/`,
        );
        expect(selfDownload.status()).toBe(200);
        expect(selfDownload.headers()["content-type"]).toContain("application/pdf");
        expect((await selfDownload.body()).subarray(0, 5).toString("utf-8")).toBe("%PDF-");
      });

      await test.step("3. Candidate A tests search empty state, error/retry with retained inputs, and opens approved vacancy", async () => {
        await page.goto("/vacancies");
        await expect(page.getByRole("heading", { level: 1, name: /search it vacancies/i })).toBeVisible();

        // Empty state + Clear filters recovery
        await page.getByLabel("Keyword").fill(`NoMatchingRole-${manifest.run_id}-XYZ`);
        await page.getByRole("button", { name: "Apply filters" }).click();
        await expect(page.getByText(/no matching vacancies/i)).toBeVisible();
        await page.getByRole("button", { name: "Clear filters" }).last().click();
        await expect(page.getByText(manifest.vacancies.primary.title)).toBeVisible();

        // Search error state retains entered keyword & filter and recovers on Retry
        let failOnce = true;
        await page.route("**/api/vacancies/?*", async (route) => {
          if (failOnce) {
            failOnce = false;
            await route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({ detail: "Temporary search outage." }),
            });
            return;
          }
          await route.continue();
        });

        await page.getByLabel("Keyword").fill("Backend Python");
        await page.getByLabel("Work format").selectOption("on_site");
        await page.getByLabel("Opportunity type").selectOption("internship");
        await page.getByRole("button", { name: "Apply filters" }).click();

        await expect(page.getByRole("alert")).toContainText(/could not load search results/i);
        await expect(page.getByLabel("Keyword")).toHaveValue("Backend Python");
        await expect(page.getByLabel("Work format")).toHaveValue("on_site");

        await page.getByRole("button", { name: "Retry" }).click();
        await page.unroute("**/api/vacancies/?*");

        const targetVacancyLink = page.getByRole("link", {
          name: manifest.vacancies.primary.title,
          exact: true,
        });
        await expect(targetVacancyLink).toBeVisible();
        await targetVacancyLink.click();

        await expect(
          page.getByRole("heading", { level: 1, name: manifest.vacancies.primary.title }),
        ).toBeVisible();
      });

      await test.step("4. Vacancy detail shows AI transparency notice, survives fit error, and runs rule-based match", async () => {
        await expect(page.getByText(/what data is used/i)).toBeVisible();

        let failMatchOnce = true;
        await page.route("**/api/candidate/vacancies/*/match/", async (route) => {
          if (failMatchOnce) {
            failMatchOnce = false;
            await route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({ detail: "Matcher temporarily unavailable." }),
            });
            return;
          }
          await route.continue();
        });

        await page.getByRole("button", { name: /check my fit/i }).click();
        await expect(page.getByRole("alert")).toContainText(/fit assessment unavailable/i);
        // Vacancy details and Apply CTA stay available during AI outage
        await expect(page.getByRole("link", { name: /apply with cv/i })).toBeVisible();

        await page.getByRole("button", { name: "Retry" }).click();
        await page.unroute("**/api/candidate/vacancies/*/match/");

        await expect(page.getByText(/rule-based/i)).toBeVisible();
        await expect(page.getByRole("list", { name: /matched skills/i })).toContainText("Python");
        await expect(page.getByRole("list", { name: /matched skills/i })).toContainText("SQL");
        await expect(page.getByRole("list", { name: /gaps to review/i })).toContainText("Django");
      });

      await test.step("5. Candidate A applies with CV (preserving form state on transient error) and tracks status across reload", async () => {
        await page.getByRole("link", { name: /apply with cv/i }).click();
        await expect(
          page.getByRole("heading", {
            level: 2,
            name: new RegExp(`apply to ${manifest.vacancies.primary.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i"),
          }),
        ).toBeVisible();

        await page.getByLabel(/portfolio or github links/i).fill(portfolioUrl);

        // Simulate transient submission failure and assert portfolio input is retained
        let failSubmitOnce = true;
        await page.route("**/api/candidate/applications/", async (route) => {
          if (route.request().method() === "POST" && failSubmitOnce) {
            failSubmitOnce = false;
            await route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({ detail: "Temporary submission error." }),
            });
            return;
          }
          await route.continue();
        });

        await page.getByRole("button", { name: /submit application/i }).click();
        await expect(page.getByRole("alert")).toContainText(/temporary submission error/i);
        await expect(page.getByLabel(/portfolio or github links/i)).toHaveValue(portfolioUrl);

        await page.unroute("**/api/candidate/applications/");
        const createAppPromise = page.waitForResponse(
          (res) =>
            res.url().endsWith("/api/candidate/applications/") &&
            res.request().method() === "POST" &&
            res.status() === 201,
        );
        await page.getByRole("button", { name: /submit application/i }).click();
        const appResp = await createAppPromise;
        const createdApp = (await appResp.json()) as { id: number; status: string };
        createdApplicationId = createdApp.id;
        expect(createdApplicationId).toBeGreaterThan(0);

        await expect(page.getByText(/application submitted/i)).toBeVisible();
        await expect(
          page.getByRole("link", { name: manifest.vacancies.primary.title, exact: true }),
        ).toBeVisible();

        // Direct SPA reload on protected route preserves session and tracker state
        await page.reload();
        await expect(
          page.getByRole("link", { name: manifest.vacancies.primary.title, exact: true }),
        ).toBeVisible();
        await page.getByRole("button", { name: "Status history" }).first().click();
        await expect(page.locator(".status-timeline")).toContainText("Applied");

        // Duplicate application returns 409 Conflict
        const dupResp = await apiWithSession(candidateAContext, "POST", "/api/candidate/applications/", {
          vacancy_id: manifest.vacancies.primary.id,
          cv_document_id: uploadedCvId,
          portfolio_links: [],
          supporting_document_ids: [],
        });
        expect(dupResp.status()).toBe(409);

        // Candidate A received application_submitted notification
        const notifResp = await apiWithSession(candidateAContext, "GET", "/api/notifications/");
        expect(notifResp.status()).toBe(200);
        const notifBody = (await notifResp.json()) as {
          results: Array<{ event_type: string; application_id: number | null }>;
        };
        expect(
          notifBody.results.some(
            (n) =>
              n.event_type === "application_submitted" && n.application_id === createdApplicationId,
          ),
        ).toBe(true);
      });

      await test.step("6. Different candidate cannot view Candidate A's application, CV, or notifications", async () => {
        const otherPage = await candidateBContext.newPage();
        await signInViaUi(otherPage, manifest.users.candidate_other.email, password);

        await otherPage.goto("/candidate/applications");
        await expect(otherPage.getByText(/no applications submitted yet/i)).toBeVisible();
        await expect(otherPage.getByText(manifest.vacancies.primary.title)).toHaveCount(0);

        // Direct API probes for Candidate A's application and CV must fail with 404
        const otherAppResp = await apiWithSession(
          candidateBContext,
          "GET",
          `/api/candidate/applications/${createdApplicationId}/`,
        );
        expect(otherAppResp.status()).toBe(404);

        const otherCvResp = await apiWithSession(
          candidateBContext,
          "GET",
          `/api/candidate/documents/${uploadedCvId}/`,
        );
        expect(otherCvResp.status()).toBe(404);

        // Candidate B must not receive Candidate A's notifications
        const otherNotifsResp = await apiWithSession(candidateBContext, "GET", "/api/notifications/");
        expect(otherNotifsResp.status()).toBe(200);
        const otherNotifs = (await otherNotifsResp.json()) as {
          results: Array<{ application_id: number | null }>;
        };
        expect(otherNotifs.results.some((n) => n.application_id === createdApplicationId)).toBe(false);
      });
    } finally {
      await candidateAContext.close();
      await candidateBContext.close();
    }
  });
});
