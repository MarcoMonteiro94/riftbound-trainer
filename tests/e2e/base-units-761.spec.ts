import { expect, test, type Page } from "@playwright/test";

// #761/#977: a Base with 8 different units, 2 Hand Hammers, a Pennant and a Sand Soldier token.
// Nothing overlaps or piles, every copy keeps its own slot and the page never scrolls.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const TABLE = '[data-testid="match-table"]';

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 2560, height: 1300 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
] as const;

async function expectNoScroll(page: Page, at: string) {
  const scroll = await page.evaluate(() => ({
    sh: document.documentElement.scrollHeight,
    sw: document.documentElement.scrollWidth,
    ih: innerHeight,
    iw: innerWidth,
  }));
  expect(scroll.sh, `${at}: no vertical scroll`).toBeLessThanOrEqual(scroll.ih);
  expect(scroll.sw, `${at}: no horizontal scroll`).toBeLessThanOrEqual(scroll.iw);
}

type Box = { x: number; y: number; width: number; height: number };
function overlap(a: Box, b: Box, gap = 0) {
  return (
    a.x < b.x + b.width + gap &&
    b.x < a.x + a.width + gap &&
    a.y < b.y + b.height + gap &&
    b.y < a.y + a.height + gap
  );
}

test("a Base with 6+ different objects leaves every unit clickable", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
  test.setTimeout(120_000);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    const at = `${viewport.width}x${viewport.height}`;
    await page.goto("/practice?scenario=base-units-761");
    await expect(page.locator(TABLE)).toBeVisible();
    const base = page.locator(`${TABLE} [aria-label="Your Base"]`);
    const slots = base.locator("li");
    expect(await slots.count(), at).toBeGreaterThanOrEqual(10);

    const moves = base.getByRole("button", { name: /^Move/ });
    expect(await moves.count(), at).toBeGreaterThanOrEqual(6);
    for (const move of await moves.all()) await move.click({ trial: true, timeout: 2_000 });

    const boxes: Box[] = [];
    for (const slot of await slots.all()) {
      const box = await slot.boundingBox();
      if (box) boxes.push(box);
    }
    expect(boxes.length, at).toBe(await slots.count());
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++)
        expect(overlap(boxes[i]!, boxes[j]!), `${at}: slots ${i} and ${j} apart`).toBe(false);
    await expectNoScroll(page, at);

    // The exhausted Sand Soldier is turned 90° like any exhausted card, but its placeholder
    // text reads upright: the name's line is wider than tall.
    const name = base.locator('[data-testid="token-placeholder"] > span > span').first();
    const line = await name.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const rect = range.getClientRects()[0]!;
      return { width: rect.width, height: rect.height };
    });
    expect(line.width, `${at}: token name reads upright`).toBeGreaterThan(line.height);
  }
});

test("duplicate units in the Base stay side by side on desktop and mobile (#977)", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
  test.setTimeout(120_000);
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    const at = `${viewport.width}x${viewport.height}`;
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=base-units-761");
    await expect(page.locator(TABLE)).toBeVisible();
    const base = page.locator(`${TABLE} [aria-label="Your Base"]`);
    await expect(base.locator("ul"), `${at}: wide rows`).toHaveAttribute("data-wide", "rows");
    await expect(base.locator("[data-unit-stack]"), `${at}: no ×N piles`).toHaveCount(0);
    await expect(base.locator("li[data-stacked]"), `${at}: no stacked slot`).toHaveCount(0);
    const hammers = base.locator('li:has([aria-label^="View Hand Hammer"])');
    await expect(hammers, `${at}: both Hand Hammers shown`).toHaveCount(2);
    const boxes = (await hammers.evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      }),
    )) as Box[];
    expect(overlap(boxes[0]!, boxes[1]!), `${at}: the two Hand Hammers apart`).toBe(false);
    await expectNoScroll(page, at);
  }
});
