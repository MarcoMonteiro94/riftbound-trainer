import { expect, test, type Page } from "@playwright/test";

// #619: Falling Star ("Deal 3 to a unit. Deal 3 to a unit.") asks for the
// first target when played and for the second only when it resolves, after the
// first deal; the same unit may be chosen twice.
const TABLE = '[data-testid="match-table"]';
const decision = (page: Page) => page.getByTestId("decision");

test("Falling Star: first target on play, second after the first deal, same unit twice", async ({
  page,
}) => {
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
  await expect(toast).toHaveCount(0);
  // Only the first deal is pending; its damage has not been marked yet.
  await expect(page.locator(`[data-card-id="${targetId}"]`)).not.toHaveAttribute("data-damage");

  const action = page.getByTestId("chain-action");
  await expect(action).toHaveText(/^(Pass|Resolve)$/);
  await action.click();
  await expect(action).toHaveText(/^(Pass|Resolve)$/);
  await action.click();

  // Resolving deals 3 to the first target, then asks for the second.
  await expect(decision(page)).toContainText("Falling Star: choose 1 unit");
  // #1163: Minimize exposes the table target while the centred decision is open.
  await decision(page).getByRole("button", { name: "Minimize" }).click();
  await expect(page.locator(`[data-card-id="${targetId}"]`)).toHaveAttribute("data-damage", "3");
  await expect(page.locator(`[data-pick-id="${targetId}"]`)).toBeVisible();
  await page.locator(`[data-pick-id="${targetId}"]`).click();
  await page.getByRole("button", { name: "Show decision" }).click();
  await expect(decision(page)).toHaveAttribute("role", "dialog");
  await decision(page).getByRole("button", { name: "Confirm" }).click();
  await expect(decision(page)).toContainText("No decision pending.");
  // The same unit took both deals (3 + 3) and died in the Cleanup.
  await expect(page.locator(`[data-card-id="${targetId}"]`)).toHaveCount(0);
});
