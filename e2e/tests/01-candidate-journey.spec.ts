import { expect, test } from "@playwright/test";
import {
  apiWithSession,
  buildSyntheticPdf,
  getE2EPassword,
  loadSeedManifest,
  registerVerifyAndSignInViaUi,
  signInViaUi,
  uniqueTag,
  waitForEmailLink,
} from "../helpers/fixtures.ts";

test.describe("Candidate journey and isolation (#31, #63)", () => {
  test("candidate signs up, verifies email, uploads CV, evaluates fit, applies, tracks status, resets password, and is isolated from other candidates", async ({
    browser,
  }) => {
    const manifest = loadSeedManifest();
    const password = getE2EPassword();
    const attempt = uniqueTag(manifest.run_id);
    const candidateAEmail = `cand-a-${attempt}@${manifest.domain}`;
    const candidateBEmail = `cand-b-${attempt}@${manifest.domain}`;
    const vaultCvFilename = `cand-a-vault-${attempt}.pdf`;
    const applyCvFilename = `cand-a-apply-${attempt}.pdf`;
    const portfolioUrl = `https://github.com/internradar-e2e-${attempt}`;

    const candidateAContext = await browser.newContext();
    const candidateBContext = await browser.newContext();

    let attachedCvId = 0;
    let createdApplicationId = 0;
    let candidateANotifId = 0;

    try {
      const page = await candidateAContext.newPage();

      await test.step("1. Candidate A registers via UI, confirms email via real link, and signs in", async () => {
        await registerVerifyAndSignInViaUi(page, {
          email: candidateAEmail,
          password,
          role: "candidate",
        });
        await expect(page).toHaveURL(/\/vacancies/);
      });

      await test.step("2. Candidate A updates profile skills and uploads a valid PDF CV (rejecting invalid file)", async () => {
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

        // Valid synthetic PDF is accepted and stored in private object storage
        const uploadResponsePromise = page.waitForResponse(
          (res) =>
            res.url().endsWith("/api/candidate/documents/") &&
            res.request().method() === "POST" &&
            res.status() === 201,
        );
        await page.locator("#cv-upload-input").setInputFiles({
          name: vaultCvFilename,
          mimeType: "application/pdf",
          buffer: buildSyntheticPdf(`Candidate A Vault ${attempt}`),
        });
        const uploadedDoc = (await (await uploadResponsePromise).json()) as { id: number };
        expect(uploadedDoc.id).toBeGreaterThan(0);

        await expect(page.getByText(vaultCvFilename, { exact: true })).toBeVisible();

        // Verify Candidate A can stream their own CV bytes
        const selfDownload = await apiWithSession(
          candidateAContext,
          "GET",
          `/api/candidate/documents/${uploadedDoc.id}/`,
        );
        expect(selfDownload.status()).toBe(200);
        expect(selfDownload.headers()["content-type"]).toContain("application/pdf");
        expect((await selfDownload.body()).subarray(0, 5).toString("utf-8")).toBe("%PDF-");
      });

      await test.step("3. Candidate A verifies search loading, empty state, error/retry with retained inputs, and opens approved vacancy", async () => {
        await page.goto("/vacancies");
        await expect(page.getByRole("heading", { level: 1, name: /search it vacancies/i })).toBeVisible();

        // Empty state + Clear filters recovery
        await page.getByLabel("Keyword").fill(`NoMatchingRole-${attempt}-XYZ`);
        await page.getByRole("button", { name: "Apply filters" }).click();
        await expect(page.getByText(/no matching vacancies/i)).toBeVisible();
        await page.getByRole("button", { name: "Clear filters" }).last().click();
        await expect(page.getByText(manifest.vacancies.primary.title)).toBeVisible();

        // Search error state retains entered keyword & filter; Retry shows loading indicator then recovers
        let searchPhase: "fail" | "delay" | "pass" = "fail";
        await page.route("**/api/vacancies/?*", async (route) => {
          if (searchPhase === "fail") {
            searchPhase = "delay";
            await route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({ detail: "Temporary search outage." }),
            });
            return;
          }
          if (searchPhase === "delay") {
            searchPhase = "pass";
            await new Promise((resolve) => setTimeout(resolve, 250));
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
        await expect(page.getByRole("progressbar", { name: /searching vacancies/i })).toBeVisible();

        const targetVacancyLink = page.getByRole("link", {
          name: manifest.vacancies.primary.title,
          exact: true,
        });
        await expect(targetVacancyLink).toBeVisible();
        await page.unroute("**/api/vacancies/?*");
        await targetVacancyLink.click();

        await expect(
          page.getByRole("heading", { level: 1, name: manifest.vacancies.primary.title }),
        ).toBeVisible();
      });

      await test.step("4. Vacancy detail shows AI transparency notice, survives fit error, shows loading/busy state on retry, and runs rule-based match", async () => {
        await expect(page.getByText(/what data is used/i)).toBeVisible();

        let matchPhase: "fail" | "hold" | "pass" = "fail";
        let releaseMatch!: () => void;
        const matchGate = new Promise<void>((resolve) => {
          releaseMatch = resolve;
        });
        await page.route("**/api/candidate/vacancies/*/match/", async (route) => {
          if (matchPhase === "fail") {
            matchPhase = "hold";
            await route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({ detail: "Matcher temporarily unavailable." }),
            });
            return;
          }
          if (matchPhase === "hold") {
            matchPhase = "pass";
            await matchGate;
          }
          await route.continue();
        });

        await page.getByRole("button", { name: /check my fit/i }).click();
        await expect(page.getByRole("alert")).toContainText(/fit assessment unavailable/i);
        // Vacancy details and Apply CTA stay available during AI outage
        await expect(page.getByRole("link", { name: /apply with cv/i })).toBeVisible();

        await page.getByRole("button", { name: "Retry" }).click();
        await expect(page.getByRole("progressbar", { name: /analyzing fit/i })).toBeVisible();
        await expect(page.getByRole("button", { name: /check my fit/i })).toBeDisabled();
        await expect(page.getByRole("button", { name: /check my fit/i })).toHaveAttribute(
          "aria-busy",
          "true",
        );
        releaseMatch();

        await expect(page.getByText(/rule-based/i)).toBeVisible();
        await page.unroute("**/api/candidate/vacancies/*/match/");
        await expect(page.getByRole("list", { name: /matched skills/i })).toContainText("Python");
        await expect(page.getByRole("list", { name: /matched skills/i })).toContainText("SQL");
        await expect(page.getByRole("list", { name: /gaps to review/i })).toContainText("Django");
      });

      await test.step("5. Candidate A recovers from CV upload and application submission errors, tracks status, and sees attached CV deletion blocked", async () => {
        await page.getByRole("link", { name: /apply with cv/i }).click();
        await expect(
          page.getByRole("heading", {
            level: 2,
            name: new RegExp(
              `apply to ${manifest.vacancies.primary.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
              "i",
            ),
          }),
        ).toBeVisible();

        await page.getByLabel(/portfolio or github links/i).fill(portfolioUrl);

        // Simulate CV upload failure and confirm portfolio links are retained + Retry succeeds
        let failUploadOnce = true;
        await page.route("**/api/candidate/documents/", async (route) => {
          if (route.request().method() === "POST" && failUploadOnce) {
            failUploadOnce = false;
            await route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({ detail: "Storage temporarily unavailable." }),
            });
            return;
          }
          await route.continue();
        });

        await page.locator('input[aria-label="Upload PDF or DOCX CV"]').setInputFiles({
          name: applyCvFilename,
          mimeType: "application/pdf",
          buffer: buildSyntheticPdf(`Candidate A Apply ${attempt}`),
        });
        await expect(page.getByRole("alert")).toContainText(/storage temporarily unavailable/i);
        await expect(page.getByLabel(/portfolio or github links/i)).toHaveValue(portfolioUrl);

        await page.unroute("**/api/candidate/documents/");
        const retryUploadDone = page.waitForResponse(
          (res) =>
            res.url().endsWith("/api/candidate/documents/") &&
            res.request().method() === "POST" &&
            res.status() === 201,
        );
        await page.getByRole("button", { name: "Retry" }).click();
        attachedCvId = ((await (await retryUploadDone).json()) as { id: number }).id;
        expect(attachedCvId).toBeGreaterThan(0);

        // Simulate transient 503 and invalid-CSRF failures on application submission, retaining portfolio input
        let submitPhase: "error503" | "csrf403" | "pass" = "error503";
        await page.route("**/api/candidate/applications/", async (route) => {
          if (route.request().method() === "POST" && submitPhase === "error503") {
            submitPhase = "csrf403";
            await route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({ detail: "Temporary submission error." }),
            });
            return;
          }
          if (route.request().method() === "POST" && submitPhase === "csrf403") {
            submitPhase = "pass";
            await route.fulfill({
              status: 403,
              contentType: "application/json",
              body: JSON.stringify({ detail: "CSRF Failed: CSRF token from the 'X-Csrftoken' HTTP header incorrect." }),
            });
            return;
          }
          await route.continue();
        });

        await page.getByRole("button", { name: /submit application/i }).click();
        await expect(page.getByRole("alert")).toContainText(/temporary submission error/i);
        await expect(page.getByLabel(/portfolio or github links/i)).toHaveValue(portfolioUrl);

        await page.getByRole("button", { name: /submit application/i }).click();
        await expect(page.getByRole("alert")).toContainText(/security check failed/i);
        await expect(page.getByLabel(/portfolio or github links/i)).toHaveValue(portfolioUrl);
        await page.unroute("**/api/candidate/applications/");

        // Simulate real expired session cookie: Django rejects with 403 unauthenticated,
        // form preserves entered portfolio links, re-signing in another tab allows clean retry
        await candidateAContext.clearCookies({ name: "sessionid" });
        await page.getByRole("button", { name: /submit application/i }).click();
        await expect(page.getByRole("alert")).toContainText(/sign in again with the same account/i);
        await expect(page.getByLabel(/portfolio or github links/i)).toHaveValue(portfolioUrl);

        const reauthPage = await candidateAContext.newPage();
        try {
          await signInViaUi(reauthPage, candidateAEmail, password);
          await expect(reauthPage).toHaveURL(/\/vacancies/);
        } finally {
          await reauthPage.close();
        }

        // Verify in-flight duplicate-submission prevention (disabled + aria-busy) while POST is pending
        let postAttempts = 0;
        let releaseSubmit!: () => void;
        const submitGate = new Promise<void>((resolve) => {
          releaseSubmit = resolve;
        });
        await page.route("**/api/candidate/applications/", async (route) => {
          if (route.request().method() === "POST") {
            postAttempts += 1;
            await submitGate;
          }
          await route.continue();
        });

        const createAppPromise = page.waitForResponse(
          (res) =>
            res.url().endsWith("/api/candidate/applications/") &&
            res.request().method() === "POST" &&
            res.status() === 201,
        );
        const submitBtn = page.getByRole("button", { name: /submit application/i });
        await submitBtn.click();
        await expect(submitBtn).toBeDisabled();
        await expect(submitBtn).toHaveAttribute("aria-busy", "true");
        releaseSubmit();
        const createdApp = (await (await createAppPromise).json()) as { id: number; status: string };
        await page.unroute("**/api/candidate/applications/");
        expect(postAttempts).toBe(1);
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
          cv_document_id: attachedCvId,
          portfolio_links: [],
          supporting_document_ids: [],
        });
        expect(dupResp.status()).toBe(409);

        // Candidate A verifies application_submitted notification in the Notifications UI,
        // including error/retry recovery and read/unread toggle
        let failNotifsOnce = true;
        await page.route("**/api/notifications/", async (route) => {
          if (route.request().method() === "GET" && failNotifsOnce) {
            failNotifsOnce = false;
            await route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({ detail: "Temporary notifications error." }),
            });
            return;
          }
          await route.continue();
        });

        await page.getByRole("link", { name: "Notifications" }).first().click();
        await expect(page).toHaveURL(/\/notifications$/);
        await expect(page.getByRole("alert")).toContainText(/temporary notifications error/i);
        await page.unroute("**/api/notifications/");
        await page.getByRole("button", { name: "Retry" }).click();

        const submittedNotifCard = page.locator(
          'li[data-event-type="application_submitted"]',
        ).first();
        await expect(submittedNotifCard).toBeVisible();
        await expect(submittedNotifCard).toContainText(`Application #${createdApplicationId}`);
        await expect(submittedNotifCard).toContainText("Unread");
        candidateANotifId = Number(
          await submittedNotifCard.getAttribute("data-notification-id"),
        );
        expect(candidateANotifId).toBeGreaterThan(0);

        await submittedNotifCard.getByRole("button", { name: /mark as read/i }).click();
        await expect(submittedNotifCard.getByRole("button", { name: /mark as unread/i })).toBeVisible();
        await submittedNotifCard.getByRole("button", { name: /mark as unread/i }).click();
        await expect(submittedNotifCard.getByRole("button", { name: /mark as read/i })).toBeVisible();

        // Deleting a CV referenced by an application is blocked (409) in UI
        await page.goto("/candidate/profile");
        await page.getByRole("tab", { name: /private cv vault/i }).click();
        const attachedRow = page.locator("li", { hasText: applyCvFilename });
        await expect(attachedRow).toBeVisible();
        await attachedRow.getByRole("button", { name: "Delete" }).click();
        await expect(page.getByRole("alert")).toContainText(/attached to an application/i);
        await expect(page.getByText(applyCvFilename, { exact: true })).toBeVisible();
      });

      await test.step("6. Different candidate cannot view Candidate A's application, CV, or notifications", async () => {
        const otherPage = await candidateBContext.newPage();
        await registerVerifyAndSignInViaUi(otherPage, {
          email: candidateBEmail,
          password,
          role: "candidate",
        });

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
          `/api/candidate/documents/${attachedCvId}/`,
        );
        expect(otherCvResp.status()).toBe(404);

        // Candidate B must not see Candidate A's notifications in UI or mutate their read state
        await otherPage.goto("/notifications");
        await expect(otherPage.getByText(/no notifications yet/i)).toBeVisible();
        await expect(
          otherPage.locator(`li[data-notification-id="${candidateANotifId}"]`),
        ).toHaveCount(0);

        const crossNotifPatch = await apiWithSession(
          candidateBContext,
          "PATCH",
          `/api/notifications/${candidateANotifId}/`,
          { is_read: true },
        );
        expect(crossNotifPatch.status()).toBe(404);
      });

      await test.step("7. Sign-out clears session and password reset link works end to end", async () => {
        await page.getByRole("button", { name: "Sign out" }).first().click();
        await expect(page.getByRole("link", { name: "Sign in" }).first()).toBeVisible();

        const meResp = await apiWithSession(candidateAContext, "GET", "/api/auth/me/");
        expect(((await meResp.json()) as { authenticated: boolean }).authenticated).toBe(false);

        await page.goto("/auth/reset-password");
        await page.getByLabel("Email address").fill(candidateAEmail);
        await page.getByRole("button", { name: "Send recovery email" }).click();
        await expect(page.getByText(/recovery message has been sent/i)).toBeVisible();

        const resetUrl = await waitForEmailLink(
          candidateAEmail,
          /https?:\/\/[^\s]+\/auth\/reset-password\?token=[^\s]+/,
        );
        const parsedReset = new URL(resetUrl);
        const newPassword = `${password}-Rotated9`;

        await page.goto(`${parsedReset.pathname}${parsedReset.search}`);
        await expect(page.getByLabel(/one-time reset token/i)).not.toHaveValue("");
        await page.locator("#reset-new-password").fill(newPassword);
        await page.getByRole("button", { name: "Update password" }).click();
        await expect(page.getByText(/password reset/i)).toBeVisible();

        await signInViaUi(page, candidateAEmail, newPassword);
        await expect(page).toHaveURL(/\/vacancies/);
      });
    } finally {
      await candidateAContext.close();
      await candidateBContext.close();
    }
  });
});
