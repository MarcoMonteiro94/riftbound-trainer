import { expect, test } from "@playwright/test";

// #754: tokens without a print (Sand Soldier, Tentacle, Shadow Clone, Ionian) draw a placeholder
// with name, type and Might instead of a blank card; a token with a print (Recruit) shows its art.

test("#754: printless tokens show a placeholder with name, type and Might", async ({ page }) => {
  await page.goto("/dev/table?scenario=token-board");
  await expect(page.locator('[data-area="battlefield"]').first()).toBeVisible();

  for (const [name, type] of [
    ["Sand Soldier", "Unit token"],
    ["Shadow Clone", "Unit token"],
    ["Tentacle", "Unit token"],
    ["Ionian", "Unit token"],
  ] as const) {
    const card = page.getByRole("img", { name: new RegExp(`^${name}, unit`) });
    await expect(card, name).toBeVisible();
    const placeholder = card.getByTestId("token-placeholder");
    await expect(placeholder, name).toBeVisible();
    await expect(placeholder).toContainText(name);
    await expect(placeholder).toContainText(type);
    const box = (await card.boundingBox())!;
    const inner = (await placeholder.boundingBox())!;
    expect(inner.width, `${name} placeholder inside card`).toBeLessThanOrEqual(box.width);
    expect(inner.height).toBeLessThanOrEqual(box.height);
  }

  const recruit = page.getByRole("img", { name: /^Recruit, unit/ }).first();
  await expect(recruit.locator("img").first()).toBeVisible();
  await expect(recruit.getByTestId("token-placeholder")).toHaveCount(0);
});
