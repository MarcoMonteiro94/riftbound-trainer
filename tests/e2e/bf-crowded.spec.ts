import { expect, test, type Page } from "@playwright/test";

// #610: a battlefield with 4 or more units keeps every unit off the battlefield's name, off the
// Facedown card (portrait) and off the other side's row, and fans each row evenly so every card keeps a
// visible strip. Without End Turn (the read-only table) the action row leaves no empty band.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
];

const SCENARIOS = ["crowded-battlefield", "full-board"];

type Box = { x: number; y: number; width: number; height: number };

async function measure(page: Page) {
  return page.locator('[data-area="battlefield"]').evaluateAll((zones) =>
    zones.map((zone) => {
      const box = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      };
      const name = zone.querySelector("h3");
      const facedown = zone.querySelector('[class*="facedown"]');
      const rows = [...zone.querySelectorAll('[class*="bfUnits"]')].map((row) => ({
        you: /bfUnitsYou/.test(row.className),
        slots: [...row.querySelectorAll('[class*="cardSlot"]')].map(box),
        cards: [...row.querySelectorAll('[role="img"]')].map(box),
      }));
      return {
        zone: box(zone),
        name: name ? box(name) : null,
        facedown: facedown ? box(facedown) : null,
        rows,
      };
    }),
  );
}

/** How far two boxes cover each other (0 when they only touch). */
function overlap(a: Box, b: Box) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0.5 && h > 0.5 ? w * h : 0;
}

for (const viewport of VIEWPORTS) {
  const label = `${viewport.width}x${viewport.height}`;

  for (const scenario of SCENARIOS) {
    test(`${label} ${scenario}: units never cover the name, the Facedown or each other`, async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== "mobile", "phone layout");
      await page.setViewportSize(viewport);
      await page.goto(`/dev/table?scenario=${scenario}`);
      await expect(page.locator('[data-area="battlefield"]').first()).toBeVisible();
      const scroll = await page.evaluate(() => ({
        h: document.documentElement.scrollHeight - innerHeight,
        w: document.documentElement.scrollWidth - innerWidth,
      }));
      expect(scroll, `${label} ${scenario}: no scroll`).toEqual({ h: 0, w: 0 });

      const portrait = viewport.height > viewport.width;
      const zones = await measure(page);
      let crowded = 0;
      for (const [z, { zone, name, facedown, rows }] of zones.entries()) {
        const where = `${label} ${scenario} battlefield ${z}`;
        const count = rows.reduce((n, r) => n + r.cards.length, 0);
        if (count >= 4) crowded += 1;
        for (const { you, slots, cards } of rows) {
          for (const c of cards) {
            if (name) expect(overlap(c, name), `${where}: a unit covers the name`).toBe(0);
            // In landscape the Facedown sits on the opponent's narrow row, drawn above it (#540).
            if (facedown && !you && portrait) {
              expect(overlap(c, facedown), `${where}: a unit covers the Facedown`).toBe(0);
            }
            expect(c.x, `${where}: unit inside`).toBeGreaterThanOrEqual(zone.x - 1);
            expect(c.x + c.width, `${where}: unit inside`).toBeLessThanOrEqual(
              zone.x + zone.width + 1,
            );
          }
          // #1341: a crowded row may use two rows; check each visual row.
          const visualRows = new Map<number, typeof slots>();
          for (const slot of slots) {
            const key = Math.round(slot.y);
            visualRows.set(key, [...(visualRows.get(key) ?? []), slot]);
          }
          for (const sorted of visualRows.values()) {
            // The fan keeps a regular rhythm: either the overlap is the same for
            // every neighbour (the CSS fan) or each step from one left edge to the
            // next is the same (the #1341 measured fan, with mixed card widths).
            const spread = (values: readonly number[]) => Math.max(...values) - Math.min(...values);
            const overlaps = sorted.slice(1).map((s, i) => sorted[i]!.x + sorted[i]!.width - s.x);
            const leftSteps = sorted.slice(1).map((s, i) => s.x - sorted[i]!.x);
            if (overlaps.length > 1) {
              const rhythm = Math.min(spread(overlaps), spread(leftSteps));
              expect(
                rhythm,
                `${where}: an uneven fan (${overlaps.map((s) => s.toFixed(1)).join(", ")})`,
              ).toBeLessThanOrEqual(1.5);
            }
            for (const [i, overlap] of overlaps.entries()) {
              const narrow = Math.min(sorted[i]!.width, sorted[i + 1]!.width);
              expect(overlap, `${where}: a card hides its neighbour`).toBeLessThan(narrow - 6);
            }
            for (const [i, slot] of sorted.slice(0, -1).entries()) {
              const visible = Math.min(slot.width, sorted[i + 1]!.x - slot.x);
              expect(visible, `${where}: a card keeps a visible strip`).toBeGreaterThan(6);
            }
          }
        }
        const theirs = rows.filter((r) => !r.you).flatMap((r) => r.cards);
        const yours = rows.filter((r) => r.you).flatMap((r) => r.cards);
        for (const a of theirs) {
          for (const b of yours) {
            expect(overlap(a, b), `${where}: the two sides' rows overlap`).toBe(0);
          }
        }
      }
      if (scenario === "crowded-battlefield") expect(crowded, `${label}: crowded`).toBe(2);
    });
  }
}

for (const viewport of VIEWPORTS.filter((v) => v.height > v.width)) {
  test(`${viewport.width}x${viewport.height}: without End Turn the action row takes no space`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "phone layout");
    await page.setViewportSize(viewport);
    await page.goto("/dev/table?scenario=crowded-battlefield");
    await expect(page.locator('[data-area="battlefield"]').first()).toBeVisible();
    const slot = await page.locator("[data-chain-slot]").boundingBox();
    expect(slot?.height ?? 0, "empty chain slot").toBeLessThanOrEqual(1);
  });
}
