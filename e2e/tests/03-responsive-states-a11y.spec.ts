import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { getE2EPassword, loadSeedManifest, signInViaUi } from "../helpers/fixtures.ts";

async function assertWorkspaceSemantics(page: Page, label: string) {
  const audit = await page.evaluate(() => {
    const mains = document.querySelectorAll("main").length;
    const h1s = Array.from(document.querySelectorAll("h1"));
    const headings = Array.from(document.querySelectorAll("h1, h2, h3, h4, h5, h6")).map((el) =>
      Number(el.tagName.slice(1)),
    );
    let skippedLevel: string | null = null;
    for (let i = 1; i < headings.length; i += 1) {
      if (headings[i] > headings[i - 1] + 1) {
        skippedLevel = `h${headings[i - 1]} -> h${headings[i]}`;
        break;
      }
    }
    const orphanDlChildren = Array.from(document.querySelectorAll("dt, dd")).filter(
      (el) => !el.closest("dl"),
    ).length;
    const navs = Array.from(document.querySelectorAll("nav")).map((el) => ({
      visible: el.getBoundingClientRect().width > 0 || el.getBoundingClientRect().height > 0,
      label: el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || "",
    }));
    const unlabeledNavs = navs.filter((n) => n.visible && !n.label).length;
    return {
      mains,
      h1Count: h1s.length,
      hasMainContentTarget: document.getElementById("main-content") !== null,
      skippedLevel,
      orphanDlChildren,
      unlabeledNavs,
    };
  });

  expect(audit.mains, `${label}: expected exactly one <main>`).toBe(1);
  expect(audit.h1Count, `${label}: expected exactly one <h1>`).toBe(1);
  expect(audit.hasMainContentTarget, `${label}: expected #main-content skip target`).toBe(true);
  expect(audit.skippedLevel, `${label}: heading hierarchy must not skip levels`).toBeNull();
  expect(audit.orphanDlChildren, `${label}: <dt>/<dd> must sit inside <dl>`).toBe(0);
  expect(audit.unlabeledNavs, `${label}: visible <nav> landmarks should be named`).toBe(0);
}

