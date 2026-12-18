import { expect, test } from "@playwright/test";

// #632: Guardian Angel replaces the death of its equipped unit in combat: the
// Equipment dies instead and the unit is healed, exhausted and recalled.
test("Guardian Angel dies instead of its unit in combat and recalls the unit exhausted", async ({
  page,
}) => {
  await page.goto("/practice?scenario=guardian-angel");
  const panel = page.getByRole("form", { name: "Assign combat damage" });
  const confirm = panel.getByRole("button", { name: "Confirm damage" });
  await expect(panel).toContainText("Assign 3 damage");

  const more = panel.getByRole("button", { name: "More damage to b-unit-1" });
  // Guardian Angel's printed +1 Might (#777): 2 lethal to the first, 1 to the second.
  await more.nth(0).click();
  await more.nth(0).click();
  await more.nth(1).click();
  await expect(panel.getByTestId("damage-assigned")).toHaveText("Assigned 3 of 3");
  await expect(confirm).toBeEnabled();
  await confirm.click();

  const base = page.getByRole("region", { name: "Your Base" });
  const recalled = base.locator('[data-card-id="c83"]');
  await expect(recalled).toHaveCount(1);
  await expect(recalled).toHaveAttribute("data-exhausted", "true");
  await expect(recalled).toHaveAccessibleName(/^a-unit-2, unit, cost 2, 2 Might, exhausted$/);
  await expect(base.getByRole("img", { name: /Guardian Angel/ })).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Battlefield b-bf-3" }).getByRole("img", {
      name: /Guardian Angel/,
    }),
  ).toHaveCount(0);
});
