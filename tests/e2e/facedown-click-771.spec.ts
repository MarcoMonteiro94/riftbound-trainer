import { expect, test, type Page } from "@playwright/test";

// Issue #771: your own Facedown card at a battlefield must take the click, on phone and desktop,
// even while a "Play here" / "Move here" overlay covers that battlefield.
const zone = (page: Page) => page.getByRole("region", { name: /^Facedown Zone at/ });
const endTurn = async (page: Page, viewer: "p1" | "p2") => {
  await expect(page.getByTestId("table")).toHaveAttribute("data-viewer", viewer);
  await page.getByTestId("chain-action").click();
};

/** The element on top at the middle of the Facedown card is the card itself (or inside it). */
const topmostIsFacedown = (page: Page) =>
  zone(page).evaluate((el) => {
    const card = el.querySelector('[data-card-id], [class*="facedownCard"]')!;
    const r = card.getBoundingClientRect();
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return top !== null && el.contains(top);
  });

test("a covering Move here overlay does not swallow your Facedown card", async ({ page }) => {
  await page.goto("/practice?scenario=hidden-astral-heron");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await page.getByRole("button", { name: /^Move Astral Heron/ }).click();
  await expect(page.getByRole("button", { name: /^Move here: / }).first()).toBeVisible();
  expect(await topmostIsFacedown(page)).toBe(true);
});

test("playing your Facedown card: it stays tappable under Play here and a second tap deselects it", async ({
  page,
}) => {
  await page.goto("/practice?scenario=hidden-card");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await page
    .getByRole("button", { name: /^Select a-unit-2/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Hide card" }).click();
  await endTurn(page, "p1");
  await endTurn(page, "p2");
  await expect(page.getByTestId("table")).toHaveAttribute("data-viewer", "p1");

  const facedown = zone(page).getByRole("button", { name: /^Select a-unit-2/ });
  await facedown.click();
  await expect(facedown).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /^Play here: / }).first()).toBeVisible();
  expect(await topmostIsFacedown(page)).toBe(true);
  await facedown.click();
  await expect(facedown).toHaveAttribute("aria-pressed", "false");
});
