import { expect, test, type Page } from "@playwright/test";
import { clickHeaderButton } from "./helpers";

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

    // The bar sits at the top, clear of the 44px rail; the hand under it is whole.
    const bar = (await decision.boundingBox())!;
    expect(bar.y, label).toBe(0);
    expect(bar.x + bar.width, label).toBeLessThanOrEqual(viewport.width - 44);
    const cards = await handCards(page);
    expect(cards.length, label).toBeGreaterThan(0);
    for (const card of cards) {
      expect(card.top, label).toBeGreaterThan(bar.y + bar.height);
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

test("a choice of units on the table keeps its bar at the bottom", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout");
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/practice?scenario=decision-choose-objects");
  await expect(page.locator(TABLE)).toBeVisible();
  const decision = page.locator(DECISION);
  await expect(decision).toHaveAttribute("data-layout", "objects");
  await expect(decision).not.toHaveAttribute("data-from-hand", "true");
  const bar = (await decision.boundingBox())!;
  expect(Math.round(bar.y + bar.height)).toBe(390);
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
