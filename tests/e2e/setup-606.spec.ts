import { expect, test, type Page } from "@playwright/test";

// Interactive setup (#606): /practice?seed=3&setup=interactive. Seed 3 gives the
// coin toss to Player 1 (the human at this screen); seed 1 gives it to the bot.
// Battlefield pick (secret) → coin toss → first or second → mulligan → start.

const header = (page: Page) => page.getByTestId("match-header");

/** A click before hydration is lost: retry until the pick prompt gives way. */
async function pickBattlefield(page: Page, index: number): Promise<void> {
  const pick = page.getByTestId("battlefield-pick");
  // Past the pick: the waiting note, or already the next step (a fast bot).
  const next = page.getByTestId("setup-waiting").or(page.getByTestId("turn-order-pick"));
  await expect(async () => {
    if ((await pick.count()) > 0)
      await pick.getByRole("button").nth(index).click({ timeout: 1_000 });
    await expect(next.or(page.getByTestId("turn-order-waiting"))).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 10_000 });
}

test("pick a battlefield, win the toss, go second: the opponent opens", async ({ page }) => {
  await page.goto("/practice?seed=3&setup=interactive");

  const pick = page.getByTestId("battlefield-pick");
  await expect(pick.getByRole("heading", { name: "Choose your battlefield" })).toBeVisible();
  await expect(pick.getByRole("list", { name: "Battlefields" }).getByRole("button")).toHaveCount(3);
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
  await page.goto("/practice?seed=1&setup=interactive");
  await pickBattlefield(page, 1);
  // The bot picked its battlefield and won the toss; it chooses without us.
  await expect(page.locator("p[aria-live=polite]").first()).toHaveText("Mulligan");
  await expect(page.getByTestId("battlefield-pick")).toHaveCount(0);
  await expect(page.getByTestId("turn-order-pick")).toHaveCount(0);
});

test("the default practice link keeps the automatic setup", async ({ page }) => {
  await page.goto("/practice?seed=3");
  await expect(page.getByTestId("battlefield-pick")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /mulligan/i })).toBeVisible();
});
