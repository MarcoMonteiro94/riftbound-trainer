import { expect, test, type Page } from "@playwright/test";

// #619/#1390: Falling Star errata oficial "Deal 3 to a unit. Deal 3 to a unit."
// chooses both targets while the spell is played (355.6), before it goes on the
// chain; the same unit may be chosen twice, and one chain item deals both 3s.
const TABLE = '[data-testid="match-table"]';
const decision = (page: Page) => page.getByTestId("decision");

test("Falling Star: both targets on play, same unit twice, one chain item", async ({ page }) => {
  await page.goto("/practice?scenario=falling-star");
  await expect(page.locator(TABLE)).toBeVisible();

  await page
    .getByRole("button", { name: /^Select Falling Star/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Confirm play" }).click();
  const toast = page.getByTestId("target-toast");
  await expect(toast).toContainText("Choose target from Falling Star");
  const firstPick = page.locator('[data-pick="eligible"]').first();
  const targetId = await firstPick.getAttribute("data-pick-id");
  expect(targetId).toBeTruthy();
  await firstPick.click();
  // The second target is still chosen while playing the spell.
  await expect(toast).toContainText("Choose target from Falling Star");
  const secondPick = page.locator(`[data-pick-id="${targetId}"]`);
  await expect(secondPick).toHaveAttribute("data-pick", "eligible");
  await secondPick.click();
  await expect(toast).toHaveCount(0);
  // The spell is one chain item; its damage has not been marked yet.
  await expect(page.locator(`[data-card-id="${targetId}"]`)).not.toHaveAttribute("data-damage");

  const action = page.getByTestId("chain-action");
  await expect(action).toHaveText(/^(Pass|Resolve)$/);
  await action.click();
  await expect(action).toHaveText(/^(Pass|Resolve)$/);
  await action.click();

  // Both Deals resolved in one window (3 + 3), with no further decision, and the
  // unit died in the Cleanup.
  await expect(decision(page)).toContainText("No decision pending.");
  await expect(page.locator(`[data-card-id="${targetId}"]`)).toHaveCount(0);
});
