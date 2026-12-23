import { expect, test, type Page } from "@playwright/test";
import { clickHeaderButton } from "./helpers";
import {
  OVERLAY_THEMES,
  assertOverlay,
  overlayViewportsFor,
  resizeAndTheme,
} from "./support/overlay-matrix";
import {
  LIVE_DECISION_BACKGROUND,
  expectDecisionChromeLive,
  expectDecisionFieldState,
} from "./support/decision-center";

// #684: on a landscape phone (844x390, 780x412, 667x375) a discard from the hand
// keeps the hand in sight: the decision bar hangs from the top, the cards are
// chosen with a tap in the hand, and the list, when opened, fits without a
// scroll. At the end of a match against the bot, no bot toast covers the result.
const TABLE = '[data-testid="match-table"]';
const DECISION = '[data-testid="decision"]';
const VIEWPORTS = [
  { width: 844, height: 390 },
  { width: 780, height: 412 },
  { width: 667, height: 375 },
] as const;

async function noScroll(page: Page): Promise<void> {
  const m = await page.evaluate(() => ({
    sh: document.scrollingElement!.scrollHeight,
    sw: document.scrollingElement!.scrollWidth,
    ih: innerHeight,
    iw: innerWidth,
  }));
  expect(m.sh, "vertical scroll").toBe(m.ih);
  expect(m.sw, "horizontal scroll").toBe(m.iw);
}

/** Each hand card's box, and whether the top element at its middle is that card. */
async function handCards(page: Page) {
  return page.locator('[data-area="hand"] li').evaluateAll((items) =>
    items.map((li) => {
      const r = li.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { top: r.top, bottom: r.bottom, uncovered: hit !== null && li.contains(hit) };
    }),
  );
}

test("a discard from the hand on a landscape phone: bar on top, tap in the hand, list without a scroll", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout");
  for (const viewport of VIEWPORTS) {
    const label = `${viewport.width}x${viewport.height}`;
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=decision-fallback");
    await expect(page.locator(TABLE)).toBeVisible();
    const decision = page.locator(DECISION);
    await expect(decision).toHaveAttribute("data-from-hand", "true");
    await expect(decision).toHaveAttribute("role", "dialog");
    await expect(decision).not.toHaveAttribute("aria-modal", "true");

    // #1163: the decision is centred; the hand below it stays visible and tappable.
    const bar = (await decision.boundingBox())!;
    expect(bar.x + bar.width / 2, `${label}: centred x`).toBeCloseTo(viewport.width / 2, 0);
    expect(bar.y + bar.height / 2, `${label}: centred y`).toBeCloseTo(viewport.height / 2, 0);
    expect(bar.x, label).toBeGreaterThanOrEqual(-1);
    expect(bar.y, label).toBeGreaterThanOrEqual(-1);
    expect(bar.x + bar.width, label).toBeLessThanOrEqual(viewport.width + 1);
    expect(bar.y + bar.height, label).toBeLessThanOrEqual(viewport.height + 1);
    const cards = await handCards(page);
    expect(cards.length, label).toBeGreaterThan(0);
    for (const card of cards) {
      expect(card.top, label).toBeGreaterThan(bar.y + bar.height - 1);
      expect(card.bottom, label).toBeLessThanOrEqual(viewport.height);
      expect(card.uncovered, label).toBe(true);
    }

    // A tap in the hand chooses the card.
    await page.locator('[data-area="hand"] li').first().click();
    await expect(page.getByTestId("objects-counter")).toHaveText("1 of 1 chosen");
    await expect(decision.getByRole("button", { name: "Confirm" })).toBeEnabled();

    // The list is a compact grid: every card in sight, nothing scrolls, the hand stays clear.
    await decision.getByRole("button", { name: "List" }).click();
    const list = decision.locator("[data-on-table] > ul");
    await expect(list).toBeVisible();
    const fit = await decision.evaluate((sheet) => {
      const ul = sheet.querySelector("[data-on-table] > ul")!;
      return {
        sheet: sheet.scrollHeight - sheet.clientHeight,
        list: ul.scrollHeight - ul.clientHeight,
        bottom: sheet.getBoundingClientRect().bottom,
      };
    });
    expect(fit.sheet, `${label} sheet scroll`).toBeLessThanOrEqual(1);
    expect(fit.list, `${label} list scroll`).toBeLessThanOrEqual(1);
    for (const card of await handCards(page)) {
      expect(card.top, label).toBeGreaterThan(fit.bottom);
      expect(card.uncovered, label).toBe(true);
    }
    await noScroll(page);

    if (viewport.width === 844) {
      await decision.getByRole("button", { name: "Hide list" }).click();
      await page.screenshot({ path: testInfo.outputPath(`i684-discard-${label}.png`) });
    }
    await decision.getByRole("button", { name: "Confirm" }).click();
    await expect(decision).not.toHaveAttribute("data-layout", /./);
  }
});

