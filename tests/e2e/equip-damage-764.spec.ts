import { expect, test } from "@playwright/test";

// #764: Equip and Combat Damage in as few clicks as the rules allow.
test("playing an Equipment opens its Equip prompt and the Equip resolves itself", async ({
  page,
}) => {
  await page.goto("/practice?scenario=equipment");
  const base = page.getByRole("region", { name: "Your Base" });

  await page.getByRole("button", { name: /^Select Guardian Angel/ }).click();
  await page.getByRole("button", { name: "Confirm play" }).click();
  await expect(base.getByRole("img", { name: /^Guardian Angel, gear/ })).toBeVisible();

  // No second Select: the prompt says Equip is a separate step and offers it.
  const action = page.getByTestId("play-action");
  await expect(action).toContainText("Equip Guardian Angel?");
  await action.getByRole("button", { name: "Equip", exact: true }).click();
  await page.locator('[data-pick="eligible"]').first().click();

  await expect(page.getByTestId("chain-action")).toHaveText("Resolve");
});

test("Auto-assign fills a legal split so Confirm damage is one click away", async ({ page }) => {
  await page.goto("/practice?scenario=assign-damage");
  const form = page.getByRole("form", { name: "Assign combat damage" });
  await expect(form).toBeVisible();
  await expect(form.getByRole("button", { name: "Confirm damage" })).toBeDisabled();

  await form.getByTestId("auto-assign").click();
  await expect(form.getByTestId("damage-assigned")).toContainText("Assigned 2 of 2");
  await expect(form.getByRole("button", { name: "Confirm damage" })).toBeEnabled();

  await form.getByRole("button", { name: "Confirm damage" }).click();
  await expect(form).toBeHidden();
});
