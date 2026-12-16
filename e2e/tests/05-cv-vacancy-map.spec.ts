import { expect, test } from "@playwright/test";
import { buildSyntheticPdf, getE2EPassword, loadSeedManifest } from "../helpers/fixtures.ts";

test("a candidate ranks vacancies from a private CV on the landing page (#130)", async ({ page }) => {
  const seed = loadSeedManifest();
  await page.goto("/");
  await page.getByRole("link", { name: "Match vacancies to my CV" }).click();
  await page.getByRole("link", { name: "Sign in to match your CV" }).click();
  await page.getByLabel("Email address").fill(seed.users.candidate_other.email);
  await page.locator("#signin-password").fill(getE2EPassword());
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/\?cv-map=1$/);

  const cvLine = "Built Python services with Django.";
  await page.getByLabel("Upload a PDF or DOCX to your private CV vault").setInputFiles({
    name: "map-example.pdf", mimeType: "application/pdf", buffer: buildSyntheticPdf(cvLine),
  });
  const rank = page.getByRole("button", { name: "Rank vacancies" });
  const consent = page.getByRole("checkbox", { name: "Read this CV for this comparison" });
  await expect(rank).toBeDisabled();
  await consent.check();
  await rank.click();

  const results = page.getByRole("region", { name: "Vacancy matches" });
  const first = results.locator("ol > li").first();
  await expect(first.getByRole("link")).toHaveText(seed.vacancies.primary.title);
  await expect(first).toContainText("67% match");
  await first.getByText("Requirements and CV quotes").click();
  await expect(first.locator("q").first()).toHaveText(cvLine);
  await expect(first).toContainText("SQL — No CV excerpt");
  await expect(results.getByRole("link", { name: "SQLBolt interactive lessons" })).toBeVisible();
  await expect(consent).not.toBeChecked();
  await expect(rank).toBeDisabled();

  await page.getByLabel("CV to compare").selectOption("");
  await expect(results).toHaveCount(0);
  await expect(consent).not.toBeChecked();
});
