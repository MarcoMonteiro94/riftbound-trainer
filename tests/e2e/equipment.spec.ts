import { expect, test } from "@playwright/test";

test("Quick-Draw increases the unit's displayed Might when its Play Effect resolves", async ({
  page,
}) => {
  await page.goto("/practice?scenario=quick-draw");
  const base = page.getByRole("region", { name: "Your Base" });
  await expect(base.getByRole("img", { name: /^a-unit-2, unit, cost 2, 2 Might/ })).toBeVisible();
  await page
    .getByRole("button", { name: /^Select Quick-Draw Gear/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Confirm play" }).click();
  const pass = page.getByTestId("chain-action");
  await expect(pass).toHaveText("Resolve");
  await pass.click();
  await expect(page.getByTestId("active-seat")).toHaveText("Player 2");
  await pass.click();
  await expect(base.getByRole("img", { name: /^a-unit-2, unit, cost 2, 4 Might/ })).toBeVisible();
});
