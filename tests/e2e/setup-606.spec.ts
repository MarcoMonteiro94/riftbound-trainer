import { expect, test, type Page } from "@playwright/test";
import { openMenu, pickBattlefield } from "./helpers";

// Interactive setup (#606, the default against the bot): /practice?seed=3. Seed 3 gives the
// coin toss to Player 1 (the human at this screen); seed 1 gives it to the bot.
// Battlefield pick (secret) → coin toss → first or second → mulligan → start.

const header = (page: Page) => page.getByTestId("match-header");

test("pick a battlefield, win the toss, go second: the opponent opens", async ({ page }) => {
  await page.goto("/practice?seed=3");

  const pick = page.getByTestId("battlefield-pick");
  await expect(pick.getByRole("heading", { name: "Choose your battlefield" })).toBeVisible();
  await expect(
    pick.getByRole("list", { name: "Battlefields" }).locator("button:not([data-view-card])"),
  ).toHaveCount(3);
  await pickBattlefield(page, 0);

  const toss = page.getByTestId("turn-order-pick");
  await expect(toss.getByRole("heading", { name: "You won the coin toss" })).toBeVisible();
  await toss.getByRole("button", { name: "Go second" }).click();

  // The opponent opens the mulligan, then it is ours; the First Player is shown.
  await expect(page.getByRole("heading", { name: "Your mulligan" })).toBeVisible();
  await expect(page.getByTestId("mulligan")).toContainText("First Player: Opponent");
  await page.getByRole("button", { name: "Keep hand" }).click();

  await expect(header(page).getByText(/^Turn \d/)).toBeVisible();
  await expect(header(page)).toHaveAttribute("data-turn", "other");
});

test("the bot wins the toss and chooses its own turn order", async ({ page }) => {
  await page.goto("/practice?seed=1");
  await pickBattlefield(page, 1);
  // The bot picked its battlefield and won the toss; it chooses without us.
  await expect(page.locator("p[aria-live=polite]").first()).toHaveText("Mulligan");
  await expect(page.getByTestId("battlefield-pick")).toHaveCount(0);
  await expect(page.getByTestId("turn-order-pick")).toHaveCount(0);
});

test("?setup=auto keeps the automatic setup", async ({ page }) => {
  await page.goto("/practice?seed=3&setup=auto");
  await expect(page.getByTestId("battlefield-pick")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /mulligan/i })).toBeVisible();
});

test("the turn log lists the setup: picks, battlefields, coin toss and turn order", async ({
  page,
}) => {
  await page.goto("/practice?seed=3");
  await pickBattlefield(page, 0);
  await page.getByTestId("turn-order-pick").getByRole("button", { name: "Go second" }).click();
  await expect(page.getByRole("heading", { name: "Your mulligan" })).toBeVisible();
  await openMenu(page);
  const toggle = page.getByRole("button", { name: "Log", exact: true });
  if (await toggle.isVisible()) await toggle.click();
  const log = page.getByTestId("turn-log");
  await expect(log).toBeVisible();
  await expect(log.getByText("You chose a battlefield")).toBeVisible();
  await expect(log.getByText("Opponent chose a battlefield")).toBeVisible();
  await expect(log.getByText(/^Battlefields revealed: /)).toBeVisible();
  await expect(log.getByText("You won the coin toss")).toBeVisible();
  await expect(log.getByText("You chose to go second")).toBeVisible();
});
