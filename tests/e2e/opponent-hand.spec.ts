import { expect, test, type Page } from "@playwright/test";
import { clickHeaderButton } from "./helpers";

// #500 (spec rule 24): the opponent's hand is always on screen, card backs with a
// legible count chip, in every reference viewport and match state. It never covers
// the battlefields, the runes or the score tracks, and the board never scrolls.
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
const HAND = `${TABLE} [data-area="opponent-hand"]`;

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;

type State = "start" | "combat" | "decision" | "open-hand" | "target" | "chain" | "result";
const STATES: readonly State[] = [
  "start",
  "combat",
  "decision",
  "open-hand",
  "target",
  "chain",
  "result",
];

/** Opens the state; false when the result screen replaces the board. */
async function enter(page: Page, state: State): Promise<boolean> {
  const scenario = {
    start: "main-phase",
    combat: "showdown",
    decision: "decision-yes-no",
    "open-hand": "large-hand",
    target: "incinerate",
    chain: "spell-on-chain",
    result: null,
  }[state];
  if (scenario === null) {
    await page.goto("/practice?seed=1&vs=hotseat");
    await clickHeaderButton(page, "Concede");
    await page.getByRole("button", { name: "Concede game" }).click();
    await expect(page.getByTestId("game-result")).toBeVisible();
    return false;
  }
  await page.goto(`/practice?scenario=${scenario}`);
  await expect(page.locator(TABLE)).toBeVisible();
  if (state === "target") {
    await page.getByRole("button", { name: /^Select Incinerate/ }).click();
    await page.getByRole("button", { name: "Confirm play" }).click();
    await expect(page.getByTestId("target-toast")).toBeVisible();
  }
  return true;
}

async function measure(page: Page) {
  return page.evaluate(
    ({ TABLE, HAND }) => {
      const box = (el: Element | null) => {
        if (el === null) return null;
        const r = el.getBoundingClientRect();
        return {
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          w: r.width,
          h: r.height,
        };
      };
      const all = (selector: string) => [...document.querySelectorAll(selector)].map(box);
      const scrolling = document.scrollingElement!;
      const hand = document.querySelector(HAND);
      return {
        scrollWidth: scrolling.scrollWidth,
        scrollHeight: scrolling.scrollHeight,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        hand: box(hand),
        cards: hand?.querySelectorAll("li").length ?? 0,
        chip: box(document.querySelector('[data-testid="opponent-hand-count"]')),
        toast: box(document.querySelector('[data-testid="target-toast"]')),
        chipText: document.querySelector('[data-testid="opponent-hand-count"]')?.textContent ?? "",
        blocked: [
          ...all(`${TABLE} [data-area="battlefield"]`),
          ...all(`${TABLE} section[aria-label$=": Runes"]`),
          ...all(`${TABLE} [data-testid^="score-track-"]`),
        ],
      };
    },
    { TABLE, HAND },
  );
}

test("the opponent's hand stays on screen with its count in every viewport and state", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "all viewports run in one pass");
  test.setTimeout(180_000);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    for (const state of STATES) {
      const hasTable = await enter(page, state);
      const m = await measure(page);
      const label = `${viewport.width}x${viewport.height} ${state}`;
      expect(m.scrollHeight, `${label}: vertical scroll`).toBeLessThanOrEqual(m.innerHeight);
      expect(m.scrollWidth, `${label}: horizontal scroll`).toBeLessThanOrEqual(m.innerWidth);
      if (!hasTable) continue;
      const hand = m.hand!;
      expect(hand, `${label}: opponent hand rendered`).not.toBeNull();
      expect(hand.w, `${label}: hand width`).toBeGreaterThan(0);
      expect(hand.h, `${label}: hand height`).toBeGreaterThan(0);
      expect(hand.left, `${label}: hand inside the viewport`).toBeGreaterThanOrEqual(-1);
      expect(hand.top, `${label}: hand inside the viewport`).toBeGreaterThanOrEqual(-1);
      expect(hand.right, `${label}: hand inside the viewport`).toBeLessThanOrEqual(
        m.innerWidth + 1,
      );
      expect(hand.bottom, `${label}: hand inside the viewport`).toBeLessThanOrEqual(
        m.innerHeight + 1,
      );
      const chip = m.chip!;
      expect(chip, `${label}: count chip`).not.toBeNull();
      expect(m.chipText, `${label}: count matches the cards`).toBe(String(m.cards));
      expect(chip.h, `${label}: count chip legible`).toBeGreaterThanOrEqual(12);
      expect(chip.top, `${label}: count chip inside the hand`).toBeGreaterThanOrEqual(hand.top - 1);
      expect(chip.bottom, `${label}: count chip inside the hand`).toBeLessThanOrEqual(
        hand.bottom + 1,
      );
      // The target toast keeps clear of the count, except on a narrow phone where
      // it spans the width and covers the strip until the target is chosen.
      if (m.toast !== null && m.toast.w < m.innerWidth * 0.75) {
        const t = m.toast;
        const covered =
          chip.left < t.right && t.left < chip.right && chip.top < t.bottom && t.top < chip.bottom;
        expect(covered, `${label}: target toast covers the count`).toBe(false);
      }
      for (const other of m.blocked) {
        const overlaps =
          other!.w > 0 &&
          other!.h > 0 &&
          hand.left < other!.right - 1 &&
          other!.left < hand.right - 1 &&
          hand.top < other!.bottom - 1 &&
          other!.top < hand.bottom - 1;
        expect(overlaps, `${label}: hand covers a battlefield, rune row or score track`).toBe(
          false,
        );
      }
    }
  }
});

test("landscape phone 844x390: the opponent's hand is a strip of card backs above its row", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one fixed viewport");
  await page.setViewportSize({ width: 844, height: 390 });
  await enter(page, "open-hand");
  const hand = page.getByRole("region", { name: "Opponent's hand" });
  await expect(hand).toBeVisible();
  await expect(hand.getByRole("heading")).toHaveText("Opponent's hand · 10");
  await expect(page.getByTestId("opponent-hand-count")).toHaveText("10");
  const { strip, row, card } = await page.evaluate((HAND) => {
    const el = document.querySelector(HAND)!;
    const r = (node: Element) => node.getBoundingClientRect();
    const opponent = document.querySelector('[data-area="opponent"]')!;
    const backs = el.querySelectorAll("li");
    return {
      strip: { top: r(el).top, bottom: r(el).bottom, height: r(el).height },
      row: { top: r(opponent.firstElementChild!).top },
      card: { width: r(backs[0]!).width, visible: backs.length },
    };
  }, HAND);
  expect(card.visible).toBe(10);
  expect(card.width).toBeGreaterThan(20);
  expect(strip.height).toBeGreaterThanOrEqual(16);
  expect(strip.height).toBeLessThanOrEqual(30);
  expect(strip.bottom, "the strip sits above the opponent's row").toBeLessThanOrEqual(row.top + 1);
});
