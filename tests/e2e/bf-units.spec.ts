import { expect, test, type Page } from "@playwright/test";

// #540: on phones the units at a battlefield are placed cards (50x69 at 390x844, 43x60 at
// 360x740, 41x57 at 844x390), fan out horizontally without wrapping, stay inside the zone and
// open the preview on a tap. Measured, not only looked at.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

/** The placed card (width x height) each phone viewport gives a battlefield unit. */
const PHONES = [
  { viewport: { width: 390, height: 844 }, card: { w: 49.7, h: 69.2 } },
  { viewport: { width: 360, height: 740 }, card: { w: 43.4, h: 60.5 } },
  { viewport: { width: 844, height: 390 }, card: { w: 40.9, h: 57 } },
];

type Box = { x: number; y: number; width: number; height: number };

/** Each battlefield's box and, per unit row, its slots and their card boxes. */
async function measure(page: Page) {
  return page.locator('[data-area="battlefield"]').evaluateAll((zones) =>
    zones.map((zone) => {
      const box = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      };
      const rows = [...zone.querySelectorAll('[class*="bfUnits"]')].map((row) => {
        const list = row.querySelector("ul");
        return {
          row: box(list ?? row),
          slots: [...row.querySelectorAll('[class*="cardSlot"]')].map(box),
          cards: [...row.querySelectorAll('[role="img"]')].map(box),
          laid: list?.hasAttribute("data-fan-laid") ?? false,
        };
      });
      return { zone: box(zone), rows };
    }),
  );
}

function inside(inner: Box, outer: Box) {
  return (
    inner.x >= outer.x - 1 &&
    inner.y >= outer.y - 1 &&
    inner.x + inner.width <= outer.x + outer.width + 1 &&
    inner.y + inner.height <= outer.y + outer.height + 1
  );
}

for (const { viewport, card } of PHONES) {
  const label = `${viewport.width}x${viewport.height}`;

  test(`${label}: battlefield units are placed cards in a horizontal fan`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "phone layout");
    await page.setViewportSize(viewport);
    for (const url of ["/dev/table?scenario=full-board", "/practice?scenario=showdown"]) {
      await page.goto(url);
      await expect(page.locator('[data-area="battlefield"]').first()).toBeVisible();
      const scroll = await page.evaluate(() => ({
        h: document.documentElement.scrollHeight - innerHeight,
        w: document.documentElement.scrollWidth - innerWidth,
      }));
      expect(scroll, `${label} ${url}: no scroll`).toEqual({ h: 0, w: 0 });
      const zones = await measure(page);
      let seen = 0;
      for (const { zone, rows } of zones) {
        for (const { row, slots, cards, laid } of rows) {
          for (const c of cards) {
            seen += 1;
            // An exhausted unit is the same card turned 90°.
            const w = Math.min(c.width, c.height);
            const h = Math.max(c.width, c.height);
            const where = `${label} ${url}: unit ${w.toFixed(1)}x${h.toFixed(1)}`;
            if (laid) {
              // #1341: when the CSS fan cannot keep a 24px strip the measured fan
              // shrinks cards (and may use two rows) so every unit stays reachable.
              expect(w, where).toBeGreaterThanOrEqual(24);
              expect(h, where).toBeGreaterThanOrEqual(24);
              expect(w, where).toBeLessThanOrEqual(card.w + 1);
              expect(h, where).toBeLessThanOrEqual(card.h + 1);
            } else {
              // Both sides at one zone may shrink a little to share it (360: 43x60 → 42.7x59.5).
              expect(w, where).toBeGreaterThanOrEqual(card.w * 0.97);
              expect(w, where).toBeLessThanOrEqual(card.w + 1);
              expect(h, where).toBeGreaterThanOrEqual(card.h * 0.97);
              expect(h, where).toBeLessThanOrEqual(card.h + 1);
            }
            expect(inside(c, zone), `${where} inside its battlefield`).toBe(true);
          }
          if (laid) continue;
          // One row, never wrapped: every slot shares the row's top, and a row wider than
          // its room overlaps its cards instead of growing.
          for (const s of slots) {
            expect(Math.abs(s.y - slots[0]!.y), `${label} ${url}: one row`).toBeLessThanOrEqual(1);
            expect(inside(s, row), `${label} ${url}: slot inside its row`).toBe(true);
          }
          const total = slots.reduce((sum, s) => sum + s.width, 0);
          if (total > row.width + 1) {
            for (let i = 1; i < slots.length; i += 1) {
              expect(slots[i]!.x, `${label} ${url}: fan overlap`).toBeLessThan(
                slots[i - 1]!.x + slots[i - 1]!.width,
              );
            }
          }
        }
      }
      expect(seen, `${label} ${url}: units measured`).toBeGreaterThan(0);
    }
  });

  test(`${label}: tapping a battlefield unit opens its preview`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "phone layout");
    await page.setViewportSize(viewport);
    await page.goto("/dev/table?scenario=full-board");
    // The last card of a fan is the one on top, so the tap lands on it whole.
    const unit = page
      .locator('[data-area="battlefield"] [class*="bfUnits"]')
      .first()
      .locator('[role="img"]')
      .last();
    await expect(unit).toBeVisible();
    await unit.tap();
    await expect(page.getByTestId("card-preview")).toBeVisible();
  });
}
