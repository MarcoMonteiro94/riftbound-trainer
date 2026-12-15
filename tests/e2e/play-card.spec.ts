import { expect, test, type Page } from "@playwright/test";

// The viewer is p2 in the "main-three-runes" scenario: 3 ready runes, a-unit-2
// (cost 2, Base only) and a-unit-6 (cost 5) in hand.
const runes = (page: Page) => page.getByRole("region", { name: /: Runes$/ }).last();
const base = (page: Page) => page.getByRole("region", { name: "Your Base" });

test.beforeEach(async ({ page }) => {
  await page.goto("/practice?scenario=main-three-runes");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await expect(runes(page)).toContainText("3 ready · 0 exhausted");
});

test("tapping a cost 2 unit and then the Base plays it and exhausts 2 runes", async ({ page }) => {
  await page
    .getByRole("button", { name: /^Select a-unit-2/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Play here: Your Base" }).click();
  await expect(base(page).getByRole("img", { name: /^a-unit-2/ })).toHaveCount(1);
  await expect(runes(page)).toContainText("1 ready · 2 exhausted");
});

test("a cost 5 unit with 3 runes explains why it can't be played and does not play", async ({
  page,
}) => {
  const expensive = page.getByRole("button", { name: /^Select a-unit-6/ }).first();
  await expect(expensive).toHaveAttribute("aria-disabled", "true");
  await expect(expensive).toHaveAccessibleDescription("Insufficient runes");
  const seq = await page.getByTestId("match-table").getAttribute("data-seq");
  await expensive.click({ force: true });
  await expect(page.getByTestId("card-detail")).toContainText("Insufficient runes");
  await expect(page.getByRole("button", { name: /^Play here:/ })).toHaveCount(0);
  await expect(page.getByTestId("match-table")).toHaveAttribute("data-seq", seq!);
});

test("a Base-only unit highlights the Base and no battlefield", async ({ page }) => {
  await page
    .getByRole("button", { name: /^Select a-unit-2/ })
    .first()
    .click();
  await expect(page.getByRole("button", { name: /^Play here:/ })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Play here: Your Base" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Battlefields" }).getByRole("button")).toHaveCount(
    0,
  );
});

test("desktop: dragging the card to the Base has the same effect", async ({ page, isMobile }) => {
  test.skip(isMobile, "Drag and drop is a desktop gesture");
  const card = page.getByRole("button", { name: /^Select a-unit-2/ }).first();
  // The Base becomes a drop target once the drag starts.
  await card.hover();
  await page.mouse.down();
  await base(page).hover();
  await page.getByRole("button", { name: "Play here: Your Base" }).hover();
  await page.mouse.up();
  await expect(base(page).getByRole("img", { name: /^a-unit-2/ })).toHaveCount(1);
  await expect(runes(page)).toContainText("1 ready · 2 exhausted");
});
