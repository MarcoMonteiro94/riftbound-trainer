import { expect, test, type Page } from "@playwright/test";

// #539: the rune row stays inside its zone with any mix of ready and exhausted runes. It
// never reaches the Rune Deck, the Energy/Power block or the battlefield, and the overlap
// step is the same between every pair of runes.
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
];

// Rows for you and the opponent: R ready, E exhausted (1 to 12 runes).
const ROWS: ReadonlyArray<readonly [string, string]> = [
  ["R", "E"],
  ["REEER", "EEEEE"],
  ["EEEEEERRRRRR", "REREREREREER"],
  ["EEEEEEEEEEEE", "RRRRRRRRRRRR"],
];

type Rect = { left: number; top: number; right: number; bottom: number };

interface RowMeasure {
  zone: Rect;
  row: Rect;
  deck: Rect;
  pool: Rect | null;
  battlefields: Rect[];
  runes: Rect[];
  slots: {
    start: number;
    width: number;
    covered: boolean;
    stacked: boolean;
    marked: boolean;
    markShown: boolean;
  }[];
  step: number | null;
  viewer: boolean;
}

function measure(page: Page, owner: "You" | "Opponent") {
  return page.evaluate((owner): RowMeasure => {
    const rect = (el: Element): Rect => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    };
    const zone = document.querySelector(`section[aria-label="${owner}: Runes"]`)!;
    const row = zone.querySelector("ul")!;
    const pool = zone.querySelector('[role="group"]');
    const poolRect = pool ? rect(pool) : null;
    const viewer = owner === "You";
    const items = [...row.querySelectorAll(":scope > li")];
    // #642: the desktop board is scaled; the step and the gap are in its logical pixels.
    const k = row.getBoundingClientRect().width / row.offsetWidth || 1;
    return {
      zone: rect(zone),
      row: rect(row),
      deck: rect(zone.querySelector("[data-pile]")!),
      // The Rune Pool is screen-reader-only (1px) while empty.
      pool: poolRect && poolRect.right - poolRect.left > 2 ? poolRect : null,
      battlefields: [...document.querySelectorAll('[aria-label^="Battlefield "]')].map(rect),
      runes: [...row.querySelectorAll("[data-rune-card]")].map(rect),
      slots: items.map((li) => {
        const r = li.getBoundingClientRect();
        const mark = li.querySelector(":scope > span[aria-hidden]");
        return {
          start: (viewer ? r.left : -r.right) / k,
          width: r.width / k,
          covered: li.hasAttribute("data-covered"),
          stacked: li.hasAttribute("data-stacked"),
          marked: li.hasAttribute("data-marked"),
          markShown: !!mark && getComputedStyle(mark).display !== "none",
        };
      }),
      step: row.dataset.step ? Number(row.dataset.step) : null,
      viewer,
    };
  }, owner);
}

const overlaps = (a: Rect, b: Rect) =>
  a.left < b.right - 0.5 &&
  b.left < a.right - 0.5 &&
  a.top < b.bottom - 0.5 &&
  b.top < a.bottom - 0.5;

