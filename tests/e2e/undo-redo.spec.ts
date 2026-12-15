import { expect, test, type Page } from "@playwright/test";
import { openMenu } from "./helpers";

// Undo/redo on the table (#122). The viewer is p2 in "main-three-runes":
// 3 ready runes, a-unit-2 (cost 2) in hand.
const runes = (page: Page) => page.getByRole("region", { name: /: Runes$/ }).last();
const base = (page: Page) => page.getByRole("region", { name: "Your Base" });
const undo = (page: Page) => page.getByRole("button", { name: "Undo", exact: true });
const redo = (page: Page) => page.getByRole("button", { name: "Redo", exact: true });
const unit = (page: Page) => page.getByRole("img", { name: /^a-unit-2/ });

async function playUnit(page: Page, index = 0) {
  await page
    .getByRole("button", { name: /^Select a-unit-2/ })
    .nth(index)
    .click();
  await page.getByRole("button", { name: "Play here: Your Base" }).click();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/practice?scenario=main-three-runes");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await expect(runes(page)).toContainText("3 ready · 0 exhausted");
});

test("both buttons start disabled", async ({ page }) => {
  await openMenu(page);
  await expect(undo(page)).toBeDisabled();
  await expect(redo(page)).toBeDisabled();
});

test("undo returns the unit to hand and readies the runes; redo plays it again", async ({
  page,
}) => {
  const inHand = await page.getByRole("button", { name: /^Select a-unit-2/ }).count();
  await playUnit(page);
  await expect(base(page).getByRole("img", { name: /^a-unit-2/ })).toHaveCount(1);
  await expect(runes(page)).toContainText("1 ready · 2 exhausted");
  await openMenu(page);
  await expect(undo(page)).toBeEnabled();

  await undo(page).click();
  await expect(base(page).getByRole("img", { name: /^a-unit-2/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Select a-unit-2/ })).toHaveCount(inHand);
  await expect(runes(page)).toContainText("3 ready · 0 exhausted");
  await openMenu(page);
  await expect(undo(page)).toBeDisabled();
  await expect(redo(page)).toBeEnabled();

  await redo(page).click();
  await expect(base(page).getByRole("img", { name: /^a-unit-2/ })).toHaveCount(1);
  await expect(runes(page)).toContainText("1 ready · 2 exhausted");
  await openMenu(page);
  await expect(redo(page)).toBeDisabled();
});

test("playing another card after an undo disables redo", async ({ page }) => {
  const copies = await page.getByRole("button", { name: /^Select a-unit-2/ }).count();
  await playUnit(page);
  await openMenu(page);
  await undo(page).click();
  await openMenu(page);
  await expect(redo(page)).toBeEnabled();
  await playUnit(page, copies - 1);
  await expect(unit(page)).not.toHaveCount(0);
  await expect(runes(page)).toContainText("1 ready · 2 exhausted");
  await openMenu(page);
  await expect(redo(page)).toBeDisabled();
  await expect(undo(page)).toBeEnabled();
});

test("desktop: Ctrl+Z undoes and Ctrl+Shift+Z redoes", async ({ page, isMobile }) => {
  test.skip(isMobile, "Keyboard shortcuts are a desktop gesture");
  await playUnit(page);
  await expect(runes(page)).toContainText("1 ready · 2 exhausted");
  await page.keyboard.press("Control+z");
  await expect(runes(page)).toContainText("3 ready · 0 exhausted");
  await expect(base(page).getByRole("img", { name: /^a-unit-2/ })).toHaveCount(0);
  await page.keyboard.press("Control+Shift+z");
  await expect(runes(page)).toContainText("1 ready · 2 exhausted");
  await expect(base(page).getByRole("img", { name: /^a-unit-2/ })).toHaveCount(1);
});

test("the buttons stay in view and the page does not scroll sideways", async ({ page }) => {
  await openMenu(page);
  await expect(undo(page)).toBeInViewport();
  await expect(redo(page)).toBeInViewport();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
