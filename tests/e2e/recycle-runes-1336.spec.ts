import { expect, test } from "@playwright/test";
import {
  RECYCLE_1336_COUNTS,
  RECYCLE_1336_SIDES,
} from "../../src/lib/sim/client/fixtures/recycle-runes-1336";
import { waitForBoard } from "./helpers";

// #1336: choosing runes to pay ("Choose runes") puts Exhaust and Recycle side by side.
// With 1 to 12 runes, a Showdown at either battlefield, in the four reference viewports,
// every Recycle button is reachable at its centre (elementFromPoint), its label is whole
// and uses the project font, and the buttons never overlap each other.
const TABLE = '[data-testid="match-table"]';
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 2560, height: 1300 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
] as const;

test.describe("Recycle rune buttons while choosing runes (#1336)", () => {
  test.skip(({ isMobile }) => isMobile, "the desktop project sets all four viewports");
  test.setTimeout(300_000);

  test("every Recycle button keeps its clickable centre and whole label for 1 to 12 runes", async ({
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

    async function expectRecycleButtons(count: number, at: string) {
      const buttons = runes.locator('button[aria-label^="Recycle "]');
      await expect(buttons, `${at}: one Recycle per rune`).toHaveCount(count);
      const css = await buttons.evaluateAll((els) =>
        els.map((el) => {
          const style = getComputedStyle(el);
          const haystack = el.querySelector<HTMLElement>("span");
          const label = haystack ? getComputedStyle(haystack) : style;
          const box = el.getBoundingClientRect();
          return {
            box: { left: box.left, right: box.right, top: box.top, bottom: box.bottom },
            font: `${style.fontFamily} | ${label.fontFamily}`,
          };
        }),
      );
      for (let i = 0; i < css.length; i++) {
        expect(css[i]!.font, `${at}: button ${i} project font`).toContain("Barlow");
        expect(css[i]!.font, `${at}: label ${i} project font`).toMatch(/Barlow/);
      }
      for (let i = 1; i < css.length; i++) {
        expect(
          css[i]!.box.left,
          `${at}: Recycle ${i - 1} and ${i} do not overlap`,
        ).toBeGreaterThanOrEqual(css[i - 1]!.box.right - 0.5);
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
      }
    }

    for (const side of RECYCLE_1336_SIDES) {
      for (const count of RECYCLE_1336_COUNTS) {
        const at0 = `${side} ${count} runes`;
        await page.setViewportSize(VIEWPORTS[0]);
        await page.goto(`/practice?scenario=recycle-1336-${side}-${count}`);
        await waitForBoard(page);
        await openChoosingRunes();
        const showdowns = await page.locator('[data-testid="showdown-detail"]').count();
        expect(showdowns, `${at0}: Showdown open`).toBeGreaterThan(0);
        for (const viewport of VIEWPORTS) {
          const at = `${side} ${count} runes ${viewport.width}x${viewport.height}`;
          await page.setViewportSize(viewport);
          await waitForBoard(page);
          await expectRecycleButtons(count, at);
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
    }
  });
});
