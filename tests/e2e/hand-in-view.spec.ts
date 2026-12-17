import { expect, test, type Page } from "@playwright/test";

// #669: on a desktop the hand bleeds past the bottom edge, but the cost (top
// corner) and the name of every hand card stay inside the viewport, without
// scrolling. The printed name band ends about 64% down the card, and a rotated
// edge card hides it first; the check asks for 78% of each card's box (rotation
// included) on screen. Before the fix the edge cards of a full fan showed 75%.
const NAME_BAND = 0.78;

async function expectHandInView(page: Page, label: string, count?: number) {
  const cards = page.locator('[data-area="hand"] ul > li');
  if (count !== undefined) await expect(cards).toHaveCount(count);
  else await expect(cards.first()).toBeVisible();
  const viewport = page.viewportSize()!;
  const scroll = await page.evaluate(() => ({
    sh: document.scrollingElement!.scrollHeight,
    ih: window.innerHeight,
  }));
  expect(scroll.sh, `${label}: no vertical page scroll`).toBeLessThanOrEqual(scroll.ih);
  const total = await cards.count();
  for (let i = 0; i < total; i++) {
    const box = (await cards.nth(i).boundingBox())!;
    expect(box.y, `${label}: card ${i + 1} cost on screen`).toBeGreaterThanOrEqual(0);
    expect(box.x, `${label}: card ${i + 1} left edge`).toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width, `${label}: card ${i + 1} right edge`).toBeLessThanOrEqual(
      viewport.width + 1,
    );
    expect(
      box.y + box.height * NAME_BAND,
      `${label}: card ${i + 1} name on screen`,
    ).toBeLessThanOrEqual(viewport.height);
  }
}

test("a full hand keeps every cost and name on screen at 1440x900 and the other desktops", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop viewports");
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
    { width: 1920, height: 950 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=large-hand");
    await expect(page.getByTestId("match-table")).toBeVisible();
    await expectHandInView(page, `${viewport.width}x${viewport.height}`, 11);
  }
});

test("Play vs Bot (Easy) at 1440x900: the opening hand's costs and names are on screen", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop viewport");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?seed=1&vs=bot&level=facil&setup=auto");
  await expect(page.getByRole("heading", { name: "Your mulligan" })).toBeVisible();
  await page.getByRole("button", { name: "Keep hand" }).click();
  const start = page.getByRole("button", { name: "Start game" });
  const turn = page.getByTestId("match-header").getByText(/^Turn \d/);
  await expect(start.or(turn)).toBeVisible();
  if (await start.isVisible()) await start.click();
  await expect(turn).toBeVisible();
  await expectHandInView(page, "1440x900 vs Bot");
});
