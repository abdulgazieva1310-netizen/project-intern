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
    } finally {
      await context.close();
    }
  });
});
