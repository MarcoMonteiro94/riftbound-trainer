import { expect, test } from "@playwright/test";
import { openChainList } from "./helpers";

// "flow-from-trash": the viewer (p2) played a-flow (cost 2) and it sits in their Trash;
// its Flow cost is 1, and 1 of their 3 runes is still ready.
const runes = (page: import("@playwright/test").Page) =>
  page.getByRole("region", { name: /: Runes$/ }).last();

test.beforeEach(async ({ page }) => {
  await page.goto("/practice?scenario=flow-from-trash");
  await expect(page.getByTestId("match-table")).toBeVisible();
});

test("a Flow card in the Trash is offered and played for its Flow cost", async ({ page }) => {
  const zone = page.getByRole("region", { name: "Playable from Trash" });
  await expect(zone).toBeVisible();
  await expect(runes(page)).toContainText("1 ready · 2 exhausted");
  await zone.getByRole("button", { name: /^Select a-flow/ }).click();
  await expect(page.getByRole("status")).toHaveText("Play a-flow?");
  await page.getByRole("button", { name: "Confirm play" }).click();
  await expect(runes(page)).toContainText("0 ready · 3 exhausted");
  await expect(zone).toHaveCount(0);
  await openChainList(page);
  await expect(
    page.getByRole("region", { name: "Chain", exact: true }).getByRole("listitem"),
  ).toHaveCount(1);
});

test("cancelling leaves the card in the Trash", async ({ page }) => {
  const zone = page.getByRole("region", { name: "Playable from Trash" });
  await zone.getByRole("button", { name: /^Select a-flow/ }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(zone).toBeVisible();
  await expect(runes(page)).toContainText("1 ready · 2 exhausted");
});
