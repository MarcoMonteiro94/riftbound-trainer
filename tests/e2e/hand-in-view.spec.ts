import { expect, test, type Page } from "@playwright/test";
import { pinOneGame } from "./helpers";

test.beforeEach(({ page }) => pinOneGame(page));

// #669/#699: on a desktop every hand card is whole on screen (cost, name and
// text), without scrolling: each card's box, rotation included, ends inside the
// viewport. Before #699 the fan bled ~26% past the bottom edge (y=925 at 1440x900).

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
    expect(box.y + box.height, `${label}: card ${i + 1} whole on screen`).toBeLessThanOrEqual(
      viewport.height,
    );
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
    { width: 1920, height: 1080 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=large-hand");
    await expect(page.getByTestId("match-table")).toBeVisible();
    await expectHandInView(page, `${viewport.width}x${viewport.height}`, 11);
  }
});

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
]) {
  const size = `${viewport.width}x${viewport.height}`;
  test(`Play vs Bot (Easy) at ${size}: the opening hand is whole on screen`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "desktop viewport");
    await page.setViewportSize(viewport);
    await page.goto("/practice?seed=1&vs=bot&level=facil&setup=auto");
    await expect(page.getByRole("heading", { name: "Your mulligan" })).toBeVisible();
    await page.getByRole("button", { name: "Keep hand" }).click();
    const start = page.getByRole("button", { name: "Start game" });
    const turn = page.getByTestId("match-header").getByText(/^Turn \d/);
    await expect(start.or(turn)).toBeVisible();
    if (await start.isVisible()) await start.click();
    await expect(turn).toBeVisible();
    await expectHandInView(page, `${size} vs Bot`);
  });
}

test("#699: desktop hand cards are larger than the placed ones", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop viewport");
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/practice?scenario=large-hand");
  await expect(page.locator("[data-canvas]")).toHaveCount(1);
  const legend = (await page
    .locator('[data-area="you"] [aria-label="Your Legend"] [role="img"]')
    .boundingBox())!;
  const card = (await page.locator('[data-area="hand"] ul > li').nth(5).boundingBox())!;
  expect(card.width / legend.width, "hand card vs placed card").toBeGreaterThan(1.05);
});
