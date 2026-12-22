import { expect, test, type Page } from "@playwright/test";

// #275: keyboard preview, touch long-press on unplayable cards, the phone
// decision sheet focus/inert behaviour and non-colour playable state.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const preview = (page: Page) => page.getByTestId("card-preview");
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** A touch long press: a touch pointerdown held past the threshold. */
async function longPress(page: Page, selector: string) {
  await page.locator(selector).first().dispatchEvent("pointerdown", {
    pointerType: "touch",
    pointerId: 7,
    isPrimary: true,
    clientX: 20,
    clientY: 20,
  });
  await page.waitForTimeout(650);
}

test("keyboard only: /cards opens the preview dialog, traps focus, closes with Esc/X and returns focus", async ({
  page,
}) => {
  await page.goto("/cards?q=Incinerate");
  const tile = page.getByTestId("card-tile").filter({ hasText: "Incinerate" });
  const trigger = tile.getByRole("button", { name: "Preview Incinerate" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(preview(page)).toBeVisible();
  const close = page.getByRole("button", { name: "Close preview" });
  await expect(close).toBeFocused();
  // Tab and Shift+Tab stay inside the open dialog.
  await page.keyboard.press("Tab");
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Shift+Tab");
  expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await page.keyboard.press("Space");
  await expect(dialog).toBeVisible();
  await expect(close).toBeFocused();
  await close.click();
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("table: long-pressing an unplayable card opens its preview and reason without playing it", async ({
  page,
}) => {
  await page.goto("/practice?scenario=main-three-runes");
  await expect(page.getByTestId("match-table")).toBeVisible();
  const unplayable = page.getByRole("button", { name: /^Select a-unit-6/ }).first();
  await expect(unplayable).toHaveAttribute("aria-disabled", "true");
  const seq = await page.getByTestId("match-table").getAttribute("data-seq");
  await longPress(page, 'button[aria-label^="Select a-unit-6"] [role="img"]');
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(preview(page)).toBeVisible();
  await expect(preview(page).getByTestId("preview-notice")).toHaveText(
    "Can't play: Insufficient runes",
  );
  await expect(page.getByTestId("match-table")).toHaveAttribute("data-seq", seq!);
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: "Close preview" }).click();
  await expect(preview(page)).toHaveCount(0);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("table: playable state is not colour-only and the accessible name carries type, cost and state", async ({
  page,
}) => {
  await page.goto("/practice?scenario=main-three-runes");
  await expect(page.getByTestId("match-table")).toBeVisible();
  const playable = page.getByRole("button", { name: /^Select a-unit-2/ }).first();
  await expect(playable).toHaveAttribute(
    "aria-label",
    "Select a-unit-2, unit, cost 2, 2 Might, ready, playable",
  );
  await expect(playable.locator("xpath=..").getByTestId("play-badge")).toBeVisible();
  const unplayable = page.getByRole("button", { name: /^Select a-unit-6/ }).first();
  await expect(unplayable).toHaveAttribute(
    "aria-label",
    "Select a-unit-6, unit, cost 5, 6 Might, ready, unplayable",
  );
  await expect(unplayable.locator("xpath=..").getByTestId("play-badge")).toHaveCount(0);
});

test("phone: the decision sheet is a focused modal with an inert background and returns focus", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "the sheet is the phone layout");
  await page.goto("/practice?scenario=decision-yes-no");
  const sheet = page.getByTestId("decision");
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveAttribute("role", "dialog");
  await expect(sheet).not.toHaveAttribute("aria-modal", "true");
  await expect(sheet).toHaveAttribute("aria-labelledby", /.+/);
  await expect(sheet.locator("h2")).toBeFocused();
  await expect(page.getByTestId("match-header")).toHaveAttribute("inert", "");
  await expect(page.locator('[aria-label="Chain"]')).toHaveAttribute("inert", "");
  // Background controls are not tabbable while the sheet is modal.
  await page.keyboard.press("Tab");
  expect(await sheet.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await sheet.getByRole("button", { name: "Yes" }).click();
  await expect(sheet).not.toHaveAttribute("role", "dialog");
  await expect(page.getByTestId("match-header")).not.toHaveAttribute("inert", "");
  await expect(sheet.locator("h2")).not.toBeFocused();
  await expect(page.getByTestId("match-table")).toBeFocused();
});

test("phone: buff and damage badges stay visible on cards at 390px", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone width check");
  await page.goto("/dev/table?scenario=full-board");
  const buffed = page.getByRole("img", { name: /Pouty Poro, .*buffed/ }).first();
  await expect(buffed.locator('[class*="buff"]')).toBeVisible();
  const buffBox = await buffed.locator('[class*="buff"]').boundingBox();
  expect(buffBox!.width).toBeGreaterThan(0);
  expect(buffBox!.height).toBeGreaterThan(0);
  const damaged = page.getByRole("img", { name: /Sai Scout, .*2 damage/ }).first();
  await expect(damaged.locator('[class*="damage"]')).toBeVisible();
  const damageBox = await damaged.locator('[class*="damage"]').boundingBox();
  expect(damageBox!.width).toBeGreaterThan(0);
  expect(damageBox!.height).toBeGreaterThan(0);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("table: keyboard opens the large preview with View card and Escape closes only the preview", async ({
  page,
}, testInfo) => {
  // On touch the action bar also keeps View card (#1045); the card itself only peeks
  // when it is inert on the table, never on the tap that selects it for a play.
  test.skip(testInfo.project.name !== "desktop", "keyboard path");
  await page.goto("/practice?scenario=main-three-runes");
  await expect(page.getByTestId("match-table")).toBeVisible();
  const playable = page.getByRole("button", { name: /^Select a-unit-2/ }).first();
  await playable.focus();
  await page.keyboard.press("Enter");
  const view = page.getByTestId("play-action").getByRole("button", { name: "View card" });
  await expect(view).toBeVisible();
  await view.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("button", { name: "Close preview" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(preview(page)).toHaveCount(0);
  await expect(view).toBeFocused();

  const unplayable = page.getByRole("button", { name: /^Select a-unit-6/ }).first();
  await unplayable.focus();
  await page.keyboard.press("Enter");
  const detail = page.getByTestId("card-detail");
  await expect(detail).toBeVisible();
  const viewDetail = detail.getByRole("button", { name: "View card" });
  await viewDetail.focus();
  await page.keyboard.press("Enter");
  await expect(preview(page)).toBeVisible();
  await expect(preview(page).getByTestId("preview-notice")).toHaveText(
    "Can't play: Insufficient runes",
  );
  await page.keyboard.press("Escape");
  await expect(preview(page)).toHaveCount(0);
  await expect(detail).toBeVisible();
  await expect(viewDetail).toBeFocused();
});
