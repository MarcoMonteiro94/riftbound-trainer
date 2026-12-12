import { expect, test, type Page } from "@playwright/test";

const AREAS = ["opponent", "battlefields", "you", "hand", "panel"] as const;

const table = (page: Page) => page.getByTestId("match-table");

test("the home links to /practice", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: /practice/i }).click();
  await expect(page).toHaveURL(/\/practice/);
  await expect(table(page)).toBeVisible();
});

test("/practice?seed=1 shows every area without horizontal scroll", async ({ page }) => {
  await page.goto("/practice?seed=1");
  await expect(table(page)).toBeVisible();
  for (const area of AREAS) {
    await expect(page.locator(`[data-area="${area}"]`)).toBeVisible();
  }
  await expect(page.locator('[data-area="battlefield"]')).toHaveCount(2);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("the same scenario twice shows the same seq", async ({ page }) => {
  await page.goto("/practice?scenario=opponent-turn");
  const first = await table(page).getAttribute("data-seq");
  expect(Number(first)).toBeGreaterThan(0);
  await page.goto("/practice?scenario=opponent-turn");
  await expect(table(page)).toHaveAttribute("data-seq", first!);
});

test("without a seed the page picks one and keeps it in the URL", async ({ page }) => {
  await page.goto("/practice");
  await expect(page).toHaveURL(/\/practice\?seed=\d+$/);
  await expect(table(page)).toBeVisible();
});

test("an unknown scenario explains itself and offers a new match", async ({ page }) => {
  await page.goto("/practice?scenario=nope");
  await expect(page.getByRole("alert").filter({ hasText: "nope" })).toBeVisible();
  await page.getByRole("link", { name: /new practice match/i }).click();
  await expect(table(page)).toBeVisible();
});

test("a long bad value wraps instead of widening the page", async ({ page }) => {
  await page.goto(`/practice?scenario=${"x".repeat(200)}`);
  await expect(page.getByRole("link", { name: /new practice match/i })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
