import { expect, test, type Page } from "@playwright/test";
import { useClassicMainButton } from "./helpers";
import { clickHeaderButton } from "./helpers";

test.beforeEach(async ({ page }) => {
  await useClassicMainButton(page);
});

// #503 (audit G7, G8, G18, G19): no app header on desktop. The side panel opens
// with the turn and a bar in the active player's colour, a row of icon controls
// and the turn log, which scrolls inside the panel. The active half of the table
// is tinted and labelled with the phase; End Turn keeps its size, with Switch seat
// above it in hot-seat. Nothing scrolls in any viewport or state.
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
const TEAL = "rgb(69, 191, 174)";
const GOLD = "rgb(214, 164, 70)";

async function open(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator(TABLE)).toBeVisible();
  // Let the entry animations settle before measuring.
  await page.waitForTimeout(250);
}

test("desktop: the header is the head of the side panel and the table starts at the top", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
  ]) {
    const label = `${viewport.width}x${viewport.height}`;
    await page.setViewportSize(viewport);
    await open(page, "/practice?scenario=occupied-battlefield");

    // No app header row: the board and the panel start at the top of the viewport.
    const field = (await page.locator('[data-area="field"]').boundingBox())!;
    const panel = (await page.locator('[data-area="panel"]').boundingBox())!;
    expect(field.y, label).toBeLessThanOrEqual(6);
    expect(panel.y, label).toBeLessThanOrEqual(6);
    expect(Math.round(panel.width), label).toBe(248);

    // The header sits inside the panel's top.
    const header = page.getByTestId("match-header");
    const head = (await header.boundingBox())!;
    expect(head.x, label).toBeGreaterThanOrEqual(panel.x - 1);
    expect(head.x + head.width, label).toBeLessThanOrEqual(panel.x + panel.width + 1);
    expect(head.y, label).toBeLessThanOrEqual(panel.y + 2);
    expect(head.height, label).toBeLessThan(170);

    // Turn N, the phase, and a teal bar on our turn.
    const turn = page.getByTestId("turn-block");
    await expect(turn, label).toBeVisible();
    await expect(turn, label).toHaveAttribute("data-title", "Turn 3");
    await expect(turn, label).toHaveAttribute("data-detail", "Your turn · Main phase");
    const bar = turn.locator("span").first();
    await expect(bar, label).toHaveCSS("background-color", TEAL);
    const barBox = (await bar.boundingBox())!;
    expect(barBox.height, label).toBeGreaterThan(barBox.width * 4);

    // A row of icon controls, each named, under the turn block.
    const names = [/^Undo/, /^History/, /^Redo/, /^Help$/, /^Setup$/, /^Concede$/];
    const boxes = [];
    for (const name of names) {
      const button = header.getByRole("button", { name });
      await expect(button, `${label} ${name}`).toBeVisible();
      boxes.push((await button.boundingBox())!);
    }
    const top = boxes[0]!.y;
    for (const box of boxes) {
      expect(Math.abs(box.y - top), label).toBeLessThan(3);
      expect(box.y, label).toBeGreaterThan(barBox.y + barBox.height);
    }
    // The Log toggle is the panel itself on desktop.
    await expect(header.getByRole("button", { name: "Log", exact: true }), label).toBeHidden();

    // The log is below the controls, grouped by turn, one line per event with an icon.
    const log = page.getByTestId("log-section");
    await expect(log, label).toBeVisible();
    const logBox = (await log.boundingBox())!;
    expect(logBox.y, label).toBeGreaterThan(top);
    expect(logBox.y + logBox.height, label).toBeLessThanOrEqual(panel.y + panel.height + 1);
    await expect(log.getByRole("heading", { name: /^Turn 3 · / }), label).toBeVisible();
    const line = log.locator("[data-kind]").first();
    await expect(line.locator("svg[data-icon]"), label).toHaveCount(1);
  }
});

