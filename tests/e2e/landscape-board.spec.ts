import { expect, test, type Locator, type Page } from "@playwright/test";
import { useClassicMainButton } from "./helpers";

test.beforeEach(async ({ page }) => {
  await useClassicMainButton(page);
});

// #580: the landscape phone board has no header band, the battlefields take the height the
// player bands leave, and End Turn is the dark glass button of the action column right of the
// battlefields (92x44 here, 127x54 at 1440), with Switch seat above it (spec §2, §3.5, §11.22).
const TABLE = '[data-testid="match-table"]';

type Box = { x: number; y: number; width: number; height: number };

async function box(locator: Locator): Promise<Box> {
  return locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
}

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

async function isGlass(action: Locator): Promise<void> {
  const style = await action.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { bg: cs.backgroundColor, radius: cs.borderRadius };
  });
  expect(style.radius).toBe("3px");
  // Dark and translucent, not the green of the moves on a battlefield.
  const channels = style.bg.match(/[\d.]+/g)!.map(Number);
  const scaled = style.bg.startsWith("color(")
    ? channels.map((v, i) => (i < 3 ? v * 255 : v))
    : channels;
  expect(Math.max(...scaled.slice(0, 3)), style.bg).toBeLessThan(60);
  expect(scaled[3] ?? 1, style.bg).toBeLessThan(1);
}

test("landscape 844x390: tall battlefields, End Turn glass in the column, hand clear of the runes", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout");
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator(TABLE)).toBeVisible();

  // No header band above the board.
  const field = await box(page.locator('[data-area="field"]').first());
  expect(field.y).toBeLessThanOrEqual(0.5);

  // The battlefields fill the middle row: no empty band above or below them.
  const opponent = await box(page.locator('[data-area="opponent"]'));
  const you = await box(page.locator('[data-area="you"]'));
  const bfs = await box(page.locator('[data-area="battlefields"]'));
  expect(bfs.height).toBeGreaterThanOrEqual(140);
  expect(bfs.y - (opponent.y + opponent.height)).toBeLessThanOrEqual(4);
  expect(you.y - (bfs.y + bfs.height)).toBeLessThanOrEqual(4);
  const art = await box(page.locator('[data-area="battlefield"] [data-bf-art]').first());
  expect(Math.abs(art.width - 83)).toBeLessThanOrEqual(2);
  expect(Math.abs(art.height - 60)).toBeLessThanOrEqual(2);

  // End Turn: 92x44, right of the battlefields and left of the rail, Switch seat above it.
  const action = page.getByTestId("chain-action");
  await expect(action).toHaveAttribute("data-kind", "endTurn");
  const end = await box(action);
  const rail = await box(page.getByTestId("board-rail"));
  expect(Math.abs(end.width - 92)).toBeLessThanOrEqual(1);
  expect(Math.abs(end.height - 44)).toBeLessThanOrEqual(1);
  expect(end.x).toBeGreaterThanOrEqual(bfs.x + bfs.width);
  expect(end.x + end.width).toBeLessThanOrEqual(rail.x);
  expect(end.y).toBeGreaterThan(bfs.y);
  expect(end.y + end.height).toBeLessThan(bfs.y + bfs.height);
  await isGlass(action);

  const switchSeat = page.getByTestId("switch-seat");
  await expect(switchSeat).toBeVisible();
  const sw = await box(switchSeat);
  expect(Math.abs(sw.width - 92)).toBeLessThanOrEqual(1);
  expect(sw.height).toBeGreaterThanOrEqual(44);
  expect(sw.y + sw.height).toBeLessThanOrEqual(end.y + 0.5);

  // The hand keeps a strip of its own under your runes.
  const hand = await box(page.locator('[data-area="you"] [data-area="hand"]'));
  const rows = await page
    .locator('[data-area="you"]')
    .evaluate((el) => [...el.children].map((c) => c.getBoundingClientRect().bottom));
  const above = Math.max(...rows.filter((bottom) => bottom <= hand.y + 0.5));
  expect(hand.y - above).toBeGreaterThanOrEqual(4);

  await noScroll(page);

  // End Turn ends the turn from the column.
  await action.click();
  await expect(action).not.toHaveAttribute("data-kind", "endTurn");
});

test("landscape 844x390: the chain card sits under the turn column, above your plate", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout");
  await page.setViewportSize({ width: 844, height: 390 });
  for (const scenario of ["spell-on-chain", "showdown"]) {
    await page.goto(`/practice?scenario=${scenario}`);
    await expect(page.locator(TABLE)).toBeVisible();
    const docks = page.getByTestId("chain-dock");
    const column = await box(docks.first());
    const moved = page.locator('[data-testid="chain-action"]:not([data-place="column"])');
    await expect(moved).toBeVisible();
    const button = await box(moved);
    expect(button.y, scenario).toBeGreaterThanOrEqual(column.y + column.height);
    const plates = page.locator('[class*="plateSlot"]');
    const plate = await box(plates.last());
    expect(button.y + button.height, scenario).toBeLessThanOrEqual(plate.y);
    await noScroll(page);
  }
});

test("desktop 1440x900: End Turn is the 127x54 glass button right of the battlefields", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop layout");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator(TABLE)).toBeVisible();
  const action = page.getByTestId("chain-action");
  await expect(action).toHaveAttribute("data-kind", "endTurn");
  const end = await box(action);
  expect(Math.abs(end.width - 127)).toBeLessThanOrEqual(1);
  expect(Math.abs(end.height - 54)).toBeLessThanOrEqual(1);
  const bfs = await box(page.locator('[data-area="battlefields"]'));
  expect(end.x).toBeGreaterThanOrEqual(bfs.x + bfs.width);
  await isGlass(action);
  await noScroll(page);
});

test("portrait 390x844: End Turn glass, no scroll", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator(TABLE)).toBeVisible();
  await isGlass(page.getByTestId("chain-action"));
  await noScroll(page);
});