test("rune rows of 1 to 12 runes stay in their zone with a regular step", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "all reference viewports in one pass");
  test.setTimeout(120_000);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    for (const [you, opponent] of ROWS) {
      const where = `${viewport.width}x${viewport.height} ${you}/${opponent}`;
      await page.goto(`/dev/table?scenario=full-board&youRunes=${you}&opponentRunes=${opponent}`);
      await expect(page.getByTestId("table")).toBeVisible();
      await expect(page.locator("ul[data-laid]")).toHaveCount(2);

      const size = await page.evaluate(() => ({
        scrollHeight: document.documentElement.scrollHeight,
        scrollWidth: document.documentElement.scrollWidth,
      }));
      expect(size.scrollHeight, where).toBe(viewport.height);
      expect(size.scrollWidth, where).toBe(viewport.width);

      for (const [owner, pattern] of [
        ["You", you],
        ["Opponent", opponent],
      ] as const) {
        const at = `${where} ${owner}`;
        const m = await measure(page, owner);
        expect(m.runes, at).toHaveLength(pattern.length);
        for (const rune of m.runes) {
          expect(overlaps(rune, m.deck), `${at}: rune over the Rune Deck`).toBe(false);
          if (m.pool) expect(overlaps(rune, m.pool), `${at}: rune over Energy/Power`).toBe(false);
          for (const bf of m.battlefields) {
            expect(overlaps(rune, bf), `${at}: rune over a battlefield`).toBe(false);
          }
          expect(rune.left, at).toBeGreaterThanOrEqual(m.zone.left - 0.5);
          expect(rune.right, at).toBeLessThanOrEqual(m.zone.right + 0.5);
          expect(rune.left, at).toBeGreaterThanOrEqual(m.row.left - 0.5);
          expect(rune.right, at).toBeLessThanOrEqual(m.row.right + 0.5);
        }

        // The step between runes: their natural spacing (box plus a 4px gap) up to one
        // shared overlap step; #683: exhausted runes piled together step 10px, less when even
        // the piled row passes the edge.
        for (let i = 1; i < m.slots.length; i++) {
          const natural = m.slots[i - 1]!.width + 4;
          const shared = m.step === null ? natural : Math.min(natural, m.step);
          const expected = m.slots[i - 1]!.stacked ? Math.min(10, m.step ?? 10) : shared;
          expect(m.slots[i]!.start - m.slots[i - 1]!.start, `${at}: step ${i}`).toBeCloseTo(
            expected,
            0,
          );
        }
        // A covered rune with room for it keeps its domain symbol in the strip that shows.
        for (const slot of m.slots) expect(slot.markShown, at).toBe(slot.marked);
        if (m.step !== null && m.step >= 8) {
          expect(
            m.slots.every((slot) => slot.marked === (slot.covered && !slot.stacked)),
            `${at}: every covered rune shows its domain`,
          ).toBe(true);
        }
      }
    }
  }
});

test("rune cards that are buttons stay inside their slot and zone", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "all reference viewports in one pass");
  test.setTimeout(120_000);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    const where = `${viewport.width}x${viewport.height}`;
    await page.goto("/practice?scenario=main-three-runes");
    const zone = page.locator('section[aria-label="You: Runes"]');
    await expect(zone.locator("ul[data-laid]")).toBeVisible();
    await expect(zone.getByRole("button", { name: /^Exhaust / }).first()).toBeVisible();
    const hits = await zone.evaluate((el) => {
      const z = el.getBoundingClientRect();
      return [...el.querySelectorAll("ul[data-laid] > li")].flatMap((li, i) => {
        const s = li.getBoundingClientRect();
        const card = li.querySelector("[data-rune-card]")!.getBoundingClientRect();
        const out =
          card.left < s.left - 0.5 ||
          card.right > s.right + 0.5 ||
          card.top < s.top - 0.5 ||
          card.bottom > s.bottom + 0.5 ||
          card.left < z.left - 0.5 ||
          card.right > z.right + 0.5;
        return out
          ? [`rune ${i}: card ${card.width}x${card.height} in slot ${s.width}x${s.height}`]
          : [];
      });
    });
    expect(hits, where).toEqual([]);
  }
});

// Before hydration measures the row (the server-rendered frame) the runes overlap with a step
// from their count, so no rune box leaves the row: at 844x390 the last opponent rune once sat
// under the opponent's score track until the row was laid out.
test("before the row is measured, every rune box stays inside it", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "all reference viewports in one pass");
  test.setTimeout(120_000);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    for (const [you, opponent] of ROWS) {
      const where = `${viewport.width}x${viewport.height} ${you}/${opponent}`;
      await page.goto(`/dev/table?scenario=full-board&youRunes=${you}&opponentRunes=${opponent}`);
      await expect(page.locator("ul[data-laid]")).toHaveCount(2);
      // Back to the unmeasured frame: no data-laid and no measured offsets, read at once.
      const out = await page.evaluate(() =>
        [...document.querySelectorAll('section[aria-label$=": Runes"] ul')].flatMap((ul) => {
          ul.removeAttribute("data-laid");
          ul.removeAttribute("data-step");
          const items = [...ul.querySelectorAll<HTMLElement>(":scope > li")];
          for (const li of items) li.style.removeProperty(li.style.left ? "left" : "right");
          const row = ul.getBoundingClientRect();
          return items.flatMap((li, i) => {
            const r = li.getBoundingClientRect();
            return r.left < row.left - 0.5 || r.right > row.right + 0.5
              ? [`${ul.closest("section")!.getAttribute("aria-label")} rune ${i}`]
              : [];
          });
        }),
      );
      expect(out, where).toEqual([]);
    }
  }
});
