import { expect, test } from "@playwright/test";

test("playing another card makes Noxus Hopeful affordable with Legion", async ({ page }) => {
  await page.goto("/practice?scenario=legion-discount");
  const hopeful = page.getByRole("button", { name: /^Select Noxus Hopeful/ }).first();
  const runes = page.getByRole("region", { name: /: Runes$/ }).last();
  await expect(runes).toContainText("3 ready · 0 exhausted");
  await expect(hopeful).toBeDisabled();

  await page
    .getByRole("button", { name: /^Select a-unit-1/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Play here: Your Base" }).click();
  await expect(runes).toContainText("2 ready · 1 exhausted");
  await expect(hopeful).toBeEnabled();

  await hopeful.click();
  await page.getByRole("button", { name: "Play here: Your Base" }).click();
  await expect(
    page.getByRole("region", { name: "Your Base" }).getByRole("img", { name: /^Noxus Hopeful/ }),
  ).toBeVisible();
  await expect(runes).toContainText("0 ready · 3 exhausted");
});
