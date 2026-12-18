import { expect, test } from "@playwright/test";

// #753: Azir - Emperor of the Sands gives his Sand Soldiers [Weaponmaster]; the
// Sand Soldier his ability plays asks whether to take an Equipment you control
// and, once chosen, the Equipment is attached to it.
test("a Sand Soldier played by Azir offers Weaponmaster and takes the Equipment", async ({
  page,
}, testInfo) => {
  await page.goto("/practice?scenario=azir-weaponmaster");
  const base = page.getByRole("region", { name: "Your Base" });
  const decision = page.getByTestId("decision");
  const pass = page.getByTestId("chain-action");
  const passChain = async () => {
    await pass.click();
    await expect(page.getByTestId("active-seat")).toHaveText("Player 2");
    await pass.click();
  };

  await page.getByRole("button", { name: /^Select Guardian Angel/ }).click();
  await page.getByRole("button", { name: "Confirm play" }).click();
  await expect(base.getByRole("img", { name: /^Guardian Angel, gear/ })).toBeVisible();

  await page.getByRole("button", { name: /^Abilities of Azir/ }).click();
  await page
    .getByRole("button", { name: /^Activate: Play a 2 Might Sand Soldier unit token to your base/ })
    .click();
  await passChain();

  await expect(decision).toContainText(
    "Sand Soldier (Weaponmaster): attach up to 1 Equipment to it",
  );
  // Desktop lists the choice in the decision panel; the phone picks it on the table.
  const pick =
    testInfo.project.name === "desktop"
      ? decision.getByRole("button", { name: /Guardian Angel \(in your Base, unequipped\)/ })
      : page.getByRole("button", { name: /^Choose Guardian Angel/ });
  await pick.click();
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await passChain();
  await expect(decision).toContainText("No decision pending.");

  await expect(
    base.getByRole("img", {
      name: /^Sand Soldier, unit.*Weaponmaster, with Guardian Angel attached$/,
    }),
  ).toBeVisible();
});
