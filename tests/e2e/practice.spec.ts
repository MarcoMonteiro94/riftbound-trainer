import { expect, test, type Page } from "@playwright/test";
import { openMenu, pinOneGame } from "./helpers";

test.beforeEach(({ page }) => pinOneGame(page));

const AREAS = ["opponent", "battlefields", "you", "hand", "panel"] as const;

const table = (page: Page) => page.getByTestId("match-table");

test("the home links to /practice", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("link", { name: /practice/i })
    .first()
    .click();
  await expect(page).toHaveURL(/\/practice/);
  await expect(table(page)).toBeVisible();
});

test("/practice?seed=1 shows every area without horizontal scroll", async ({ page }) => {
  await page.goto("/practice?seed=1&setup=auto");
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

test("the header controls stay in reach at the hand on a phone", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "the turn cell is a phone layout");
  await page.goto("/practice?seed=1&vs=hotseat");
  await expect(table(page)).toBeVisible();
  const hand = page.locator('[data-area="hand"]');
  await hand.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const header = page.getByTestId("match-header");
  await openMenu(page);
  for (const name of ["Undo", "Redo", "Log", "Concede"]) {
    await expect(header.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
  }
  // #504: no app header; the turn and Menu are the top cell of the icon column, top right,
  // never over the hand.
  const cell = (await header.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(cell.y).toBeLessThanOrEqual(8);
  expect(cell.x + cell.width).toBeGreaterThanOrEqual(viewport.width - 8);
  expect(cell.width).toBeLessThanOrEqual(48);
  expect(cell.height).toBeLessThanOrEqual(44);
  const handBox = (await hand.boundingBox())!;
  expect(handBox.y).toBeGreaterThanOrEqual(cell.y + cell.height);
  await expect(hand).toBeInViewport({ ratio: 1 });
});

test("Undo and Redo sit in the header on every viewport", async ({ page }) => {
  await page.goto("/practice?seed=1&vs=hotseat");
  await openMenu(page);
  const header = page.getByTestId("match-header");
  await expect(header.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();
  await expect(header.getByRole("button", { name: "Redo", exact: true })).toBeDisabled();
});
