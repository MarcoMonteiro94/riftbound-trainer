import { expect, test, type Page } from "@playwright/test";
import { clickHeaderButton, pinOneGame } from "./helpers";
import { openHistory, openPlay } from "./support/play";

test.beforeEach(({ page }) => pinOneGame(page));

// #600: the match in progress survives a reload (and reopening a bare /practice
// or "Continue match" in the /play History window, #1301), and a finished match becomes
// a local result it lists with a same-shuffle replay and a delete button.

const table = (page: Page) => page.getByTestId("match-table");
const header = (page: Page) => page.locator("header");

async function seq(page: Page): Promise<number> {
  return Number(await table(page).getAttribute("data-seq"));
}

/** Keeps the opening hand and starts the game if it is the human who goes first. */
async function openGame(page: Page) {
  await page.goto("/practice?seed=3&vs=bot&setup=auto");
  await expect(page.getByRole("heading", { name: "Your mulligan" })).toBeVisible();
  await page.getByRole("button", { name: "Keep hand" }).click();
  const start = page.getByRole("button", { name: "Start game" });
  const turn = header(page).getByText(/^Turn \d/);
  await expect(start.or(turn)).toBeVisible();
  if (await start.isVisible()) await start.click();
  await expect(turn).toBeVisible();
}

test("a reload resumes the match instead of going back to the mulligan", async ({ page }) => {
  await openGame(page);
  const before = await seq(page);
  expect(before).toBeGreaterThan(0);

  await page.reload();
  await expect(table(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your mulligan" })).toHaveCount(0);
  await expect(header(page).getByText(/^Turn \d/)).toBeVisible();
  expect(await seq(page)).toBeGreaterThanOrEqual(before);
});

test("the hub continues the match, and a bare /practice reopens it", async ({ page }) => {
  await openGame(page);
  await openPlay(page);
  await openHistory(page);
  const cta = page.getByTestId("continue-cta");
  await expect(cta).toBeVisible();
  await cta.click();
  await expect(page).toHaveURL(/\/practice\?seed=3/);
  await expect(table(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your mulligan" })).toHaveCount(0);

  await page.goto("/practice");
  await expect(page).toHaveURL(/\/practice\?seed=3/);
  await expect(page.getByRole("heading", { name: "Your mulligan" })).toHaveCount(0);
});

test("a finished match is listed in the hub with a same-shuffle replay and can be deleted", async ({
  page,
}) => {
  await openGame(page);
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  await expect(page.getByTestId("game-result")).toBeVisible();

  await openPlay(page);
  await openHistory(page);
  await expect(page.getByTestId("continue-cta")).toHaveCount(0);
  const rows = page.getByTestId("recent-match");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Lost");
  await expect(rows.first()).toContainText("Conceded");
  // #666: deck vs deck in the title; the seed only in the detail line.
  await expect(rows.first().getByTestId("recent-match-title")).not.toContainText("Seed");
  await expect(rows.first().getByTestId("recent-match-seed")).toHaveText("Seed 3");

  await rows
    .first()
    .getByRole("link", { name: /^Rematch/ })
    .click();
  // A Rematch draws a new seed (#677).
  await expect(page).toHaveURL(/\/practice\?seed=\d+/);
  await expect(page).not.toHaveURL(/seed=3(&|$)/);
  await expect(page.getByRole("heading", { name: "Your mulligan" })).toBeVisible();

  await openPlay(page);
  await openHistory(page);
  await page.getByRole("button", { name: /^Delete match/ }).click();
  await expect(page.getByTestId("recent-matches")).toHaveCount(0);
});
