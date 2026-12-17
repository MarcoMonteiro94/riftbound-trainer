import { expect, test } from "@playwright/test";

/** #542: no loose "Can't play" line on the table; the reason lives on the card (hover, label). */
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;

for (const viewport of VIEWPORTS) {
  test(`no loose Can't play text and no scroll at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=main-three-runes");
    await expect(page.getByTestId("match-table")).toBeVisible();
    const unplayable = page.getByRole("button", { name: /^Select a-unit-6/ }).first();
    await expect(unplayable).toHaveAttribute("aria-disabled", "true");
    await expect(unplayable).toHaveAccessibleDescription("Insufficient runes");
    await expect(page.getByText(/^Can't play:/)).toHaveCount(0);
    const scroll = await page.evaluate(() => ({
      h: document.documentElement.scrollHeight - window.innerHeight,
      w: document.documentElement.scrollWidth - window.innerWidth,
    }));
    expect(scroll).toEqual({ h: 0, w: 0 });
  });
}

test("hovering an unplayable hand card shows the reason in its preview", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "hover needs a pointer that can hover (#638)");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=main-three-runes");
  await expect(page.getByTestId("match-table")).toBeVisible();
  const card = page.getByRole("button", { name: /^Select a-unit-6/ }).first();
  await card.locator('[role="img"]').hover();
  await expect(page.getByTestId("preview-notice")).toHaveText("Can't play: Insufficient runes");
  await expect(page.getByText(/^Can't play:/)).toHaveCount(1);
});
