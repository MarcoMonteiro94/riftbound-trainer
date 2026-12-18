import { expect, test } from "@playwright/test";

// #768: the Weaponmaster prompt is not cut by the bottom bar on phones, and
// Azir's ability resolves itself with "Resolve triggers automatically".
test("Weaponmaster prompt is fully visible and Azir's ability passes by itself", async ({
  page,
}, testInfo) => {
  await page.goto("/practice?scenario=azir-auto-768");
  const decision = page.getByTestId("decision");
  const pass = page.getByTestId("chain-action");

  await page.getByRole("button", { name: /^Select Guardian Angel/ }).click();
  await page.getByRole("button", { name: "Confirm play" }).click();
  await expect(
    page
      .getByRole("region", { name: "Your Base" })
      .getByRole("img", { name: /^Guardian Angel, gear/ }),
  ).toBeVisible();

  await page.getByRole("button", { name: /^Abilities of Azir/ }).click();
  await page
    .getByRole("button", { name: /^Activate: Play a 2 Might Sand Soldier unit token to your base/ })
    .click();
  // No manual Resolve: the opponent already holds Priority.
  await expect(page.getByTestId("active-seat")).toHaveText("Player 2");
  await pass.click();

  await expect(decision).toContainText(
    "Sand Soldier (Weaponmaster): attach up to 1 Equipment to it",
  );
  const prompt = decision.getByText("Sand Soldier (Weaponmaster): attach up to 1 Equipment to it");
  const box = (await prompt.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  // Nothing else overlaps the prompt text (the bottom bar must not cover it).
  // The phone bar shows the whole sentence: no ellipsis clamps the lead.
  const clamped = await prompt.evaluate((el) => el.scrollHeight > el.clientHeight + 1);
  expect(clamped).toBe(false);
  const covered = await prompt.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !(top === el || el.contains(top));
  });
  expect(covered).toBe(false);
  await page.screenshot({
    path: testInfo.outputPath(`weaponmaster-${viewport.width}.png`),
  });
});
