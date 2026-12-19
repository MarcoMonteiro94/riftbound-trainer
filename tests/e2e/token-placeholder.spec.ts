import { expect, test } from "@playwright/test";

// #754: tokens without a print (Sand Soldier, Tentacle, Shadow Clone, Ionian) draw a placeholder
// with name, type and Might instead of a blank card; a token with a print (Recruit) shows its art.
// #865: the placeholder is a token frame over the creator card art cropped as the backdrop.

// 1x1 PNG: keep the creator art load from depending on the network.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test("#754/#865: printless tokens show a framed placeholder over creator art", async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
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
    await expect(
      placeholder.getByTestId("token-backdrop-art"),
      `${name} creator art`,
    ).toBeVisible();
    const box = (await card.boundingBox())!;
    const inner = (await placeholder.boundingBox())!;
    expect(inner.width, `${name} placeholder inside card`).toBeLessThanOrEqual(box.width);
    expect(inner.height).toBeLessThanOrEqual(box.height);
  }

  const recruit = page.getByRole("img", { name: /^Recruit, unit/ }).first();
  await expect(recruit.locator("img").first()).toBeVisible();
  await expect(recruit.getByTestId("token-placeholder")).toHaveCount(0);
});