test("desktop: the log scrolls inside the panel, never the page", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop panel");
  await page.setViewportSize({ width: 1280, height: 720 });
  await open(page, "/practice?scenario=occupied-battlefield");
  const log = page.getByTestId("log-section");
  const showEarlier = log.getByRole("button", { name: "Show earlier turns" });
  if (await showEarlier.isVisible()) await showEarlier.click();
  const scroller = log.getByTestId("turn-log");
  const metrics = await scroller.evaluate((el) => ({
    overflow: getComputedStyle(el).overflowY,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  expect(["auto", "scroll"]).toContain(metrics.overflow);
  expect(metrics.clientHeight).toBeGreaterThan(60);
  const page_ = await page.evaluate(() => ({
    sh: document.scrollingElement!.scrollHeight,
    ih: window.innerHeight,
  }));
  expect(page_.sh).toBe(page_.ih);
});

test("desktop: tint, phase label and bar follow the turn; Switch seat sits over End Turn", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop action column");
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/practice?scenario=occupied-battlefield");

  const field = page.locator('[data-area="field"]');
  await expect(field).toHaveAttribute("data-turn", "self");
  const tint = await field.evaluate((el) => getComputedStyle(el, "::before").backgroundImage);
  expect(tint).toContain("gradient");
  const phase = page.getByTestId("phase-label");
  await expect(phase).toBeVisible();
  await expect(phase).toContainText(/main phase/i);
  await expect(phase).toHaveAttribute("data-turn", "self");

  // End Turn keeps the advance colour at 127x54; Switch seat (127x39) sits just above.
  const endTurn = page.getByRole("button", { name: "End Turn" });
  const end = (await endTurn.boundingBox())!;
  expect(Math.round(end.width)).toBe(127);
  expect(Math.round(end.height)).toBe(54);
  const switchSeat = page.getByTestId("switch-seat");
  const sw = (await switchSeat.boundingBox())!;
  expect(Math.round(sw.width)).toBe(127);
  expect(Math.round(sw.height)).toBe(39);
  expect(sw.y + sw.height).toBeLessThanOrEqual(end.y);
  expect(end.y - (sw.y + sw.height)).toBeLessThan(10);
  expect(Math.abs(sw.x - end.x)).toBeLessThan(1);
  const ph = (await phase.boundingBox())!;
  expect(ph.y).toBeGreaterThanOrEqual(end.y + end.height);

  // Switch seat hands the table to the other player.
  await expect(page.getByTestId("active-seat")).toHaveText("Player 1");
  await switchSeat.click();
  await expect(page.getByTestId("active-seat")).toHaveText("Player 2");
  await expect(field).toHaveAttribute("data-turn", "other");
  await expect(page.getByTestId("turn-block")).toHaveAttribute("data-detail", /^Opponent's turn/);
  await expect(page.getByTestId("turn-block").locator("span").first()).toHaveCSS(
    "background-color",
    GOLD,
  );
  await expect(phase).toHaveAttribute("data-turn", "other");
  await switchSeat.click();
  await expect(field).toHaveAttribute("data-turn", "self");

  // Ending the turn moves the turn on; in hot-seat the table follows the new player.
  await endTurn.click();
  await expect(page.getByTestId("turn-block")).toHaveAttribute("data-title", "Turn 3");
  await expect(page.getByTestId("active-seat")).toHaveText("Player 2");
  await expect(field).toHaveAttribute("data-turn", "self");

  // Against the bot, its turn tints its half and turns the bar gold.
  await open(page, "/practice?scenario=opponent-turn&vs=bot&level=mestre");
  await expect(page.getByTestId("match-header")).toHaveAttribute("data-turn", "other");
  await expect(field).toHaveAttribute("data-turn", "other");
  await expect(page.getByTestId("switch-seat")).toHaveCount(0);
});

test("concede still asks first, and the confirmation does not move the board", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
  ]) {
    await page.setViewportSize(viewport);
    await open(page, "/practice?scenario=occupied-battlefield");
    const field = page.locator('[data-area="field"]');
    const before = (await field.boundingBox())!;
    await clickHeaderButton(page, "Concede");
    const confirm = page.getByRole("dialog", { name: "Confirm concede" });
    await expect(confirm).toBeVisible();
    const after = (await field.boundingBox())!;
    expect(after.y).toBe(before.y);
    expect(after.height).toBe(before.height);
    const box = (await confirm.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    await page.getByRole("button", { name: "Keep playing" }).click();
    await expect(confirm).toBeHidden();
    await expect(page.getByTestId("game-result")).toHaveCount(0);
  }
});