test("discard da mão (#684) passa pelo helper de overlay em 4 viewports × dark/light", async ({
  page,
}, testInfo) => {
  test.setTimeout(300_000);
  for (const viewport of overlayViewportsFor(testInfo)) {
    for (const theme of OVERLAY_THEMES) {
      const at = `${viewport.name} ${theme}`;
      await page.goto("/practice?scenario=decision-fallback");
      await resizeAndTheme(page, viewport, theme);
      await expect(page.locator(TABLE), at).toBeVisible();
      const decision = page.locator(DECISION);
      await expect(decision, `${at}: decision`).toBeVisible();
      await expect(decision, `${at}: from hand`).toHaveAttribute("data-from-hand", "true");
      await expect(decision).not.toHaveAttribute("aria-modal", "true");
      const audit = await assertOverlay(page, {
        name: `Hand discard ${at}`,
        root: '[data-testid="decision"]',
        panel: '[data-testid="decision"]',
        dialog: '[data-testid="decision"]',
        actions: ["Confirm"],
        modal: false,
        requireDialogRole: false,
        allowBackground: [...LIVE_DECISION_BACKGROUND, '[data-area="field"]'],
      });
      await expectDecisionFieldState(page, { live: true, label: `Hand discard ${at}` });
      await expectDecisionChromeLive(page, `Hand discard ${at}`);
      await testInfo.attach(`hand-discard-${viewport.name}-${theme}.json`, {
        body: JSON.stringify(audit, null, 2),
        contentType: "application/json",
      });

      const hand = page.locator('[data-area="hand"] li');
      expect(await hand.count(), `${at}: hand cards`).toBeGreaterThan(0);
      const first = hand.first();
      const hit = await first.evaluate((element) => {
        const r = element.getBoundingClientRect();
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return top !== null && (top === element || element.contains(top));
      });
      expect(hit, `${at}: hand card hit-testable`).toBe(true);
      await first.click();
      await expect(page.getByTestId("objects-counter"), `${at}: chosen counter`).toHaveText(
        "1 of 1 chosen",
      );
      await expect(decision.getByRole("button", { name: "Confirm" }), at).toBeEnabled();
      await noScroll(page);
    }
  }
});

test("a choice of units on both sides folds to one row at the bottom and keeps every target tappable", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout");
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/practice?scenario=decision-choose-objects");
  await expect(page.locator(TABLE)).toBeVisible();
  const decision = page.locator(DECISION);
  await expect(decision).toHaveAttribute("data-layout", "objects");
  await expect(decision).not.toHaveAttribute("data-from-hand", "true");
  await expect(decision).toHaveAttribute("data-target-bar", "compact");
  await expect(decision).toHaveAttribute("role", "dialog");
  // #1309: targets on both sides shrink the bar to a single row at the bottom.
  const bar = (await decision.boundingBox())!;
  expect(bar.x).toBeGreaterThanOrEqual(-1);
  expect(bar.y + bar.height).toBeGreaterThanOrEqual(389);
  expect(bar.height).toBeLessThanOrEqual(52);
  expect(bar.x + bar.width).toBeLessThanOrEqual(844 - 44 + 1);
  const targets = page.locator(TABLE).locator("[data-pick-id]");
  expect(await targets.count()).toBe(4);
  for (const target of await targets.all()) {
    expect(
      await target.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        const barBox = document
          .querySelector<HTMLElement>('[data-testid="decision"]')!
          .getBoundingClientRect();
        return {
          hitSelf: hit !== null && (hit === el || el.contains(hit)),
          covered: r.bottom > barBox.top && r.top < barBox.bottom,
        };
      }),
      "board target uncovered in the compact bar",
    ).toEqual({ hitSelf: true, covered: false });
  }

  // A list the player opens may cover the table, but Hide list closes it in one tap.
  await decision.getByRole("button", { name: "List" }).tap();
  const hide = decision.getByRole("button", { name: "Hide list" });
  await expect(hide).toBeVisible();
  expect(
    await hide.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit !== null && (hit === el || el.contains(hit));
    }),
    "Hide list reachable in one tap",
  ).toBe(true);
  await hide.tap();
  await expect(decision.getByRole("button", { name: "List" })).toBeVisible();
  await expect(decision).toHaveAttribute("data-target-bar", "compact");

  await decision.getByRole("button", { name: "Minimize" }).tap();
  await expect(decision).toHaveAttribute("data-collapsed", "true");
  const pick = page.locator("button[data-pick]").first();
  const pickBox = (await pick.boundingBox())!;
  expect(
    await pick.evaluate(
      (el, point) => {
        const hit = document.elementFromPoint(point.x, point.y);
        return hit !== null && (hit === el || el.contains(hit));
      },
      { x: pickBox.x + pickBox.width / 2, y: pickBox.y + pickBox.height / 2 },
    ),
    "target clickable after minimize",
  ).toBe(true);
});

test("the result of a match against the bot is not covered by a bot toast", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout");
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/practice?seed=1&vs=bot&setup=auto");
  await expect(page.getByRole("heading", { name: "Your mulligan" })).toBeVisible();
  await page.getByRole("button", { name: "Keep hand" }).click();
  const start = page.getByRole("button", { name: "Start game" });
  const turn = page.locator("header").getByText(/^Turn \d/);
  await expect(start.or(turn)).toBeVisible();
  if (await start.isVisible()) await start.click();
  await expect(turn).toBeVisible();
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  const result = page.getByTestId("game-result");
  await expect(result).toBeVisible();
  await expect(page.getByTestId("log-toast")).toHaveCount(0);
  const title = result.getByRole("heading").first();
  const covered = await title.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit === null || !el.contains(hit);
  });
  expect(covered).toBe(false);
  await noScroll(page);
});
