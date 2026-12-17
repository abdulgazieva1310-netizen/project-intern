import { expect, test } from "@playwright/test";

test("Jooble discovery stays separate from local vacancies and uses its original link", async ({ page }) => {
  await page.route(/\/api\/vacancies\/(?:\?|$)/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), jooble_available: true } });
  });
  let calls = 0;
  await page.route(/\/api\/vacancies\/jooble\//, async (route) => {
    calls += 1;
    expect(new URL(route.request().url()).searchParams.get("q")).toBe("QA");
    if (calls === 1) {
      await route.fulfill({ status: 503, json: { detail: "Unavailable" } });
      return;
    }
    await route.fulfill({
      json: {
        results: [{
          id: "42",
          title: "QA Intern",
          company: "Example Co",
          location: "Almaty",
          opportunity_type: "internship",
          source: "Jooble",
          source_url: "https://kz.jooble.org/jdp/42?ref=partner",
        }],
      },
    });
  });
  await page.goto("/vacancies");
  await page.getByPlaceholder("Job title, company or keyword").fill("QA");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/q=QA/);
  const section = page.getByRole("region", { name: "Discover more opportunities" });
  const search = section.getByRole("button", { name: "Search external vacancies" });
  await expect(section).toContainText("Find additional internships and junior IT vacancies through Jooble.");
  await expect(section.getByText("External opportunities · Jooble")).toBeVisible();
  await expect(search).toHaveClass(/btn-primary/);
  await expect(search).toBeVisible();
  expect(calls).toBe(0);
  await search.click();
  await expect(section.getByRole("alert")).toContainText("Jooble search unavailable");
  await expect(page.getByRole("heading", { name: "InternRadar vacancies", exact: true })).toBeVisible();
  await search.click();
  const card = section.getByRole("article");
  await expect(card.getByRole("heading", { name: "QA Intern" })).toBeVisible();
  await expect(card.getByRole("link", { name: "View on Jooble" })).toHaveAttribute(
    "href", "https://kz.jooble.org/jdp/42?ref=partner",
  );
  await expect(card.getByRole("button")).toHaveCount(0);
  await page.getByLabel("Experience requirement").selectOption("false");
  await Promise.all([
    page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === "/api/vacancies/" && url.searchParams.get("experience_required") === "false";
    }),
    page.getByRole("button", { name: "Apply filters" }).click(),
  ]);
  await expect(section).toHaveCount(0);
});

test("empty-state guidance follows the applied Jooble location", async ({ page }) => {
  await page.route(/\/api\/vacancies\/(?:\?|$)/, (route) => route.fulfill({
    json: { results: [], count: 0, page: 1, page_size: 20, previous: null, next: null, jooble_available: true },
  }));
  const requests: URL[] = [];
  await page.route(/\/api\/vacancies\/jooble\//, (route) => {
    requests.push(new URL(route.request().url()));
    return route.fulfill({ json: { results: [] } });
  });

  await page.goto("/vacancies?q=QA");
  const search = page.getByRole("button", { name: "Search external vacancies" });
  const guidance = page.getByText(/Use Search external vacancies/);
  await expect(guidance).toBeVisible();
  for (const [country, city] of [["Uzbekistan", "Almaty"], ["Kazakhstan", "Tashkent"]]) {
    await page.getByLabel("Country", { exact: true }).fill(country);
    await page.getByLabel("City", { exact: true }).fill(city);
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page.getByText("No matching vacancies on InternRadar.", { exact: true })).toBeVisible();
    await expect(search).toHaveCount(0);
    await expect(guidance).toHaveCount(0);
  }
  await page.getByLabel("Country", { exact: true }).fill("ҚАЗАҚСТАН");
  await page.getByLabel("City", { exact: true }).fill("Нур-Султан");
  await expect(search).toHaveCount(0);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(guidance).toBeVisible();
  expect(requests).toHaveLength(0);
  await search.click();
  await expect(page.getByText("No matching Jooble vacancies.")).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(Object.fromEntries(requests[0].searchParams)).toEqual({ q: "QA", country: "ҚАЗАҚСТАН", city: "Нур-Султан" });
});

test("the default deployment keeps Jooble disabled", async ({ page, request }) => {
  expect((await request.get("/api/vacancies/jooble/")).status()).toBe(404);
  await page.goto("/vacancies");
  await expect(page.getByRole("status").filter({ hasText: "found" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Search external vacancies" })).toHaveCount(0);
});
