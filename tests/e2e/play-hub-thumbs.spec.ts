import { expect, test, type Locator, type Page } from "@playwright/test";

// #663: as miniaturas de deck do hub /play ficam dentro da linha ou do card do deck
// e nenhum nome ou chip fica coberto por uma miniatura.

type Box = { x: number; y: number; width: number; height: number };

const box = async (locator: Locator): Promise<Box> => {
  await expect(locator).toBeVisible();
  const found = await locator.boundingBox();
  expect(found).not.toBeNull();
  return found!;
};

// The hub fills in on the client (equipped deck, saved decks) and web fonts change line
// heights: measure only after the content is there and the fonts and layout have settled.
const openHub = async (page: Page) => {
  await page.goto("/play");
  const hub = page.getByTestId("play-hub");
  await expect(hub).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return hub;
};

const inside = (inner: Box, outer: Box) => {
  const tol = 1;
  return (
    inner.x >= outer.x - tol &&
    inner.y >= outer.y - tol &&
    inner.x + inner.width <= outer.x + outer.width + tol &&
    inner.y + inner.height <= outer.y + outer.height + tol
  );
};

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const viewports = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 412, height: 780 },
];

for (const viewport of viewports) {
  test(`hub deck thumbnails stay inside their deck row at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const hub = await openHub(page);

    const covers = hub.locator("[data-deck-cover]");
    // Equipped + 2 starters + saved decks (starters are listed there too).
    await expect.poll(() => covers.count()).toBeGreaterThanOrEqual(5);

    for (let i = 0; i < (await covers.count()); i += 1) {
      const cover = covers.nth(i);
      await cover.scrollIntoViewIfNeeded();
      const container = cover.locator("xpath=ancestor::*[self::section or self::li][1]");
      const containerBox = await box(container);
      const coverBox = await box(cover);
      expect(inside(coverBox, containerBox), `cover #${i} inside its row`).toBe(true);

      // Each art frame (front and back) stays inside the cover box.
      const frames = cover.locator("[data-testid=card-art-frame]");
      for (let f = 0; f < (await frames.count()); f += 1) {
        const frameBox = await box(frames.nth(f));
        // Rotated frames grow their bounding box by a few px: allow it, but never past the row.
        expect(inside(frameBox, containerBox), `cover #${i} frame ${f} inside its row`).toBe(true);
      }

      // No text or chip in the row sits under the thumbnail.
      const texts = container.locator(
        "[data-deck-text], [class*=chip], [class*=eqName], [class*=starterName], [class*=deckName]",
      );
      for (let t = 0; t < (await texts.count()); t += 1) {
        const textBox = await texts.nth(t).boundingBox();
        if (!textBox) continue;
        expect(overlaps(coverBox, textBox), `cover #${i} covers text ${t}`).toBe(false);
      }
    }
  });
}

test("rows with a long deck name keep it readable next to the thumbnail at 390", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const hub = await openHub(page);
  const name = hub.locator("[class*=eqName]");
  const cover = hub.locator("[data-deck-cover]").first();
  await expect(name).toBeVisible();
  await expect(cover).toBeVisible();
  expect(overlaps(await box(cover), await box(name))).toBe(false);
  const clipped = await name.evaluate((el) => el.scrollWidth > el.clientWidth);
  const wraps = await name.evaluate((el) => getComputedStyle(el).whiteSpace !== "nowrap");
  expect(clipped && !wraps).toBe(false);
});