test("the game-over chip and popover keep working without the header", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop panel");
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/practice?scenario=occupied-battlefield");
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  await expect(page.getByTestId("game-result")).toBeVisible();
  await expect(page.getByTestId("turn-block")).toHaveAttribute("data-title", "Game over");
  await page.getByRole("button", { name: "View board" }).click();
  const chip = page.getByTestId("game-result-chip");
  await expect(chip).toBeVisible();
  // The log stays in the panel after the game.
  await expect(page.getByTestId("log-section")).toBeVisible();
  await chip.click();
  await expect(page.getByTestId("game-result")).toBeVisible();
});

type State = "start" | "combat" | "decision" | "hand" | "target" | "chain" | "over";

async function enter(page: Page, state: State) {
  switch (state) {
    case "start":
      await open(page, "/practice?seed=1&vs=hotseat");
      return;
    case "combat":
      await open(page, "/practice?scenario=showdown");
      return;
    case "decision":
      await open(page, "/practice?scenario=decision-yes-no");
      return;
    case "hand":
      await open(page, "/practice?scenario=incinerate");
      await page.getByRole("button", { name: /^Select Incinerate/ }).click();
      return;
    case "target":
      await open(page, "/practice?scenario=incinerate");
      await page.getByRole("button", { name: /^Select Incinerate/ }).click();
      await page.getByRole("button", { name: "Confirm play" }).click();
      await expect(page.getByTestId("target-toast")).toBeVisible();
      return;
    case "chain":
      await open(page, "/practice?scenario=spell-on-chain");
      return;
    case "over":
      await open(page, "/practice?scenario=occupied-battlefield");
      await clickHeaderButton(page, "Concede");
      await page.getByRole("button", { name: "Concede game" }).click();
      await expect(page.getByTestId("game-result")).toBeVisible();
      return;
  }
}

test("no page scroll in 5 viewports and every state", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "all viewports run in one pass");
  test.setTimeout(180_000);
  const states: State[] = ["start", "combat", "decision", "hand", "target", "chain", "over"];
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
    { width: 390, height: 844 },
    { width: 360, height: 740 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(viewport);
    for (const state of states) {
      await enter(page, state);
      const label = `${viewport.width}x${viewport.height} ${state}`;
      const m = await page.evaluate(() => ({
        sh: document.scrollingElement!.scrollHeight,
        sw: document.scrollingElement!.scrollWidth,
        ih: window.innerHeight,
        iw: window.innerWidth,
      }));
      expect(m.sh, label).toBe(m.ih);
      expect(m.sw, label).toBe(m.iw);
    }
  }
});

test("phones keep the compact header; the mulligan leaves its name to the overlay", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page, "/practice?seed=1&vs=hotseat");
  await expect(page.getByRole("heading", { name: /mulligan/i })).toBeVisible();
  const header = page.getByTestId("match-header");
  await expect(header).toHaveAttribute("data-phase", "mulligan");
  await expect(page.getByTestId("turn-block")).toBeHidden();
  await expect(header.locator("p[aria-live]")).toHaveCSS("visibility", "hidden");
  // #504: the header is the Menu cell at the top of the icon column.
  const box = (await header.boundingBox())!;
  expect(box.y).toBeLessThanOrEqual(8);
  expect(box.height).toBeLessThanOrEqual(52);
});
