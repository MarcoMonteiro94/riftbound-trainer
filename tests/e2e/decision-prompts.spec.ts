import { expect, test, type Page } from "@playwright/test";

// #639: a "choose objects" heading names the card and what it does to the
// objects ("Incinerate: choose a target", "Annie - Dark Child: ready up to 2
// runes"), not "Choose 1 object.". Screenshots for the board review go to
// factory/board-shots/i639-r1-*.png when SHOTS=1.
const TABLE = '[data-testid="match-table"]';
const decision = (page: Page) => page.getByTestId("decision");

async function shot(page: Page, name: string, project: string) {
  if (process.env.SHOTS !== "1") return;
  await page.screenshot({ path: `factory/board-shots/i639-r1-${project}-${name}.png` });
}

test("Incinerate's target on play names the card", async ({ page }, testInfo) => {
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator(TABLE)).toBeVisible();
  await page.getByRole("button", { name: /^Select Incinerate/ }).click();
  await page.getByRole("button", { name: "Confirm play" }).click();
  await expect(page.locator('[data-pick="eligible"]')).toHaveCount(2);
  await expect(decision(page)).toContainText("Incinerate: choose a target");
  await expect(decision(page)).not.toContainText("object");
  await shot(page, "incinerate", testInfo.project.name);
});

test("Annie - Dark Child's trigger names the card and the action", async ({ page }, testInfo) => {
  await page.goto("/practice?scenario=annie-ready-runes");
  await expect(page.locator(TABLE)).toBeVisible();
  await expect(decision(page)).toContainText("Annie - Dark Child: ready up to 2 runes");
  await expect(decision(page)).not.toContainText("object");
  await shot(page, "annie", testInfo.project.name);
});