test.describe("Responsive navigation, theme, auth input retention, and SPA reloads (#63, #40)", () => {
  test("desktop landing hierarchy, theme toggle, sign-in retained input, and direct route reloads", async ({
    page,
  }) => {
    const manifest = loadSeedManifest();

    await test.step("1. Landing page leads with vacancy search and keeps employer entry visible", async () => {
      await page.goto("/");
      await expect(
        page.getByRole("heading", { level: 1, name: /find your first it opportunity/i }),
      ).toBeVisible();
      await expect(page.getByRole("link", { name: "For Employers" }).first()).toBeVisible();
      await expect(page.getByText(manifest.vacancies.primary.title)).toBeVisible();
    });

    await test.step("2. Theme toggle switches light and dark mode cleanly", async () => {
      const darkBtn = page.getByRole("button", { name: /switch to dark theme/i }).first();
      await darkBtn.click();
      await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute("content", "dark");
      await page.getByRole("button", { name: /switch to light theme/i }).first().click();
      await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute(
        "content",
        /^(light|light dark)$/,
      );
      await expect(page.getByRole("button", { name: /switch to dark theme/i }).first()).toBeVisible();
    });

    await test.step("3. Sign-in failure retains entered email and password Show/Hide toggle works", async () => {
      await page.goto("/auth/sign-in");
      const emailInput = page.getByLabel("Email address");
      const passwordInput = page.locator("#signin-password");

      await emailInput.fill("student-retained@e2e.internradar.invalid");
      await passwordInput.fill("WrongPass123!");

      const toggleBtn = page.getByRole("button", { name: "Show password" });
      await toggleBtn.click();
      await expect(passwordInput).toHaveAttribute("type", "text");
      await expect(page.getByRole("button", { name: "Hide password" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );

      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page.getByRole("alert")).toContainText(/invalid email or password/i);
      await expect(emailInput).toHaveValue("student-retained@e2e.internradar.invalid");
    });

    await test.step("4. Direct SPA reloads work on deep routes without 404", async () => {
      await page.goto("/vacancies");
      await page.reload();
      await expect(page.getByRole("heading", { level: 1, name: /search it vacancies/i })).toBeVisible();
    });
  });

  test("mobile navigation prioritizes search, opens/closes by keyboard, and returns focus to Menu trigger", async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      const page = await context.newPage();
      await page.goto("/");

      await expect(page.getByRole("link", { name: "Search", exact: true })).toBeVisible();

      const menuBtn = page.getByRole("button", { name: "Open menu" });
      await expect(menuBtn).toBeVisible();

      // Open via keyboard Enter
      await menuBtn.focus();
      await page.keyboard.press("Enter");
      await expect(menuBtn).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByRole("button", { name: "Close menu" })).toBeVisible();

      // Close via Escape and confirm focus returns to Open menu trigger
      await page.keyboard.press("Escape");
      await expect(menuBtn).toHaveAttribute("aria-expanded", "false");
      await expect(menuBtn).toBeFocused();

      // Open again and close via Close button; focus still returns to Open menu
      await menuBtn.click();
      await page.getByRole("button", { name: "Close menu" }).click();
      await expect(menuBtn).toHaveAttribute("aria-expanded", "false");
      await expect(menuBtn).toBeFocused();

      // Navigating via a drawer link closes the drawer without returning focus to Open menu
      await menuBtn.click();
      await page.locator("#mobile-nav-drawer").getByRole("link", { name: "For Employers" }).click();
      await expect(page).toHaveURL(/\/employer$/);
      await expect(page.getByRole("heading", { level: 1, name: /employer workspace/i })).toBeVisible();
      await expect(menuBtn).toHaveAttribute("aria-expanded", "false");
      await expect(page.locator("#mobile-nav-drawer")).not.toHaveAttribute("open", "");
      await expect(menuBtn).not.toBeFocused();
    } finally {
      await context.close();
    }
  });

  test("narrow mobile reflow (320px/360px), search-dock keyboard focus outlines, and coarse touch targets (#27)", async ({
    browser,
  }) => {
    const manifest = loadSeedManifest();

    await test.step("1. Narrow mobile viewports (320px and 360px) have zero horizontal overflow", async () => {
      for (const width of [320, 360]) {
        const context = await browser.newContext({ viewport: { width, height: 640 }, hasTouch: true });
        try {
          const page = await context.newPage();
          await page.goto("/");
          await expect(page.getByText(manifest.vacancies.primary.title)).toBeVisible();

          const overflow = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
          }));
          expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);

          const menuBox = await page.getByRole("button", { name: "Open menu" }).boundingBox();
          expect(menuBox).not.toBeNull();
          expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(width + 0.5);
        } finally {
          await context.close();
        }
      }
    });

    await test.step("2. Hero search-dock inputs and selects show visible keyboard focus outlines", async () => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      try {
        const page = await context.newPage();
        await page.goto("/");
        await expect(page.locator("#hero-q")).toBeVisible();

        // Focus the search dock via keyboard Tab traversal so :focus-visible matches.
        await page.locator("#hero-q").focus();
        await page.keyboard.press("Tab"); // -> Search vacancies button
        await page.keyboard.press("Shift+Tab"); // -> #hero-q via keyboard

        for (const selector of ["#hero-q", "#hero-opportunity", "#hero-work-format"]) {
          if (selector === "#hero-opportunity") {
            await page.keyboard.press("Tab"); // button
            await page.keyboard.press("Tab"); // #hero-opportunity
          } else if (selector === "#hero-work-format") {
            await page.keyboard.press("Tab"); // #hero-work-format
          }
          await expect(page.locator(selector)).toBeFocused();
          const outline = await page.locator(selector).evaluate((el) => {
            const style = getComputedStyle(el);
            return {
              style: style.outlineStyle,
              width: Number.parseFloat(style.outlineWidth),
            };
          });
          expect(outline.style).toBe("solid");
          expect(outline.width).toBeGreaterThanOrEqual(2);
        }
      } finally {
        await context.close();
      }
    });

    await test.step("3. Coarse-pointer mobile controls meet the 44x44px minimum touch target", async () => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
      try {
        const page = await context.newPage();
        await page.goto("/");
        await expect(page.getByText(manifest.vacancies.primary.title)).toBeVisible();

        const targets = await page.evaluate(() => {
          const selectors = [
            ".mobile-actions a",
            ".mobile-actions button",
            ".search-dock-input",
            ".search-dock-select",
            ".search-dock-submit",
            ".quick-chip",
            ".hero-employer-link",
            ".section-link",
            ".vacancy-title-link",
            ".vacancy-company-link",
            ".vacancy-view-link",
            ".footer-links a",
          ];
          return selectors.flatMap((sel) =>
            Array.from(document.querySelectorAll(sel)).map((el) => {
              const rect = el.getBoundingClientRect();
              return {
                sel,
                text: (el.getAttribute("aria-label") || el.textContent || el.id || "").trim().slice(0, 32),
                width: Math.round(rect.width),
                height: Math.round(rect.height),
              };
            }),
          );
        });

        expect(targets.length).toBeGreaterThan(0);
        for (const target of targets) {
          expect(
            target.height,
            `${target.sel} (${target.text}) height should be >= 44px`,
          ).toBeGreaterThanOrEqual(44);
          expect(
            target.width,
            `${target.sel} (${target.text}) width should be >= 44px`,
          ).toBeGreaterThanOrEqual(44);
        }
      } finally {
        await context.close();
      }
    });
  });

  test("authenticated workspace accessibility: landmarks, heading order, keyboard tablist, semantic tables, and narrow-mobile reflow (#58)", async ({
    browser,
  }) => {
    const manifest = loadSeedManifest();
    const password = getE2EPassword();

    await test.step("1. Candidate workspaces (/candidate/profile, /candidate/applications, /notifications) pass semantics and keyboard tablist checks", async () => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      try {
        const page = await context.newPage();
        await signInViaUi(page, manifest.users.candidate_other.email, password);

        // /candidate/profile
        await page.goto("/candidate/profile");
        await expect(
          page.getByRole("heading", { level: 1, name: /candidate profile & cvs/i }),
        ).toBeVisible();
        await assertWorkspaceSemantics(page, "/candidate/profile");

        // Verify Skip to main content link and programmatic hint association on FormField inputs
        const skipLink = page.getByRole("link", { name: /skip to main content/i });
        await expect(skipLink).toHaveAttribute("href", "#main-content");
        await expect(page.locator("#prof-headline")).toHaveAttribute(
          "aria-describedby",
          "prof-headline-hint",
        );
        await expect(page.locator("#prof-skill-input")).toHaveAttribute(
          "aria-describedby",
          "prof-skill-input-hint",
        );

        const profileTab = page.getByRole("tab", { name: /profile & privacy/i });
        const docsTab = page.getByRole("tab", { name: /private cv vault/i });
        const savedTab = page.getByRole("tab", { name: /saved/i });
        await expect(profileTab).toHaveAttribute("tabindex", "0");
        await expect(docsTab).toHaveAttribute("tabindex", "-1");
        await expect(page.getByRole("tabpanel")).toHaveAttribute(
          "aria-labelledby",
          (await profileTab.getAttribute("id")) ?? "",
        );

        await profileTab.focus();
        await page.keyboard.press("ArrowRight");
        await expect(docsTab).toBeFocused();
        await expect(docsTab).toHaveAttribute("aria-selected", "true");
        await expect(docsTab).toHaveAttribute("tabindex", "0");
        await expect(page.getByRole("tabpanel")).toHaveAttribute(
          "aria-labelledby",
          (await docsTab.getAttribute("id")) ?? "",
        );
        const tabOutline = await docsTab.evaluate((el) => {
          const style = getComputedStyle(el);
          return { style: style.outlineStyle, width: Number.parseFloat(style.outlineWidth) };
        });
        expect(tabOutline.style).toBe("solid");
        expect(tabOutline.width).toBeGreaterThanOrEqual(2);

        await page.keyboard.press("End");
        await expect(savedTab).toBeFocused();
        await expect(savedTab).toHaveAttribute("aria-selected", "true");
        await assertWorkspaceSemantics(page, "/candidate/profile#saved");

        // /candidate/applications
        await page.goto("/candidate/applications");
        await expect(
          page.getByRole("heading", { level: 1, name: /my applications & interviews/i }),
        ).toBeVisible();
        await assertWorkspaceSemantics(page, "/candidate/applications");

        const appsTab = page.getByRole("tab", { name: /^applications/i });
        const ivTab = page.getByRole("tab", { name: /^interviews/i });
        await appsTab.focus();
        await page.keyboard.press("ArrowRight");
        await expect(ivTab).toBeFocused();
        await expect(ivTab).toHaveAttribute("aria-selected", "true");
        await assertWorkspaceSemantics(page, "/candidate/applications#interviews");

        // /notifications (manual activation mode: ArrowRight moves focus, Enter activates)
        await page.goto("/notifications");
        await expect(page.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible();
        await assertWorkspaceSemantics(page, "/notifications");

        const allTab = page.getByRole("tab", { name: /^all/i });
        const unreadTab = page.getByRole("tab", { name: /^unread/i });
        await allTab.focus();
        await page.keyboard.press("ArrowRight");
        await expect(unreadTab).toBeFocused();
        await expect(allTab).toHaveAttribute("aria-selected", "true");
        await page.keyboard.press("Enter");
        await expect(unreadTab).toHaveAttribute("aria-selected", "true");

        // /vacancies/:id FitAssessmentPanel semantics & CV controls labeling
        await page.goto(`/vacancies/${manifest.vacancies.primary.id}`);
        await expect(
          page.getByRole("heading", { level: 1, name: manifest.vacancies.primary.title }),
        ).toBeVisible();
        await assertWorkspaceSemantics(page, "/vacancies/:id");
        const fitPanel = page.getByRole("complementary", { name: /fit assessment/i });
        const fitConsent = fitPanel.getByLabel(
          /i consent to analyze the selected cv for this request/i,
        );
        await expect(fitConsent).toHaveAccessibleDescription(/confirm consent for each assessment/i);
        await expect(fitPanel.getByRole("button", { name: /assess selected cv/i }))
          .toHaveAccessibleDescription(/confirm consent for each assessment/i);
      } finally {
        await context.close();
      }
    });

    await test.step("2. Employer (/employer) and Administrator (/admin) workspaces pass semantics, keyboard tablist, and table accessibility checks", async () => {
      const empContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const adminContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      try {
        const empPage = await empContext.newPage();
        await signInViaUi(empPage, manifest.users.employer_baseline.email, password);
        await expect(
          empPage.getByRole("heading", { level: 1, name: manifest.companies.baseline.name }),
        ).toBeVisible();
        await assertWorkspaceSemantics(empPage, "/employer");

        // Verify Employer tabs keyboard navigation (order-independent across standalone and full-suite runs)
        const applicantsTab = empPage.getByRole("tab", { name: /^applicants/i });
        const vacanciesTab = empPage.getByRole("tab", { name: /^vacancies/i });
        const postTab = empPage.getByRole("tab", { name: "Post vacancy" });
        const companyTab = empPage.getByRole("tab", { name: /company & verification/i });
        const initialActiveTab = empPage.locator('[role="tab"][aria-selected="true"]').first();
        await initialActiveTab.focus();
        await empPage.keyboard.press("Home");
        await expect(applicantsTab).toBeFocused();
        await expect(applicantsTab).toHaveAttribute("aria-selected", "true");
        await empPage.keyboard.press("ArrowRight");
        await expect(vacanciesTab).toBeFocused();
        await expect(vacanciesTab).toHaveAttribute("aria-selected", "true");
        await empPage.keyboard.press("ArrowRight");
        await expect(postTab).toBeFocused();
        await expect(postTab).toHaveAttribute("aria-selected", "true");
        await expect(empPage.getByRole("tabpanel")).toHaveAttribute(
          "aria-labelledby",
          (await postTab.getAttribute("id")) ?? "",
        );
        await assertWorkspaceSemantics(empPage, "/employer#post");
        const englishValues = await empPage
          .locator("#vac-eng option")
          .evaluateAll((opts) => opts.map((o) => (o as HTMLOptionElement).value));
        expect(englishValues).toEqual(["none", "basic", "intermediate", "advanced", "fluent"]);
        await postTab.focus();
        await empPage.keyboard.press("End");
        await expect(companyTab).toBeFocused();
        await expect(companyTab).toHaveAttribute("aria-selected", "true");
        await assertWorkspaceSemantics(empPage, "/employer#company");

        const adminPage = await adminContext.newPage();
        await signInViaUi(adminPage, manifest.users.admin.email, password);
        await expect(
          adminPage.getByRole("heading", { level: 1, name: /moderation & platform overview/i }),
        ).toBeVisible();
        await assertWorkspaceSemantics(adminPage, "/admin");

        const vacTab = adminPage.getByRole("tab", { name: /pending vacancies/i });
        const dirTab = adminPage.getByRole("tab", { name: /platform directory/i });
        await vacTab.focus();
        await adminPage.keyboard.press("End");
        await expect(dirTab).toBeFocused();
        await expect(dirTab).toHaveAttribute("aria-selected", "true");
        await assertWorkspaceSemantics(adminPage, "/admin#directory");

        const tableAudit = await adminPage.evaluate(() =>
          Array.from(document.querySelectorAll("table")).map((table) => ({
            hasCaption: Boolean(table.querySelector("caption")?.textContent?.trim()),
            headersWithoutScope: Array.from(table.querySelectorAll("th")).filter(
              (th) => th.getAttribute("scope") !== "col",
            ).length,
          })),
        );
        expect(tableAudit).toHaveLength(3);
        for (const table of tableAudit) {
          expect(table.hasCaption).toBe(true);
          expect(table.headersWithoutScope).toBe(0);
        }
      } finally {
        await empContext.close();
        await adminContext.close();
      }
    });

    await test.step("3. Authenticated workspaces reflow cleanly at 360px mobile with >= 44px coarse touch targets", async () => {
      const checks: Array<{ email: string; routes: string[] }> = [
        {
          email: manifest.users.candidate_other.email,
          routes: ["/candidate/profile", "/candidate/applications", "/notifications"],
        },
        {
          email: manifest.users.employer_baseline.email,
          routes: ["/employer"],
        },
        {
          email: manifest.users.admin.email,
          routes: ["/admin"],
        },
      ];

      for (const actor of checks) {
        const mobileContext = await browser.newContext({
          viewport: { width: 360, height: 640 },
          hasTouch: true,
        });
        try {
          const page = await mobileContext.newPage();
          await signInViaUi(page, actor.email, password);

          for (const route of actor.routes) {
            await page.goto(route);
            await expect(page.locator("h1#main-content")).toBeVisible();
            const metrics = await page.evaluate(() => ({
              scrollWidth: document.documentElement.scrollWidth,
              innerWidth: window.innerWidth,
              tabHeights: Array.from(document.querySelectorAll(".workspace-tab")).map((el) =>
                Math.round(el.getBoundingClientRect().height),
              ),
            }));
            expect(
              metrics.scrollWidth,
              `${route} horizontal overflow at 360px`,
            ).toBeLessThanOrEqual(metrics.innerWidth);
            expect(metrics.tabHeights.length).toBeGreaterThan(0);
            for (const h of metrics.tabHeights) {
              expect(h, `${route} workspace tab height`).toBeGreaterThanOrEqual(44);
            }
          }

          if (actor.email === manifest.users.candidate_other.email) {
            await page.goto(`/vacancies/${manifest.vacancies.primary.id}`);
            await expect(page.locator("h1#main-content")).toBeVisible();
            const fitPanel = page.getByRole("complementary", { name: /fit assessment/i });
            const controls = [
              fitPanel.getByRole("combobox", { name: /cv for this assessment/i }),
              fitPanel.locator("label.fit-consent-card"),
              fitPanel.getByRole("button", { name: /assess selected cv/i }),
            ];
            for (const control of controls) {
              await expect(control).toBeVisible();
              const rect = await control.boundingBox();
              expect(rect?.width ?? 0).toBeGreaterThanOrEqual(44);
              expect(rect?.height ?? 0).toBeGreaterThanOrEqual(44);
            }
            const hasHorizontalOverflow = await page.evaluate(() => {
              return document.documentElement.scrollWidth > window.innerWidth;
            });
            expect(hasHorizontalOverflow).toBe(false);
          }
        } finally {
          await mobileContext.close();
        }
      }
    });
  });

  test("desktop header keeps guest, candidate, and employer controls on one non-overlapping row across 920–1280px (#144)", async ({
    browser,
  }) => {
    const manifest = loadSeedManifest();
    const password = getE2EPassword();
    const desktopWidths = [920, 930, 940, 1024, 1139, 1140, 1280];

    const actors: Array<{
      role: "guest" | "candidate" | "employer";
      email?: string;
      expectedLinks: string[];
    }> = [
      {
        role: "guest",
        expectedLinks: ["Vacancies", "For Employers"],
      },
      {
        role: "candidate",
        email: manifest.users.candidate_other.email,
        expectedLinks: [
          "Vacancies",
          "For Employers",
          "My Applications",
          "Profile & CVs",
          "Notifications",
        ],
      },
      {
        role: "employer",
        email: manifest.users.employer_baseline.email,
        expectedLinks: ["Vacancies", "For Employers", "Notifications"],
      },
    ];

    for (const actor of actors) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      try {
        const page = await context.newPage();
        if (actor.email) {
          await signInViaUi(page, actor.email, password);
        }
        await page.goto("/");
        await expect(
          page.getByRole("heading", { level: 1, name: /find your first it opportunity/i }),
        ).toBeVisible();

        // Mobile drawer boundary just below 920px
        await page.setViewportSize({ width: 919, height: 800 });
        await expect(page.getByRole("button", { name: "Open menu" })).toBeVisible();

        for (const width of desktopWidths) {
          await page.setViewportSize({ width, height: 800 });
          const layout = await page.evaluate(() => {
            const header = document.querySelector("header.site-header")!;
            const headerRect = header.getBoundingClientRect();
            const selectors = [
              ".header-inner > .brand-link",
              ".desktop-nav .nav-link",
              ".desktop-actions > button",
              ".desktop-auth-slot > *",
            ];
            const items = selectors.flatMap((sel) =>
              Array.from(header.querySelectorAll(sel)).map((el) => {
                const r = el.getBoundingClientRect();
                return {
                  label: (
                    el.getAttribute("aria-label") ||
                    el.textContent ||
                    el.className
                  ).trim(),
                  left: r.left,
                  right: r.right,
                  top: r.top,
                  bottom: r.bottom,
                  width: r.width,
                  height: r.height,
                };
              }),
            );
            const navLinks = Array.from(
              header.querySelectorAll(".desktop-nav .nav-link"),
            ).map((el) => (el.textContent || "").trim());
            const lastNavRect = header
              .querySelector(".desktop-nav .nav-link:last-of-type")!
              .getBoundingClientRect();
            const themeBtnRect = header
              .querySelector(".desktop-actions > button")!
              .getBoundingClientRect();
            return {
              innerWidth: window.innerWidth,
              scrollWidth: document.documentElement.scrollWidth,
              headerHeight: headerRect.height,
              navLinks,
              navToActionsGap: themeBtnRect.left - lastNavRect.right,
              items,
            };
          });

          const tag = `${actor.role}@${width}px`;
          expect(layout.scrollWidth, `${tag}: horizontal overflow`).toBeLessThanOrEqual(
            layout.innerWidth,
          );
          expect(layout.headerHeight, `${tag}: single-row header height`).toBeLessThanOrEqual(70);
          expect(layout.navLinks, `${tag}: visible desktop nav links`).toEqual(
            actor.expectedLinks,
          );
          expect(
            layout.navToActionsGap,
            `${tag}: gap between last nav link and theme button`,
          ).toBeGreaterThanOrEqual(6);

          for (let i = 0; i < layout.items.length; i += 1) {
            const item = layout.items[i];
            expect(item.width, `${tag}: ${item.label} width`).toBeGreaterThan(0);
            expect(item.left, `${tag}: ${item.label} left bound`).toBeGreaterThanOrEqual(0);
            expect(item.right, `${tag}: ${item.label} right bound`).toBeLessThanOrEqual(
              layout.innerWidth,
            );
            if (i > 0) {
              const prev = layout.items[i - 1];
              expect(
                item.left,
                `${tag}: "${prev.label}" (${prev.right.toFixed(1)}) must not overlap "${item.label}" (${item.left.toFixed(1)})`,
              ).toBeGreaterThanOrEqual(prev.right - 0.5);
            }
          }
        }

        // Verify keyboard focus outline and clickability at the tightest 920px desktop width
        await page.setViewportSize({ width: 920, height: 800 });
        const themeBtn = page
          .locator(".desktop-actions")
          .getByRole("button", { name: /switch to (dark|light) theme/i });
        await expect(themeBtn).toBeVisible();
        if (actor.email) {
          const notificationsLink = page
            .locator(".desktop-nav")
            .getByRole("link", { name: "Notifications" });
          await notificationsLink.click();
          await expect(page).toHaveURL(/\/notifications$/);
        }
      } finally {
        await context.close();
      }
    }
  });
});
