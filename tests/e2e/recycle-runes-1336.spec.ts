import { expect, test, type Page } from "@playwright/test";
import {
  RECYCLE_1336_COUNTS,
  RECYCLE_1336_SIDES,
} from "../../src/lib/sim/client/fixtures/recycle-runes-1336";
import { waitForBoard } from "./helpers";

// #1336: choosing runes to pay shows Recycle without covering the battlefield.
// Desktop with a tall enough card keeps the overlapping row with each rune's strip and
// colour mark, Exhaust on top and Recycle at the bottom of the same strip. Phones pair
// the card with Recycle and scroll, using the whole player row. With 1 to 12 runes,
// both Showdown battlefields and the four viewports, every Recycle button is whole,
// in the project font and clickable at its centre; the visible counts meet the targets.
const TABLE = '[data-testid="match-table"]';
const VIEWPORTS = [
  { width: 1440, height: 900, layout: "stacked" },
  { width: 2560, height: 1300, layout: "stacked" },
  { width: 390, height: 844, layout: "scroll" },
  { width: 844, height: 390, layout: "scroll" },
] as const;

interface Rect {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

interface Boxes {
  readonly row: Rect & { readonly clientWidth: number; readonly scrollWidth: number };
  readonly buttons: readonly { readonly box: Rect }[];
  readonly full: number;
  readonly partial: number;
  readonly runes: readonly {
    readonly exhausted: boolean;
    readonly box: Rect;
    readonly visibleWidth: number;
  }[];
}

async function boxes(
  page: Page,
  section: ReturnType<Page["locator"]>,
  layout: string,
): Promise<Boxes> {
  return section.evaluate((el, layout) => {
    const rect = (r: DOMRect): Rect => ({
      left: r.left,
      right: r.right,
      top: r.top,
      bottom: r.bottom,
      width: r.width,
      height: r.height,
    });
    const rowEl = el.querySelector<HTMLElement>("ul")!;
    const row = {
      ...rect(rowEl.getBoundingClientRect()),
      clientWidth: rowEl.clientWidth,
      scrollWidth: rowEl.scrollWidth,
    };
    const controls = [...el.querySelectorAll<HTMLElement>('button[aria-label^="Recycle "]')];
    const buttons = controls.map((button) => ({ box: rect(button.getBoundingClientRect()) }));
    const inside = (r: Rect) =>
      r.left >= row.left - 0.5 &&
      r.right <= row.right + 0.5 &&
      r.top >= row.top - 0.5 &&
      r.bottom <= row.bottom + 0.5;
    const intersects = (r: Rect) =>
      Math.min(r.right, row.right) - Math.max(r.left, row.left) > 1 &&
      Math.min(r.bottom, row.bottom) - Math.max(r.top, row.top) > 1;
    const items = [...el.querySelectorAll<HTMLElement>("li[data-rune-id]")];
    const runes = items.map((item, index) => {
      const box = rect(item.getBoundingClientRect());
      const next = items[index + 1]?.getBoundingClientRect();
      const visibleWidth =
        layout === "stacked" ? (next ? next.left - box.left : box.width) : box.width;
      return {
        exhausted: item.hasAttribute("data-exhausted"),
        box,
        visibleWidth,
      };
    });
    return {
      row,
      buttons,
      full: buttons.filter(({ box }) => inside(box)).length,
      partial: buttons.filter(({ box }) => intersects(box) && !inside(box)).length,
      runes,
    };
  }, layout);
}

test.describe("Recycle rune buttons while choosing runes (#1336)", () => {
  test.skip(({ isMobile }) => isMobile, "the desktop project sets all four viewports");
  test.setTimeout(420_000);

  for (const viewport of VIEWPORTS) {
    test(`every Recycle button keeps its clickable centre, whole label and screen target for 1 to 12 runes at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      const runes = page.locator('section[aria-label="You: Runes"]');

      async function openChoosingRunes() {
        await expect(page.locator(TABLE)).toBeVisible();
        const probe = page
          .getByRole("list", { name: "Cards in your hand" })
          .getByRole("button", { name: /^Select Rune Probe,/ })
          .first();
        await probe.click();
        const choose = page.getByRole("button", { name: "Choose runes" });
        await expect(choose).toBeVisible();
        await choose.click();
        await expect(runes).toHaveAttribute("data-paying", "true");
      }

      async function expectRecycleButtons(
        count: number,
        viewport: (typeof VIEWPORTS)[number],
        at: string,
      ) {
        const buttons = runes.locator('button[aria-label^="Recycle "]');
        await expect(buttons, `${at}: one Recycle per rune`).toHaveCount(count);
        await expect(runes, `${at}: layout mode`).toHaveAttribute(
          "data-paying-layout",
          viewport.layout,
        );

        // Before scrolling, count how many Recycle buttons are fully inside the row.
        const initial = await boxes(page, runes, viewport.layout);
        expect(initial.runes, `${at}: one control per rune`).toHaveLength(count);
        if (count >= 2) {
          const exhausted = initial.runes.filter((rune) => rune.exhausted).length;
          expect(exhausted, `${at}: mixture of ready and exhausted`).toBe(1);
        }
        if (viewport.layout === "stacked") {
          // Desktop: 2560 shows all 12; 1440 shows at least 9 without scrolling.
          if (viewport.width === 2560) {
            expect(initial.full, `${at}: all runes visible without scroll`).toBe(count);
            expect(initial.partial, `${at}: no cut Recycle at 2560`).toBe(0);
            expect(initial.row.scrollWidth, `${at}: row does not scroll`).toBeLessThanOrEqual(
              initial.row.clientWidth + 1,
            );
          } else if (count <= 9) {
            expect(initial.full, `${at}: all runes visible without scroll`).toBe(count);
            expect(initial.partial, `${at}: no cut Recycle up to 9`).toBe(0);
            expect(initial.row.scrollWidth, `${at}: row does not scroll`).toBeLessThanOrEqual(
              initial.row.clientWidth + 1,
            );
          } else {
            expect(initial.full, `${at}: at least 9 whole Recycles`).toBeGreaterThanOrEqual(9);
            expect(initial.row.scrollWidth, `${at}: 10+ runes scroll`).toBeGreaterThan(
              initial.row.clientWidth,
            );
          }
        } else {
          // Phone: the row uses the width beside the Base. With 5 runes at 390x844 at
          // least 3 whole Recycle buttons fit and the next one is cut at the edge.
          expect(
            initial.full,
            `${at}: at least ${Math.min(count, 3)} whole Recycles`,
          ).toBeGreaterThanOrEqual(Math.min(count, 3));
          if (count >= 4) {
            expect(initial.partial, `${at}: next Recycle cut at the edge`).toBeGreaterThanOrEqual(
              1,
            );
          }
          if (viewport.width === 390 && count === 5) {
            expect(
              initial.row.width,
              `${at}: phone row uses the full width`,
            ).toBeGreaterThanOrEqual(370);
            expect(initial.row.scrollWidth, `${at}: phone row scrolls`).toBeGreaterThan(
              initial.row.clientWidth,
            );
          }
        }

        // The buttons do not overlap each other or run off the row vertically.
        for (let i = 1; i < initial.buttons.length; i++) {
          expect(
            initial.buttons[i]!.box.left,
            `${at}: Recycle ${i - 1} and ${i} do not overlap`,
          ).toBeGreaterThanOrEqual(initial.buttons[i - 1]!.box.right - 0.5);
        }
        if (viewport.layout === "stacked") {
          // Each Recycle sits inside the bottom of its own rune's visible strip.
          for (let i = 0; i < initial.runes.length; i++) {
            const rune = initial.runes[i]!;
            const button = initial.buttons[i]!.box;
            expect(
              button.left,
              `${at} rune ${i + 1}: Recycle inside the strip (left)`,
            ).toBeGreaterThanOrEqual(rune.box.left - 0.5);
            expect(
              button.right,
              `${at} rune ${i + 1}: Recycle inside the strip (right)`,
            ).toBeLessThanOrEqual(rune.box.left + rune.visibleWidth + 0.5);
            expect(
              button.bottom,
              `${at} rune ${i + 1}: Recycle at the card bottom`,
            ).toBeGreaterThan(rune.box.top + rune.box.height * 0.5);
          }
        }

        const labels = await buttons.evaluateAll((els) =>
          els.map((el) => {
            const style = getComputedStyle(el);
            const span = el.querySelector<HTMLElement>("span");
            const labelStyle = span ? getComputedStyle(span) : style;
            return {
              font: `${style.fontFamily} | ${labelStyle.fontFamily}`,
            };
          }),
        );
        for (let i = 0; i < labels.length; i++) {
          expect(labels[i]!.font, `${at}: button ${i} project font`).toContain("Barlow");
          expect(labels[i]!.font, `${at}: label ${i} project font`).toMatch(/Barlow/);
        }

        for (let i = 0; i < count; i++) {
          const button = buttons.nth(i);
          await button.scrollIntoViewIfNeeded();
          await page.waitForTimeout(20);
          const detail = await button.evaluate((el) => {
            const rect = el.getBoundingClientRect();
            const hit = document.elementFromPoint(
              rect.left + rect.width / 2,
              rect.top + rect.height / 2,
            );
            const span = el.querySelector<HTMLElement>("span");
            const line = span?.getBoundingClientRect();
            return {
              label: el.getAttribute("aria-label"),
              text: span?.textContent ?? "",
              hitSelf: hit !== null && (hit === el || el.contains(hit)),
              hit: hit
                ? `${hit.tagName.toLowerCase()}[${hit.getAttribute("aria-label") ?? hit.textContent?.trim().slice(0, 24)}]`
                : null,
              textFits: span !== null && span.scrollWidth <= span.clientWidth + 1,
              textInside:
                line !== undefined &&
                span !== null &&
                line.left >= rect.left - 0.5 &&
                line.right <= rect.right + 0.5,
              size: { width: rect.width, height: rect.height },
            };
          });
          const where = `${at} rune ${i + 1}/${count} (${detail.label})`;
          expect(detail.text, `${where}: label text`).toBe("Recycle");
          expect(detail.textFits, `${where}: label clipped`).toBe(true);
          expect(detail.textInside, `${where}: label inside button`).toBe(true);
          expect(detail.hitSelf, `${where}: centre goes to the button (got ${detail.hit})`).toBe(
            true,
          );
          expect(detail.size.width, `${where}: touch width`).toBeGreaterThanOrEqual(43.5);
          expect(detail.size.height, `${where}: touch height`).toBeGreaterThanOrEqual(43.5);

          // The top of the rune stays Exhaust; the bottom Recycle replaced only the lower part.
          const topHit = await runes.evaluate(
            (section, { index, layout }) => {
              const item = section.querySelectorAll<HTMLElement>("li[data-rune-id]")[index]!;
              const recycle = item.querySelector<HTMLElement>('button[aria-label^="Recycle "]')!;
              const exhaust = item.querySelector<HTMLElement>('button[aria-label^="Exhaust "]');
              const rr = recycle.getBoundingClientRect();
              const er = exhaust?.getBoundingClientRect();
              const x =
                layout === "stacked"
                  ? rr.left + rr.width / 2
                  : er
                    ? er.left + er.width / 2
                    : rr.left;
              const y =
                layout === "stacked"
                  ? item.getBoundingClientRect().top + 8
                  : (er?.top ?? rr.top) + 8;
              const hit = document.elementFromPoint(x, y);
              return {
                exhaust: exhaust?.getAttribute("aria-label") ?? null,
                disabled: exhaust?.hasAttribute("disabled") ?? null,
                hit: hit
                  ? `${hit.tagName.toLowerCase()}[${hit.getAttribute("aria-label") ?? hit.textContent?.trim().slice(0, 20)}]`
                  : null,
                hitExhaust:
                  exhaust !== null && hit !== null && (hit === exhaust || exhaust.contains(hit)),
                exhausted: item.hasAttribute("data-exhausted"),
              };
            },
            { index: i, layout: viewport.layout },
          );
          const topWhere = `${at} rune ${i + 1}: top stays Exhaust`;
          expect(topHit.exhaust, topWhere).toMatch(/^Exhaust /);
          expect(topHit.hitExhaust, `${topWhere} (got ${topHit.hit})`).toBe(true);
          if (topHit.exhausted)
            expect(topHit.disabled, `${topWhere}: exhausted is disabled`).toBe(true);
        }
      }

      for (const side of RECYCLE_1336_SIDES) {
        for (const count of RECYCLE_1336_COUNTS) {
          const at = `${side} ${count} runes ${viewport.width}x${viewport.height}`;
          await page.setViewportSize(VIEWPORTS[0]);
          await page.goto(`/practice?scenario=recycle-1336-${side}-${count}`);
          await waitForBoard(page);
          await openChoosingRunes();
          const showdowns = await page.locator('[data-testid="showdown-detail"]').count();
          expect(showdowns, `${at}: Showdown open`).toBeGreaterThan(0);
          await page.setViewportSize(viewport);
          await waitForBoard(page);
          await expectRecycleButtons(count, viewport, at);
          const scroll = await page.evaluate(() => ({
            sw: document.documentElement.scrollWidth,
            iw: window.innerWidth,
            sh: document.documentElement.scrollHeight,
            ih: window.innerHeight,
          }));
          expect(scroll.sw, `${at}: no horizontal page scroll`).toBeLessThanOrEqual(scroll.iw + 1);
          expect(scroll.sh, `${at}: no vertical page scroll`).toBeLessThanOrEqual(scroll.ih + 1);
        }
      }
    });
  }
});
