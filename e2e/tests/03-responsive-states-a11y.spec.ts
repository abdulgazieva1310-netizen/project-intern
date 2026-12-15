import { expect, test } from "@playwright/test";
import { loadSeedManifest } from "../helpers/fixtures.ts";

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
});
