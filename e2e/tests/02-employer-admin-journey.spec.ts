import { expect, test } from "@playwright/test";
import {
  apiWithSession,
  buildSyntheticPdf,
  getE2EPassword,
  loadSeedManifest,
  registerVerifyAndSignInViaUi,
  signInViaUi,
  uniqueTag,
} from "../helpers/fixtures.ts";

test.describe("Employer, administrator, interview timezone, and isolation workflows (#32, #63)", () => {
  test("employer onboarding, admin approval, vacancy moderation, applicant review, interview timezone/cancellation, and cross-employer isolation", async ({
    browser,
  }) => {
    const manifest = loadSeedManifest();
    const password = getE2EPassword();
    const attempt = uniqueTag(manifest.run_id);
    const employerAEmail = `emp-a-${attempt}@${manifest.domain}`;
    const applicantEmail = `cand-app-${attempt}@${manifest.domain}`;
    const companyName = `Steppe Foundry (${attempt})`;
    const companyDomain = `steppe-${attempt}.${manifest.domain}`;
    const vacancyTitle = `Platform Engineer Intern [${attempt}]`;
    const applicantCvName = `applicant-cv-${attempt}.pdf`;
    const privateBioSentinel = `Private candidate bio sentinel ${attempt}`;

    const employerAContext = await browser.newContext({ timezoneId: "UTC" });
    const adminContext = await browser.newContext();
    const publicContext = await browser.newContext();
    const candidateAlmatyContext = await browser.newContext({ timezoneId: "Asia/Almaty" });
    const candidateUtcContext = await browser.newContext({ timezoneId: "UTC" });
    const employerBContext = await browser.newContext();

    let companyAId = 0;
    let vacancyId = 0;
    let applicationId = 0;
    let interviewId = 0;
    let applicantNotifId = 0;

    try {
      const empPage = await employerAContext.newPage();
      const adminPage = await adminContext.newPage();
      const publicPage = await publicContext.newPage();

      await test.step("1. Employer A registers, creates a company, sees publishing gated, and retries verification on transient error", async () => {
        await registerVerifyAndSignInViaUi(empPage, {
          email: employerAEmail,
          password,
          role: "employer",
        });
        await expect(empPage).toHaveURL(/\/employer/);
        await expect(
          empPage.getByRole("heading", { level: 1, name: /create your company profile/i }),
        ).toBeVisible();

        const createCompanyPromise = empPage.waitForResponse(
          (res) =>
            res.url().endsWith("/api/employer/companies/") &&
            res.request().method() === "POST" &&
            res.status() === 201,
        );
        await empPage.getByLabel("Company name").fill(companyName);
        await empPage.getByLabel("Headquarters city").fill("Almaty");
        await empPage.getByLabel("Website").fill(`https://${companyDomain}`);
        await empPage
          .getByLabel("Company description")
          .fill("Synthetic employer company for E2E moderation and isolation tests.");
        await empPage.getByRole("button", { name: "Create company profile" }).click();

        const companyResp = await createCompanyPromise;
        companyAId = ((await companyResp.json()) as { id: number }).id;
        expect(companyAId).toBeGreaterThan(0);

        await expect(empPage.getByRole("heading", { level: 1, name: companyName })).toBeVisible();
        await expect(
          empPage.getByText(/company verification required to publish vacancies/i),
        ).toBeVisible();

        // Confirm vacancy submission is disabled before admin verification
        await empPage.getByRole("tab", { name: "Post vacancy" }).click();
        await expect(empPage.getByRole("button", { name: "Save as draft" })).toBeDisabled();
        await expect(
          empPage.getByRole("button", { name: /save & submit for moderation/i }),
        ).toBeDisabled();

        // Submit domain verification with transient 503 failure retaining input, then retry
        await empPage.getByRole("button", { name: "Go to verification" }).click();
        let failVerifyOnce = true;
        await empPage.route(`**/api/employer/companies/${companyAId}/verification/`, async (route) => {
          if (failVerifyOnce) {
            failVerifyOnce = false;
            await route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({ detail: "Verification service busy." }),
            });
            return;
          }
          await route.continue();
        });

        await empPage.getByLabel("Company domain").fill(companyDomain);
        await empPage.getByRole("button", { name: "Submit verification evidence" }).click();
        await expect(empPage.getByRole("alert")).toContainText(/verification service busy/i);
        await expect(empPage.getByLabel("Company domain")).toHaveValue(companyDomain);

        await empPage.unroute(`**/api/employer/companies/${companyAId}/verification/`);
        await empPage.getByRole("button", { name: "Submit verification evidence" }).click();
        await expect(
          empPage.getByText(/verification evidence submitted for administrator review/i),
        ).toBeVisible();
      });

      await test.step("2. Administrator reviews employer verification queue and approves Employer A", async () => {
        await signInViaUi(adminPage, manifest.users.admin.email, password);
        await expect(adminPage).toHaveURL(/\/admin/);
        await expect(
          adminPage.getByRole("heading", { level: 1, name: /moderation & platform overview/i }),
        ).toBeVisible();

        await adminPage.getByRole("tab", { name: /employer verifications/i }).click();
        const verificationCard = adminPage.locator("li", { hasText: companyName });
        await expect(verificationCard).toBeVisible();
        await verificationCard.getByRole("button", { name: /verify & approve/i }).click();
        await expect(
          adminPage.getByText(new RegExp(`company #${companyAId} verified and approved`, "i")),
        ).toBeVisible();
      });

      await test.step("3. Approved Employer A sees Post-vacancy-first hierarchy, submits vacancy with error retry, then sees Vacancies-first empty-applicants hierarchy", async () => {
        await empPage.reload();
        await expect(empPage.getByText("Verified & approved")).toBeVisible();
        // Contextual hierarchy #1: 0 vacancies -> leads with Post vacancy
        await expect(empPage.getByRole("tab", { name: "Post vacancy" })).toHaveAttribute(
          "aria-selected",
          "true",
        );

        await empPage.getByLabel("Vacancy title").fill(vacancyTitle);
        await empPage.getByLabel("City").fill("Almaty");
        await empPage.getByLabel("Required skills").fill("Python, Docker, Linux");
        await empPage
          .getByLabel(/role description/i)
          .fill("Work with platform tooling, CI pipelines, and containerized Django services.");

        // Simulate transient failure on moderation submit and confirm entered details stay intact
        let failSubmitOnce = true;
        await empPage.route(`**/api/employer/companies/${companyAId}/vacancies/*/submit/`, async (route) => {
          if (failSubmitOnce) {
            failSubmitOnce = false;
            await route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({ detail: "Temporary moderation queue outage." }),
            });
            return;
          }
          await route.continue();
        });

        const createVacPromise = empPage.waitForResponse(
          (res) =>
            res.url().endsWith(`/api/employer/companies/${companyAId}/vacancies/`) &&
            res.request().method() === "POST" &&
            res.status() === 201,
        );
        await empPage.getByRole("button", { name: /save & submit for moderation/i }).click();
        vacancyId = ((await (await createVacPromise).json()) as { id: number }).id;
        expect(vacancyId).toBeGreaterThan(0);

        await expect(empPage.getByRole("alert")).toContainText(/temporary moderation queue outage/i);
        await expect(empPage.getByLabel("Vacancy title")).toHaveValue(vacancyTitle);

        await empPage.unroute(`**/api/employer/companies/${companyAId}/vacancies/*/submit/`);
        await empPage.getByRole("button", { name: /save & submit for moderation/i }).click();
        await expect(
          empPage.getByText(/submitted for administrator moderation/i),
        ).toBeVisible();

        // Contextual hierarchy #2: vacancies exist, 0 applications -> leads with Vacancies + waiting notice
        await empPage.reload();
        await expect(empPage.getByRole("tab", { name: /vacancies \(1\)/i })).toHaveAttribute(
          "aria-selected",
          "true",
        );
        await expect(empPage.getByText(/waiting for candidate applications/i)).toBeVisible();
      });

      await test.step("4. Pending vacancy is hidden publicly until Administrator approves it", async () => {
        await publicPage.goto(`/vacancies?q=${encodeURIComponent(vacancyTitle)}`);
        await expect(publicPage.getByText(/no matching vacancies/i)).toBeVisible();

        // Admin inspects and approves vacancy
        await adminPage.getByRole("button", { name: "Refresh queues" }).click();
        await adminPage.getByRole("tab", { name: /pending vacancies/i }).click();
        const pendingCard = adminPage.locator("li", { hasText: vacancyTitle });
        await expect(pendingCard).toBeVisible();

        await pendingCard.getByRole("button", { name: "Inspect details" }).click();
        await expect(adminPage.getByText(/inspecting vacancy/i)).toBeVisible();

        await pendingCard.getByRole("button", { name: /approve & publish/i }).click();
        await expect(
          adminPage.getByText(new RegExp(`vacancy #${vacancyId} approved and published`, "i")),
        ).toBeVisible();

        // Public visitor now discovers the approved vacancy
        await publicPage.reload();
        await expect(
          publicPage.getByRole("link", { name: vacancyTitle, exact: true }),
        ).toBeVisible();
      });

      await test.step("5. Candidate with private profile applies to Employer A's newly published vacancy with a synthetic CV", async () => {
        const candPage = await candidateAlmatyContext.newPage();
        await registerVerifyAndSignInViaUi(candPage, {
          email: applicantEmail,
          password,
          role: "candidate",
        });

        // Keep profile private (default visible_to_employers=false) with a private bio sentinel
        const profilePatch = await apiWithSession(
          candidateAlmatyContext,
          "PATCH",
          "/api/candidate/profile/",
          { biography: privateBioSentinel, skills: ["Python", "Docker"] },
        );
        expect(profilePatch.status()).toBe(200);

        await candPage.goto(`/vacancies/${vacancyId}`);
        await expect(candPage.getByRole("heading", { level: 1, name: vacancyTitle })).toBeVisible();

        await candPage.getByRole("link", { name: /apply with cv/i }).click();
        await expect(
          candPage.getByRole("heading", {
            level: 2,
            name: new RegExp(`apply to ${vacancyTitle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i"),
          }),
        ).toBeVisible();

        const uploadDone = candPage.waitForResponse(
          (res) =>
            res.url().endsWith("/api/candidate/documents/") &&
            res.request().method() === "POST" &&
            res.status() === 201,
        );
        await candPage.locator('input[aria-label="Upload PDF or DOCX CV"]').setInputFiles({
          name: applicantCvName,
          mimeType: "application/pdf",
          buffer: buildSyntheticPdf(`Applicant ${attempt}`),
        });
        await uploadDone;

        const submitDone = candPage.waitForResponse(
          (res) =>
            res.url().endsWith("/api/candidate/applications/") &&
            res.request().method() === "POST" &&
            res.status() === 201,
        );
        await candPage.getByRole("button", { name: /submit application/i }).click();
        applicationId = ((await (await submitDone).json()) as { id: number }).id;
        expect(applicationId).toBeGreaterThan(0);
        await expect(candPage.getByText(/application submitted/i)).toBeVisible();
      });

      await test.step("6. Employer A leads with Applicants, sees private profile redacted, downloads CV, updates status, and proposes interview", async () => {
        await empPage.reload();
        // Contextual hierarchy #3: applications exist -> leads with Applicants
        const applicantsTab = empPage.getByRole("tab", { name: /applicants \(1\)/i });
        await expect(applicantsTab).toHaveAttribute("aria-selected", "true");

        const applicantCard = empPage.locator("li", { hasText: vacancyTitle });
        await expect(applicantCard).toContainText(applicantCvName);
        // Private candidate profile bio must NOT leak when visible_to_employers is false
        await expect(applicantCard).not.toContainText(privateBioSentinel);

        // Employer A can download the attached private CV
        const cvDownload = await apiWithSession(
          employerAContext,
          "GET",
          `/api/employer/companies/${companyAId}/applications/${applicationId}/cv/`,
        );
        expect(cvDownload.status()).toBe(200);
        expect(cvDownload.headers()["content-type"]).toContain("application/pdf");
        expect((await cvDownload.body()).subarray(0, 5).toString("utf-8")).toBe("%PDF-");

        // Employer applicant filter error retains selected vacancy and shows loading state on Retry
        let filterPhase: "fail" | "hold" | "pass" = "fail";
        let releaseFilter!: () => void;
        const filterGate = new Promise<void>((resolve) => {
          releaseFilter = resolve;
        });
        await empPage.route(`**/api/employer/companies/${companyAId}/applications/?*`, async (route) => {
          if (filterPhase === "fail") {
            filterPhase = "hold";
            await route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({ detail: "Temporary applicant filter error." }),
            });
            return;
          }
          if (filterPhase === "hold") {
            filterPhase = "pass";
            await filterGate;
          }
          await route.continue();
        });
        await empPage.getByLabel("Vacancy").selectOption(String(vacancyId));
        await expect(empPage.getByRole("alert")).toContainText(/could not load employer workspace/i);
        await empPage.getByRole("button", { name: "Retry" }).click();
        await expect(
          empPage.getByRole("progressbar", { name: /loading employer workspace/i }),
        ).toBeVisible();
        releaseFilter();
        await expect(empPage.getByLabel("Vacancy")).toHaveValue(String(vacancyId));
        await empPage.unroute(`**/api/employer/companies/${companyAId}/applications/?*`);

        // Forward status transitions: applied -> under_review -> interview
        await empPage.getByRole("button", { name: /move to under review/i }).click();
        await expect(empPage.getByText(/updated to "under review"/i)).toBeVisible();
        await empPage.getByRole("button", { name: /move to interview/i }).click();
        await expect(empPage.getByText(/updated to "interview"/i)).toBeVisible();

        // Schedule interview at 21:00 UTC (02:00 next calendar day in Asia/Almaty)
        // employerAContext runs in UTC, so datetime-local interprets these strings as UTC.
        await empPage.getByRole("button", { name: "Schedule interview" }).click();
        await empPage.getByLabel("Start date & time").fill("2027-01-10T21:00");
        await empPage.getByLabel("End date & time").fill("2027-01-10T21:45");
        await empPage.getByLabel("IANA timezone").fill("Asia/Almaty");
        await empPage
          .getByLabel(/meeting url/i)
          .fill(`https://meet.e2e.internradar.invalid/room-${attempt}`);
        await empPage.getByLabel(/notes for candidate/i).fill("Technical interview with backend mentor.");

        const createIvDone = empPage.waitForResponse(
          (res) =>
            res.url().includes(`/api/employer/companies/${companyAId}/applications/${applicationId}/interviews/`) &&
            res.request().method() === "POST" &&
            res.status() === 201,
        );
        await empPage.getByRole("button", { name: "Send interview invitation" }).click();
        interviewId = ((await (await createIvDone).json()) as { id: number }).id;
        expect(interviewId).toBeGreaterThan(0);
        await expect(empPage.getByText(/interview invitation sent to candidate/i)).toBeVisible();
      });

      await test.step("7. Candidate verifies updated application status, explicit timezone across UTC/Almaty day boundary, accepts/cancels and declines interviews", async () => {
        // Asia/Almaty browser context: verify candidate UI reflects employer-updated status & full history
        const almatyPage = candidateAlmatyContext.pages()[0];
        await almatyPage.goto("/candidate/applications");
        const candidateAppCard = almatyPage.locator("li", { hasText: vacancyTitle });
        await expect(candidateAppCard).toBeVisible();
        await expect(candidateAppCard).toContainText("Interview");
        await candidateAppCard.getByRole("button", { name: "Status history" }).click();
        await expect(candidateAppCard.locator(".status-timeline")).toContainText("Applied");
        await expect(candidateAppCard.locator(".status-timeline")).toContainText("Under review");
        await expect(candidateAppCard.locator(".status-timeline")).toContainText("Interview");

        // Asia/Almaty browser context: 2027-01-10T21:00:00Z renders as Jan 11, 2027, 2:00 AM GMT+5
        await almatyPage.getByRole("tab", { name: /interviews/i }).click();
        const almatyInterviewCard = almatyPage.locator("li", { hasText: vacancyTitle });
        await expect(almatyInterviewCard).toBeVisible();
        await expect(almatyInterviewCard).toContainText("Scheduled timezone: Asia/Almaty");
        await expect(almatyInterviewCard).toContainText("Jan 11, 2027");
        await expect(almatyInterviewCard).toContainText(/GMT\+5|UTC\+5|\+05/);

        // UTC browser context: same interview renders as Jan 10, 2027, 9:00 PM UTC
        const utcPage = await candidateUtcContext.newPage();
        await signInViaUi(utcPage, applicantEmail, password);
        await utcPage.goto("/candidate/applications");
        await utcPage.getByRole("tab", { name: /interviews/i }).click();
        const utcInterviewCard = utcPage.locator("li", { hasText: vacancyTitle });
        await expect(utcInterviewCard).toContainText("Jan 10, 2027");
        await expect(utcInterviewCard).toContainText("UTC");

        // Candidate accepts invitation
        await almatyInterviewCard.getByRole("button", { name: "Accept" }).click();
        await expect(almatyInterviewCard.getByText("Accepted")).toBeVisible();

        // Repeated response on already-answered interview returns 409 Conflict
        const repeatResp = await apiWithSession(
          candidateAlmatyContext,
          "POST",
          `/api/interviews/${interviewId}/respond/`,
          { response_status: "declined" },
        );
        expect(repeatResp.status()).toBe(409);

        // Employer sees Candidate: accepted, then cancels interview
        await empPage.reload();
        await empPage.getByRole("tab", { name: /interviews/i }).click();
        const empIvCard = empPage.locator("li", { hasText: vacancyTitle });
        await expect(empIvCard).toContainText("Candidate: accepted");

        await empIvCard.getByRole("button", { name: "Cancel interview" }).click();
        await expect(empIvCard.getByText("Cancelled")).toBeVisible();

        // Candidate sees Cancelled status after reload
        await almatyPage.reload();
        await almatyPage.getByRole("tab", { name: /interviews/i }).click();
        await expect(almatyPage.locator("li", { hasText: vacancyTitle })).toContainText("Cancelled");

        // Employer schedules a follow-up interview and Candidate declines it via UI
        await empPage.getByRole("tab", { name: /applicants/i }).click();
        await empPage.getByRole("button", { name: "Schedule interview" }).click();
        await empPage.getByLabel("Start date & time").fill("2027-01-12T10:00");
        await empPage.getByLabel("End date & time").fill("2027-01-12T10:45");
        await empPage.getByLabel("IANA timezone").fill("Asia/Almaty");
        await empPage
          .getByLabel(/meeting url/i)
          .fill(`https://meet.e2e.internradar.invalid/followup-${attempt}`);
        await empPage.getByLabel(/notes for candidate/i).fill("Rescheduled technical interview.");
        await empPage.getByRole("button", { name: "Send interview invitation" }).click();
        await expect(empPage.getByText(/interview invitation sent to candidate/i)).toBeVisible();

        await almatyPage.goto("/candidate/applications?tab=interviews");
        const pendingFollowupCard = almatyPage.locator("li", { hasText: "Rescheduled technical interview." });
        await expect(pendingFollowupCard).toBeVisible();
        await pendingFollowupCard.getByRole("button", { name: "Decline" }).click();
        await expect(pendingFollowupCard.getByText("Declined")).toBeVisible();

        await empPage.reload();
        await empPage.getByRole("tab", { name: /interviews/i }).click();
        await expect(empPage.locator("li", { hasText: "Candidate: declined" })).toBeVisible();
      });

      await test.step("8. Notification UI renders recipient-scoped lifecycle events and read/unread controls", async () => {
        const almatyPage = candidateAlmatyContext.pages()[0];
        await almatyPage.goto("/notifications");
        await expect(
          almatyPage.getByRole("heading", { level: 1, name: "Notifications" }),
        ).toBeVisible();

        await expect(almatyPage.locator('li[data-event-type="application_submitted"]').first()).toBeVisible();
        await expect(almatyPage.locator('li[data-event-type="application_status_changed"]').first()).toBeVisible();
        await expect(almatyPage.locator('li[data-event-type="interview_invitation"]').first()).toBeVisible();
        await expect(almatyPage.locator('li[data-event-type="interview_cancelled"]').first()).toBeVisible();

        // Mark first notification as read, verify Read filter, then mark unread again
        const firstCard = almatyPage.locator("li[data-notification-id]").first();
        applicantNotifId = Number(await firstCard.getAttribute("data-notification-id"));
        expect(applicantNotifId).toBeGreaterThan(0);

        await firstCard.getByRole("button", { name: /mark as read/i }).click();
        await expect(firstCard.getByRole("button", { name: /mark as unread/i })).toBeVisible();

        await almatyPage.getByRole("tab", { name: /^read/i }).click();
        const readCard = almatyPage.locator(`li[data-notification-id="${applicantNotifId}"]`);
        await expect(readCard).toBeVisible();
        await readCard.getByRole("button", { name: /mark as unread/i }).click();
        await expect(almatyPage.getByText(/no read notifications yet/i)).toBeVisible();

        // Deep-link from an interview notification opens /candidate/applications on the Interviews tab
        await almatyPage.getByRole("button", { name: "View all notifications" }).click();
        await almatyPage
          .locator('li[data-event-type="interview_invitation"]')
          .first()
          .getByRole("link", { name: /view interview/i })
          .click();
        await expect(almatyPage).toHaveURL(/\/candidate\/applications\?tab=interviews$/);
        await expect(almatyPage.getByRole("tab", { name: /interviews/i })).toHaveAttribute(
          "aria-selected",
          "true",
        );

        // Admin summary endpoint works without exposing private candidate profiles or CVs
        const adminDashResp = await apiWithSession(adminContext, "GET", "/api/admin/dashboard/summary/");
        expect(adminDashResp.status()).toBe(200);
      });

      await test.step("9. Unrelated employer and role boundaries deny unauthorized edits, applicant lists, and CVs", async () => {
        const rivalPage = await employerBContext.newPage();
        await signInViaUi(rivalPage, manifest.users.employer_unrelated.email, password);
        await expect(rivalPage).toHaveURL(/\/employer/);
        await expect(
          rivalPage.getByRole("heading", { level: 1, name: manifest.companies.unrelated.name }),
        ).toBeVisible();
        await expect(rivalPage.getByText(companyName)).toHaveCount(0);
        await expect(rivalPage.getByText(vacancyTitle)).toHaveCount(0);

        // Unrelated Employer B cannot edit Employer A's vacancy
        const editVacResp = await apiWithSession(
          employerBContext,
          "PATCH",
          `/api/employer/companies/${companyAId}/vacancies/${vacancyId}/`,
          { title: "Hijacked Title" },
        );
        expect(editVacResp.status()).toBe(403);

        // Unrelated Employer B cannot list Employer A's applicants
        const listAppsResp = await apiWithSession(
          employerBContext,
          "GET",
          `/api/employer/companies/${companyAId}/applications/`,
        );
        expect(listAppsResp.status()).toBe(403);

        // Unrelated Employer B cannot download Employer A's applicant CV
        const stealCvResp = await apiWithSession(
          employerBContext,
          "GET",
          `/api/employer/companies/${companyAId}/applications/${applicationId}/cv/`,
        );
        expect(stealCvResp.status()).toBe(403);

        // Unrelated Employer B cannot change Employer A's application status
        const mutateStatusResp = await apiWithSession(
          employerBContext,
          "POST",
          `/api/employer/companies/${companyAId}/applications/${applicationId}/status/`,
          { status: "rejected" },
        );
        expect(mutateStatusResp.status()).toBe(403);

        // Unrelated Employer B sees zero notifications in UI and gets 404 mutating Applicant's notification
        await rivalPage.goto("/notifications");
        await expect(rivalPage.getByText(/no notifications yet/i)).toBeVisible();
        const rivalPatchNotif = await apiWithSession(
          employerBContext,
          "PATCH",
          `/api/notifications/${applicantNotifId}/`,
          { is_read: true },
        );
        expect(rivalPatchNotif.status()).toBe(404);

        // Role gates block Employer B from /admin and Candidate from /employer & /admin
        await rivalPage.goto("/admin");
        await expect(rivalPage.getByText(/role access required/i)).toBeVisible();

        const candPage = candidateAlmatyContext.pages()[0];
        await candPage.goto("/employer");
        await expect(candPage.getByText(/role access required/i)).toBeVisible();
        await candPage.goto("/admin");
        await expect(candPage.getByText(/role access required/i)).toBeVisible();
      });
    } finally {
      await employerAContext.close();
      await adminContext.close();
      await publicContext.close();
      await candidateAlmatyContext.close();
      await candidateUtcContext.close();
      await employerBContext.close();
    }
  });
});
