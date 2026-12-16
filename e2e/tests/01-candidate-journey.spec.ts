import { expect, test } from "@playwright/test";
import {
  apiWithSession,
  buildSyntheticPdf,
  buildUnreadableSyntheticPdf,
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

  test("synthetic ATS discovery-only listing attribution, blocked direct apply, and favorites hydration/error recovery (#58, #60)", async ({
    browser,
  }) => {
    const manifest = loadSeedManifest();
    const password = getE2EPassword();
    const attempt = uniqueTag(`${manifest.run_id}-ats`);
    const candidateEmail = `cand-ats-${attempt}@${manifest.domain}`;
    const atsVacancy = manifest.vacancies.ats_external;
    const directVacancy = manifest.vacancies.primary;

    const publicContext = await browser.newContext();
    const candidateContext = await browser.newContext();
    const employerContext = await browser.newContext();

    try {
      await test.step("1. Public search and detail render synthetic ATS attribution and external-only CTA without direct apply", async () => {
        const publicPage = await publicContext.newPage();
        await publicPage.goto(`/vacancies?q=${encodeURIComponent(atsVacancy.title)}`);

        const atsCard = publicPage.locator("article.vacancy-card", { hasText: atsVacancy.title });
        await expect(atsCard).toBeVisible();
        const sourceLink = atsCard.getByRole("link", {
          name: new RegExp(`source: ${atsVacancy.source_name}`, "i"),
        });
        await expect(sourceLink).toHaveAttribute("href", atsVacancy.source_url);
        await expect(sourceLink).toHaveAttribute("target", "_blank");
        await expect(sourceLink).toHaveAttribute("rel", /noopener/);

        await atsCard.getByRole("link", { name: atsVacancy.title, exact: true }).click();
        await expect(
          publicPage.getByRole("heading", { level: 1, name: atsVacancy.title }),
        ).toBeVisible();
        await expect(publicPage.getByText(/external source listing/i)).toBeVisible();
        await expect(
          publicPage.getByText(/direct application delivery to this employer inside internradar has not been verified/i),
        ).toBeVisible();

        const externalCta = publicPage.getByRole("link", { name: /open original listing/i });
        await expect(externalCta).toHaveAttribute("href", atsVacancy.source_url);
        await expect(externalCta).toHaveAttribute("target", "_blank");
        await expect(publicPage.getByRole("link", { name: /apply with cv|sign in to apply/i })).toHaveCount(0);
      });

      const page = await candidateContext.newPage();

      await test.step("2. Candidate favorites hydrate across reloads and surface retryable errors on save/remove failures", async () => {
        await registerVerifyAndSignInViaUi(page, {
          email: candidateEmail,
          password,
          role: "candidate",
        });

        await page.goto(`/vacancies/${directVacancy.id}`);
        await expect(
          page.getByRole("heading", { level: 1, name: directVacancy.title }),
        ).toBeVisible();

        // Simulate transient 503 on POST /api/candidate/favorites/ and recover via Retry
        let failSaveOnce = true;
        await page.route("**/api/candidate/favorites/", async (route) => {
          if (route.request().method() === "POST" && failSaveOnce) {
            failSaveOnce = false;
            await route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({ detail: "Bookmark service temporarily unavailable." }),
            });
            return;
          }
          await route.continue();
        });

        const saveBtn = page.getByRole("button", { name: new RegExp(`^save: ${directVacancy.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") });
        await expect(saveBtn).toHaveAttribute("aria-pressed", "false");
        await saveBtn.click();
        await expect(page.getByRole("alert")).toContainText(/bookmark service temporarily unavailable/i);

        await page.unroute("**/api/candidate/favorites/");
        await page.getByRole("button", { name: "Retry" }).click();
        const savedBtn = page.getByRole("button", { name: new RegExp(`^saved: ${directVacancy.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") });
        await expect(savedBtn).toHaveAttribute("aria-pressed", "true");

        // Reload vacancy detail and confirm Saved state hydrates from GET /api/candidate/favorites/
        await page.reload();
        await expect(savedBtn).toHaveAttribute("aria-pressed", "true");

        // Verify saved vacancy appears on Candidate Profile Saved tab and handles remove failure + Retry
        await page.goto("/candidate/profile");
        await page.getByRole("tab", { name: /saved \(1\)/i }).click();
        await expect(page.getByText(directVacancy.title)).toBeVisible();

        let failRemoveOnce = true;
        await page.route(`**/api/candidate/favorites/${directVacancy.id}/`, async (route) => {
          if (route.request().method() === "DELETE" && failRemoveOnce) {
            failRemoveOnce = false;
            await route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({ detail: "Could not remove saved bookmark right now." }),
            });
            return;
          }
          await route.continue();
        });

        await page
          .getByRole("button", { name: new RegExp(`remove bookmark: ${directVacancy.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i") })
          .click();
        await expect(page.getByRole("alert")).toContainText(/could not remove saved bookmark right now/i);

        await page.unroute(`**/api/candidate/favorites/${directVacancy.id}/`);
        await page.getByRole("button", { name: "Retry" }).click();
        await expect(page.getByText(/no saved vacancies yet/i)).toBeVisible();
      });

      await test.step("3. Candidate sees external-only ATS detail, blocked ?apply route, and backend 400/409 protections", async () => {
        await page.goto(`/vacancies/${atsVacancy.id}`);
        await expect(page.getByRole("heading", { level: 1, name: atsVacancy.title })).toBeVisible();
        await expect(page.getByText(/external source listing/i)).toBeVisible();
        await expect(page.getByRole("link", { name: /open original listing/i })).toHaveAttribute(
          "href",
          atsVacancy.source_url,
        );
        await expect(page.getByRole("link", { name: /apply with cv/i })).toHaveCount(0);

        // Signed-in candidate can still bookmark an external ATS listing and see it persist on reload
        const atsSaveBtn = page.getByRole("button", {
          name: new RegExp(`^save: ${atsVacancy.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"),
        });
        await atsSaveBtn.click();
        const atsSavedBtn = page.getByRole("button", {
          name: new RegExp(`^saved: ${atsVacancy.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"),
        });
        await expect(atsSavedBtn).toHaveAttribute("aria-pressed", "true");
        await page.reload();
        await expect(atsSavedBtn).toHaveAttribute("aria-pressed", "true");

        // Direct navigation to ?apply=<ats_id> is blocked cleanly in the browser UI
        await page.goto(`/candidate/applications?apply=${atsVacancy.id}`);
        await expect(page.getByRole("alert")).toContainText(
          /direct applications are unavailable for this external listing/i,
        );
        await expect(page.getByRole("button", { name: /submit application/i })).toHaveCount(0);
        await expect(page.getByRole("link", { name: /back to vacancy/i })).toHaveAttribute(
          "href",
          `/vacancies/${atsVacancy.id}`,
        );

        // Backend rejects direct application POST to ATS listing with 400
        const applyResp = await apiWithSession(candidateContext, "POST", "/api/candidate/applications/", {
          vacancy_id: atsVacancy.id,
          cv_document_id: 999999,
          portfolio_links: [],
          supporting_document_ids: [],
        });
        expect(applyResp.status()).toBe(400);
        expect(await applyResp.json()).toHaveProperty("vacancy_id");

        // Employer edit on source-managed ATS listing is rejected with 409 Conflict
        const empPage = await employerContext.newPage();
        await signInViaUi(empPage, manifest.users.employer_baseline.email, password);
        const editAtsResp = await apiWithSession(
          employerContext,
          "PATCH",
          `/api/employer/companies/${manifest.companies.baseline.id}/vacancies/${atsVacancy.id}/`,
          { title: "Attempted manual overwrite" },
        );
        expect(editAtsResp.status()).toBe(409);
      });
    } finally {
      await publicContext.close();
      await candidateContext.close();
      await employerContext.close();
    }
  });

  test("consented evidence-backed CV assessment, per-request consent, accurate scoring, unreadable CV, error recovery, and session isolation (#78)", async ({
    browser,
  }) => {
    const manifest = loadSeedManifest();
    const password = getE2EPassword();
    const attempt = uniqueTag(`${manifest.run_id}-cv78`);
    const candidateAEmail = `cand-cv-a-${attempt}@${manifest.domain}`;
    const candidateBEmail = `cand-cv-b-${attempt}@${manifest.domain}`;
    const readableCvName = `evidence-cv-${attempt}.pdf`;
    const scanCvName = `scan-only-${attempt}.pdf`;
    const primaryVacancy = manifest.vacancies.primary;

    const candidateAContext = await browser.newContext();
    const candidateBContext = await browser.newContext();
    let readableCvId = 0;
    let scanCvId = 0;

    try {
      const page = await candidateAContext.newPage();

      await test.step("1. Candidate A registers and uploads a readable PDF CV and an unreadable scan-only PDF CV", async () => {
        await registerVerifyAndSignInViaUi(page, {
          email: candidateAEmail,
          password,
          role: "candidate",
        });

        await page.goto("/candidate/profile");
        await page.getByRole("tab", { name: /private cv vault/i }).click();

        const upload1 = page.waitForResponse(
          (res) =>
            res.url().endsWith("/api/candidate/documents/") &&
            res.request().method() === "POST" &&
            res.status() === 201,
        );
        await page.locator("#cv-upload-input").setInputFiles({
          name: readableCvName,
          mimeType: "application/pdf",
          buffer: buildSyntheticPdf(
            [
              `Email: private-cand-${attempt}@e2e.internradar.invalid`,
              "Built backend APIs in Python and SQL.",
              "Maintained reporting tools and wrote automated integration tests for the project.",
              "No production experience with Django.",
            ].join("\n"),
          ),
        });
        readableCvId = ((await (await upload1).json()) as { id: number }).id;
        expect(readableCvId).toBeGreaterThan(0);
        await expect(page.getByText(readableCvName, { exact: true })).toBeVisible();

        const upload2 = page.waitForResponse(
          (res) =>
            res.url().endsWith("/api/candidate/documents/") &&
            res.request().method() === "POST" &&
            res.status() === 201,
        );
        await page.locator("#cv-upload-input").setInputFiles({
          name: scanCvName,
          mimeType: "application/pdf",
          buffer: buildUnreadableSyntheticPdf(),
        });
        scanCvId = ((await (await upload2).json()) as { id: number }).id;
        expect(scanCvId).toBeGreaterThan(0);
        await expect(page.getByText(scanCvName, { exact: true })).toBeVisible();
      });

      await test.step("2. Vacancy detail recovers from CV list outage, enforces explicit selection and per-request consent, and renders accurate evidence-backed scoring", async () => {
        let failDocsOnce = true;
        await page.route("**/api/candidate/documents/", async (route) => {
          if (route.request().method() === "GET" && failDocsOnce) {
            failDocsOnce = false;
            await route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({ detail: "CV list temporarily unavailable." }),
            });
            return;
          }
          await route.continue();
        });

        await page.goto(`/vacancies/${primaryVacancy.id}`);
        await expect(
          page.getByRole("heading", { level: 1, name: primaryVacancy.title }),
        ).toBeVisible();

        const fitPanel = page.getByRole("complementary", { name: /fit assessment/i });
        await expect(fitPanel.getByRole("alert")).toContainText(/cv list temporarily unavailable/i);
        await expect(fitPanel.getByRole("button", { name: /check my fit/i })).toBeEnabled();
        await expect(page.getByRole("link", { name: /apply with cv/i })).toBeVisible();

        await page.unroute("**/api/candidate/documents/");
        await fitPanel.getByRole("button", { name: /retry loading cvs/i }).click();

        const cvSelect = fitPanel.getByLabel(/cv for this assessment/i);
        await expect(cvSelect).toBeEnabled();
        // With 2 CVs uploaded, candidate must pick explicitly (no silent default).
        await expect(cvSelect).toHaveValue("");

        const consentBox = fitPanel.getByLabel(
          /i consent to analyze the selected cv for this request/i,
        );
        const assessBtn = fitPanel.getByRole("button", { name: /assess selected cv/i });
        await expect(consentBox).toBeDisabled();
        await expect(assessBtn).toBeDisabled();

        // Select readable CV, confirm consent, then verify switching CVs resets consent.
        await cvSelect.selectOption(String(readableCvId));
        await expect(consentBox).toBeEnabled();
        await expect(consentBox).not.toBeChecked();
        await expect(assessBtn).toBeDisabled();

        await consentBox.check();
        await expect(assessBtn).toBeEnabled();
        await cvSelect.selectOption(String(scanCvId));
        await expect(consentBox).not.toBeChecked();
        await expect(assessBtn).toBeDisabled();

        // Re-select readable CV, consent, recover from a transient 503 via Retry, and inspect live response.
        await cvSelect.selectOption(String(readableCvId));
        await consentBox.check();

        let failMatchOnce = true;
        await page.route("**/api/candidate/vacancies/*/match/", async (route) => {
          if (route.request().method() === "POST" && failMatchOnce) {
            failMatchOnce = false;
            await route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({ detail: "CV storage is unavailable." }),
            });
            return;
          }
          await route.continue();
        });

        await assessBtn.click();
        await expect(fitPanel.getByRole("alert")).toContainText(/cv storage is unavailable/i);
        await expect(page.getByRole("link", { name: /apply with cv/i })).toBeVisible();
        await expect(consentBox).not.toBeChecked();
        await expect(assessBtn).toBeDisabled();
        const retryBtn = fitPanel.getByRole("button", { name: "Retry", exact: true });
        await expect(retryBtn).toHaveCount(0);

        await page.unroute("**/api/candidate/vacancies/*/match/");
        await consentBox.check();
        const liveMatchResponsePromise = page.waitForResponse(
          (res) =>
            res.url().endsWith(`/api/candidate/vacancies/${primaryVacancy.id}/match/`) &&
            res.request().method() === "POST" &&
            res.status() === 200,
        );
        await retryBtn.click();
        const liveMatchResponse = await liveMatchResponsePromise;
        expect(liveMatchResponse.request().postDataJSON()).toEqual({
          cv_document_id: readableCvId,
          consent: true,
        });

        // Verify live backend deterministic fallback + accurate 2/3 (67%) denominator with uncertain Django.
        await expect(fitPanel.getByText(/ai evidence review unavailable/i)).toBeVisible();
        await expect(fitPanel.getByText(/67% supported/i)).toBeVisible();
        await expect(fitPanel.getByText(/2 matched · 0 gaps · 1 uncertain/i)).toBeVisible();
        await expect(fitPanel.getByText(`CV: ${readableCvName}`)).toBeVisible();
        await expect(fitPanel.getByRole("list", { name: /matched skills/i })).toContainText(
          "Python",
        );
        await expect(fitPanel.getByRole("list", { name: /matched skills/i })).toContainText("SQL");
        await expect(fitPanel.getByRole("list", { name: /uncertain requirements/i })).toContainText(
          "Django",
        );
        const evidenceList = fitPanel.getByRole("list", { name: /requirement evidence/i });
        const pythonEvidence = evidenceList.getByRole("listitem").filter({
          has: page.getByText("Required skill: Python", { exact: true }),
        });
        await expect(pythonEvidence.getByText("Matched", { exact: true })).toBeVisible();
        await expect(pythonEvidence.getByText("Priority: Mandatory")).toBeVisible();
        await expect(pythonEvidence.getByText("CV excerpt")).toBeVisible();
        await expect(pythonEvidence.getByText("Python", { exact: true })).toHaveCount(2);
        await expect(pythonEvidence.getByText("Vacancy excerpt")).toBeVisible();
        await expect(evidenceList.getByText("Uncertain", { exact: true })).toBeVisible();
        await expect(fitPanel.getByText("Uncertainty & limits", { exact: true })).toBeVisible();
        await expect(fitPanel.getByText(/redacted locally before analysis/i)).toBeVisible();
        await expect(fitPanel).not.toContainText(`private-cand-${attempt}@e2e.internradar.invalid`);
        await expect(fitPanel.getByRole("status")).toHaveText(
          "CV assessment ready: 2 of 3 requirements supported, 1 uncertain.",
        );

        const desktopViewport = page.viewportSize()!;
        await page.setViewportSize({ width: 360, height: 640 });
        await expect(evidenceList).toBeVisible();
        expect(await evidenceList.getByRole("listitem").evaluateAll((items) =>
          items.every((item) => item.scrollWidth <= item.clientWidth),
        )).toBe(true);
        expect(await page.evaluate(() =>
          document.documentElement.scrollWidth <= window.innerWidth,
        )).toBe(true);
        await page.setViewportSize(desktopViewport);

        // Per-request consent is consumed and reset; no Re-run button bypasses consent for CV mode.
        await expect(consentBox).not.toBeChecked();
        await expect(assessBtn).toBeDisabled();
        await expect(fitPanel.getByRole("button", { name: /^re-run$/i })).toHaveCount(0);
      });

      await test.step("3. Candidate switches to unreadable scan-only CV (insufficient_evidence) and profile-skills mode without reloading", async () => {
        const fitPanel = page.getByRole("complementary", { name: /fit assessment/i });
        const cvSelect = fitPanel.getByLabel(/cv for this assessment/i);
        const consentBox = fitPanel.getByLabel(
          /i consent to analyze the selected cv for this request/i,
        );
        const assessBtn = fitPanel.getByRole("button", { name: /assess selected cv/i });

        await cvSelect.selectOption(String(scanCvId));
        await consentBox.check();
        await assessBtn.click();

        await expect(fitPanel.getByText("Insufficient evidence", { exact: true })).toBeVisible();
        await expect(fitPanel.getByText(/0% supported|0% overlap/i)).toHaveCount(0);
        await expect(
          fitPanel.getByText(/insufficient evidence to mark any skills as matched/i),
        ).toBeVisible();
        await expect(consentBox).not.toBeChecked();
        await expect(page.getByRole("link", { name: /apply with cv/i })).toBeVisible();

        // Switch cleanly to profile-skills mode on the same page.
        await fitPanel.getByRole("button", { name: /check my fit/i }).click();
        await expect(fitPanel.getByRole("button", { name: /^re-run$/i })).toBeVisible();
      });

      await test.step("4. Signed-out visitors see no private results and Candidate B cannot assess Candidate A's CV", async () => {
        const fitPanel = page.getByRole("complementary", { name: /fit assessment/i });
        await fitPanel.getByLabel(/cv for this assessment/i).selectOption(String(readableCvId));
        await fitPanel
          .getByLabel(/i consent to analyze the selected cv for this request/i)
          .check();
        await fitPanel.getByRole("button", { name: /assess selected cv/i }).click();
        await expect(fitPanel.getByText(`CV: ${readableCvName}`)).toBeVisible();

        // The header returns to the landing page on sign-out. Revisit the vacancy as a guest.
        await page.getByRole("button", { name: "Sign out", exact: true }).click();
        await expect(page).toHaveURL("/");
        await expect(page.getByText(`CV: ${readableCvName}`)).toHaveCount(0);
        await page.goBack();
        await expect(fitPanel.getByText(/illustrative preview/i)).toBeVisible();
        await expect(fitPanel.getByText(`CV: ${readableCvName}`)).toHaveCount(0);
        await expect(fitPanel.getByRole("list", { name: /requirement evidence/i })).toHaveCount(0);

        // Different candidate attempting to assess Candidate A's CV ID gets 404.
        const pageB = await candidateBContext.newPage();
        await registerVerifyAndSignInViaUi(pageB, {
          email: candidateBEmail,
          password,
          role: "candidate",
        });
        const foreignAssessResp = await apiWithSession(
          candidateBContext,
          "POST",
          `/api/candidate/vacancies/${primaryVacancy.id}/match/`,
          { cv_document_id: readableCvId, consent: true },
        );
        expect(foreignAssessResp.status()).toBe(404);
      });
    } finally {
      await candidateAContext.close();
      await candidateBContext.close();
    }
  });
});
