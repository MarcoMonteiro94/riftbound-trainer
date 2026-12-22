import { expect, test, type Page } from "@playwright/test";
import { useClassicMainButton } from "./helpers";

// #536: playing or moving is one compact button by the card, not a wide bar. Play when the
// card has one place to go (else a short hint: the table's "Play here"/"Move here" are the
// buttons), Choose runes only with a real choice, a small ✕; a tap outside and Esc cancel.
// It never covers the opponent's hand or runes, the viewer's board cards, other controls
// or the table's own destinations (climbing above the base row when it must), and the
// board never scrolls. Choosing a target keeps the top toast.
test.beforeEach(async ({ page }) => {
  await useClassicMainButton(page);
});

const TABLE = '[data-testid="match-table"]';
const ACTION = "[data-card-action]";

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;

type State = "select" | "runes" | "move";
const STATES: readonly State[] = ["select", "runes", "move"];
const ACTIONS = new Set(["View card", "Choose runes", "Confirm play", "Cancel"]);

async function dismissTips(page: Page) {
  for (let i = 0; i < 5; i++) {
    const dismiss = page
      .getByTestId("onboarding-tip")
      .getByRole("button", { name: "Dismiss tip" })
      .first();
    if (!(await dismiss.isVisible())) break;
    await dismiss.click({ timeout: 2_000 }).catch(() => undefined);
    await page.waitForTimeout(100);
  }
}

/** Playwright scrolls a clicked hand card into view, which slides the clipped board body;
 * a player's tap does not. Undo it so the measurement sees the board a player sees. */
async function unscroll(page: Page) {
  await page.locator(TABLE).evaluate((table) => {
    for (const el of table.querySelectorAll("*")) {
      if (el.scrollTop > 0 && getComputedStyle(el).overflowY === "hidden") el.scrollTop = 0;
    }
  });
}

async function enter(page: Page, state: State) {
  const scenario = { select: "main-three-runes", runes: "main-three-runes", move: "two-units" }[
    state
  ];
  await page.goto(`/practice?scenario=${scenario}`);
  await expect(page.locator(TABLE)).toBeVisible();
  await dismissTips(page);
  if (state === "move") {
    const units = page.getByRole("button", { name: /^Move a-unit-2/ });
    // In the short landscape band the units' names overlap their neighbour, so pointer
    // hit testing lands on the other card; this step only builds the state.
    await units.nth(0).dispatchEvent("click");
    await units.nth(1).dispatchEvent("click");
  } else {
    await page.getByRole("button", { name: /^Select a-unit-2/ }).dispatchEvent("click");
    if (state === "runes") {
      await page.locator(ACTION).getByRole("button", { name: "Choose runes" }).click();
    }
  }
  await expect(page.locator(`${ACTION}[data-placed]`)).toBeVisible();
  await unscroll(page);
  // Let the button follow the card after the scroll reset and finish growing in.
  await page.waitForTimeout(250);
  await page
    .locator(ACTION)
    .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
}

async function measure(page: Page, anchor: string) {
  return page.evaluate(
    ({ TABLE, ACTION, anchor }) => {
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
      const action = document.querySelector(ACTION)!;
      const scrolling = document.scrollingElement!;
      const menu = document.querySelector('[data-testid="match-menu-toggle"]');
      const menuBox = menu?.getBoundingClientRect();
      const hit =
        menuBox && menuBox.width > 0
          ? document.elementFromPoint(
              menuBox.left + menuBox.width / 2,
              menuBox.top + menuBox.height / 2,
            )
          : null;
      return {
        scrollWidth: scrolling.scrollWidth,
        scrollHeight: scrolling.scrollHeight,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        side: action.getAttribute("data-side"),
        action: box(action)!,
        anchor: box(document.querySelector(`${TABLE} [data-card-id="${anchor}"]`)),
        buttons: [...action.querySelectorAll("button")]
          .filter((b) => b.getBoundingClientRect().width > 0)
          .map((b) => ({
            name: b.getAttribute("aria-label") ?? b.textContent?.trim() ?? "",
            h: b.getBoundingClientRect().height,
          })),
        avoid: [
          box(document.querySelector(`${TABLE} [data-area="opponent-hand"]`)),
          ...[
            ...document.querySelectorAll(
              `${TABLE} [data-area="opponent"] section[aria-label$=": Runes"]`,
            ),
          ].map(box),
          ...[...document.querySelectorAll(`${TABLE} [data-action-avoid]`)].map(box),
        ],
        cards: [
          ...document.querySelectorAll(
            `${TABLE} [data-area="you"] :is([data-card-id], details), button, a[href]`,
          ),
        ]
          .filter(
            (el) =>
              !el.closest(`[data-card-id="${anchor}"]`) &&
              !el.closest('[data-area="hand"]') &&
              !el.closest(ACTION),
          )
          .map(box),
        menu: hit === null ? null : menu!.contains(hit),
      };
    },
    { TABLE, ACTION, anchor },
  );
}

const overlaps = (
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
) =>
  a.left < b.right - 0.5 &&
  b.left < a.right - 0.5 &&
  a.top < b.bottom - 0.5 &&
  b.top < a.bottom - 0.5;

test("the play and move action is one compact button by the card and keeps the board clear", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "all viewports run in one pass");
  test.setTimeout(240_000);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    for (const state of STATES) {
      await enter(page, state);
      const anchor = await page
        .getByRole("button", { name: /^(Select|Move) a-unit-2/ })
        .last()
        .evaluate((el) => el.closest("[data-card-id]")?.getAttribute("data-card-id") ?? "");
      const m = await measure(page, anchor);
      const label = `${viewport.width}x${viewport.height} ${state}`;
      expect(m.scrollHeight, `${label}: vertical scroll`).toBeLessThanOrEqual(m.innerHeight);
      expect(m.scrollWidth, `${label}: horizontal scroll`).toBeLessThanOrEqual(m.innerWidth);

      const a = m.action;
      expect(a.h, `${label}: one row`).toBeLessThanOrEqual(48);
      expect(a.w, `${label}: compact`).toBeLessThanOrEqual(240);
      expect(a.left, `${label}: inside the viewport`).toBeGreaterThanOrEqual(0);
      expect(a.right, `${label}: inside the viewport`).toBeLessThanOrEqual(m.innerWidth);
      expect(a.top, `${label}: inside the viewport`).toBeGreaterThanOrEqual(0);
      expect(a.bottom, `${label}: inside the viewport`).toBeLessThanOrEqual(m.innerHeight);
      if (m.anchor !== null && m.side !== "over") {
        expect(overlaps(a, m.anchor), `${label}: leaves its card visible`).toBe(false);
        const gap = Math.max(
          m.anchor.left - a.right,
          a.left - m.anchor.right,
          m.anchor.top - a.bottom,
          a.top - m.anchor.bottom,
        );
        // Lifted over the viewer's base row when it hugs the hand (portrait phones).
        expect(gap, `${label}: sits by its card`).toBeLessThanOrEqual(16 + 140);
      }
      for (const button of m.buttons) {
        expect(ACTIONS.has(button.name), `${label}: no extra action (${button.name})`).toBe(true);
        expect(button.h, `${label}: ${button.name} touch target`).toBeGreaterThanOrEqual(44);
      }
      for (const other of m.avoid) {
        if (other === null || other.w === 0 || other.h === 0) continue;
        expect(overlaps(a, other), `${label}: covers the opponent or a destination`).toBe(false);
      }
      for (const card of m.cards) {
        if (card === null || card.w === 0 || card.h === 0) continue;
        expect(overlaps(a, card), `${label}: covers a board card or control`).toBe(false);
      }
      if (m.menu !== null) expect(m.menu, `${label}: Menu still usable`).toBe(true);
    }
  }
});

test("a unit plays with one tap on Play and the confirmation pops", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/practice?scenario=main-three-runes");
  await expect(page.locator(TABLE)).toBeVisible();
  await dismissTips(page);
  await page.getByRole("button", { name: /^Select a-unit-2/ }).click();
  const action = page.getByTestId("play-action");
  await expect(action.getByRole("status")).toHaveText("Play a-unit-2?");
  await unscroll(page);
  await action.getByRole("button", { name: "Confirm play" }).click();
  await expect(page.getByTestId("confirm-fx")).toBeAttached();
  await expect(action).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Your Base" }).getByRole("img", { name: /^a-unit-2/ }),
  ).toHaveCount(1);
});

test("a tap outside and Esc cancel, and Choose runes shows only with a real choice", async ({
  page,
}) => {
  await page.goto("/practice?scenario=main-three-runes");
  await expect(page.locator(TABLE)).toBeVisible();
  await dismissTips(page);
  const select = page.getByRole("button", { name: /^Select a-unit-2/ });
  const action = page.getByTestId("play-action");
  await select.click();
  await expect(action).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(action).toHaveCount(0);

  await select.click();
  await expect(action).toBeVisible();
  // A tap on the felt, away from any card or button.
  const felt = await page.locator(TABLE).boundingBox();
  await page.mouse.click(felt!.x + felt!.width / 2, felt!.y + felt!.height / 2);
  await expect(action).toHaveCount(0);

  // flow-from-trash: one ready rune for a cost of [1], so there is nothing to choose.
  await page.goto("/practice?scenario=flow-from-trash");
  await dismissTips(page);
  await page.getByRole("button", { name: /^Select a-flow/ }).click();
  await expect(action).toBeVisible();
  await expect(action.getByRole("button", { name: "Choose runes" })).toHaveCount(0);
  await action.getByRole("button", { name: "Cancel" }).click();
  await expect(action).toHaveCount(0);
});

test("moving shows a hint by the units; the destination on the table moves them", async ({
  page,
}) => {
  await page.goto("/practice?scenario=two-units");
  await expect(page.locator(TABLE)).toBeVisible();
  await dismissTips(page);
  const units = page.getByRole("button", { name: /^Move a-unit-2/ });
  await units.nth(0).click();
  await units.nth(1).click();
  const action = page.getByTestId("play-action");
  await expect(action.getByRole("status")).toHaveText("2 units selected. Tap a destination.");
  await expect(action.getByRole("button")).toHaveCount(1);
  await page.getByRole("button", { name: "Move here: a-bf-2" }).click();
  await expect(action).toHaveCount(0);
  await expect(
    page
      .getByRole("region", { name: "Battlefield a-bf-2" })
      .getByRole("img", { name: /^a-unit-2/ }),
  ).toHaveCount(2);
});

test("choosing a target keeps the compact toast at the top", async ({ page }) => {
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator(TABLE)).toBeVisible();
  await dismissTips(page);
  await page.getByRole("button", { name: /^Select Incinerate/ }).click();
  await page.getByRole("button", { name: "Confirm play" }).click();
  const toast = page.getByTestId("target-toast");
  await expect(toast).toContainText("Choose target from Incinerate");
  const box = (await toast.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(56);
  expect(box.height).toBeLessThanOrEqual(56);
});
