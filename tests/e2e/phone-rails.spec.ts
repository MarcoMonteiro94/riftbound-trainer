import { expect, test, type Page } from "@playwright/test";
import { clickHeaderButton } from "./helpers";

// #504: phone rails. Portrait phones drop the app header for a 4-icon column at the top right
// (turn/Menu, Log, Help, Setup) and a bottom rail of grouped 44px pills; a landscape phone keeps
// one 44px rail at the right edge with the turn, Log, Help and Setup (End Turn sits in the action
// column left of it since #580, see landscape-board.spec.ts).
const TABLE = '[data-testid="match-table"]';

type Box = { x: number; y: number; width: number; height: number };

async function rect(page: Page, selector: string): Promise<Box> {
  return page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    });
}

async function rectOf(locator: ReturnType<Page["locator"]>): Promise<Box> {
  return locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
}

async function hits(locator: ReturnType<Page["locator"]>): Promise<boolean> {
  return locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return top !== null && el.contains(top);
  });
}

function inside(box: Box, width: number, height: number): boolean {
  return (
    box.x >= -0.5 &&
    box.y >= -0.5 &&
    box.x + box.width <= width + 0.5 &&
    box.y + box.height <= height + 0.5
  );
}

const STATES = ["start", "combat", "decision", "hand", "target", "chain", "over"] as const;
type State = (typeof STATES)[number];

async function enter(page: Page, state: State): Promise<void> {
  const query: Record<State, string> = {
    start: "seed=1&vs=hotseat",
    combat: "scenario=showdown",
    decision: "scenario=decision-yes-no",
    hand: "scenario=incinerate",
    target: "scenario=incinerate",
    chain: "scenario=spell-on-chain",
    over: "scenario=occupied-battlefield",
  };
  await page.goto(`/practice?${query[state]}`);
  await expect(page.locator(TABLE)).toBeVisible();
  if (state === "hand" || state === "target") {
    await page
      .getByRole("button", { name: /^Select Incinerate/ })
      .first()
      .click();
  }
  if (state === "target") {
    await page.getByRole("button", { name: /^Confirm play$/ }).click();
  }
  if (state === "over") {
    await clickHeaderButton(page, "Concede");
    await page.getByRole("button", { name: "Concede game" }).click();
    await expect(page.getByTestId("game-result")).toBeVisible();
  }
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
]) {
  test(`portrait ${viewport.width}x${viewport.height}: no header, an icon column and grouped pills`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "phone layout");
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=incinerate");
    await expect(page.locator(TABLE)).toBeVisible();

    // No app header bar: the header shrinks to the column's top cell (turn chip over Menu).
    const header = await rect(page, '[data-testid="match-header"]');
    expect(header.width).toBeLessThanOrEqual(46);
    expect(header.height).toBeLessThanOrEqual(44);
    expect(viewport.width - (header.x + header.width)).toBeLessThanOrEqual(6);
    expect(header.y).toBeLessThanOrEqual(8);
    const menu = page.getByTestId("match-menu-toggle");
    await expect(menu).toBeVisible();
    await expect(menu).toHaveAccessibleName("Menu");
    await expect(
      page.locator('[data-testid="match-header"] h1, [data-testid="match-header"] h2').first(),
    ).toBeHidden();

    // The column: Menu, Log, Help, Setup, top to bottom, flush right, each >= 44px.
    const cells = [
      menu,
      page.getByRole("button", { name: "Board log" }),
      page.getByRole("button", { name: "Board help" }),
      page.getByRole("button", { name: "Board setup" }),
    ];
    let previousBottom = -Infinity;
    let left = NaN;
    for (const cell of cells) {
      await expect(cell).toBeVisible();
      const box = await rectOf(cell);
      expect(await hits(cell), "nothing covers the icon").toBe(true);
      expect(box.width, "icon width").toBeGreaterThanOrEqual(44);
      expect(box.height, "icon height").toBeGreaterThanOrEqual(44);
      expect(box.y, "stacked top to bottom").toBeGreaterThanOrEqual(previousBottom - 0.5);
      if (Number.isNaN(left)) left = box.x;
      expect(Math.abs(box.x - left), "one column").toBeLessThanOrEqual(1);
      expect(viewport.width - (box.x + box.width), "flush right").toBeLessThanOrEqual(6);
      previousBottom = box.y + box.height;
    }
    expect(previousBottom, "the column stays at the top").toBeLessThan(viewport.height * 0.3);

    // The bottom rail: pills in groups, Turn actions then Tools, 44px tall.
    const rail = page.getByTestId("board-rail");
    const railBox = await rectOf(rail);
    expect(railBox.y + railBox.height).toBeLessThanOrEqual(viewport.height + 0.5);
    expect(railBox.y + railBox.height).toBeGreaterThanOrEqual(viewport.height - 4);
    const turnActions = rail.getByRole("group", { name: "Turn actions" });
    const tools = rail.getByRole("group", { name: "Tools" });
    const turnBox = await rectOf(turnActions);
    const toolsBox = await rectOf(tools);
    for (const box of [turnBox, toolsBox]) {
      expect(Math.abs(box.height - 44), "pill group height").toBeLessThanOrEqual(1);
    }
    expect(toolsBox.x, "turn actions | tools").toBeGreaterThanOrEqual(turnBox.x + turnBox.width);
    for (const name of ["Board undo", "Board redo"]) {
      const box = await rectOf(turnActions.getByRole("button", { name }));
      expect(box.height, name).toBeGreaterThanOrEqual(44);
      expect(box.width, name).toBeGreaterThanOrEqual(44);
    }
    const leave = await rectOf(tools.getByTestId("board-leave"));
    expect(await hits(tools.getByTestId("board-leave"))).toBe(true);
    expect(leave.height).toBeGreaterThanOrEqual(44);

    // The column opens what it names.
    await page.getByRole("button", { name: "Board log" }).click();
    await expect(page.getByRole("button", { name: "Board log" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await page.getByRole("button", { name: "Board log" }).click();
    await page.getByRole("button", { name: "Board setup" }).click();
    // #1041: Setup is a modal sheet; the icon column is inert behind it.
    await expect(page.getByRole("dialog", { name: "Setup" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Close setup" })).toBeVisible();
    expect(
      await page
        .locator('[data-testid="board-icons"]')
        .evaluate((element) => element.hasAttribute("inert")),
    ).toBe(true);
    await page.getByRole("button", { name: "Close setup" }).click();
    await expect(page.getByRole("dialog", { name: "Setup" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Board setup" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });
}

test("portrait 390x844: the battlefield card is 83x60", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator(TABLE)).toBeVisible();
  const card = await rect(page, '[data-area="battlefield"] [data-bf-art]');
  expect(Math.abs(card.width - 83)).toBeLessThanOrEqual(2);
  expect(Math.abs(card.height - 60)).toBeLessThanOrEqual(2);
});

test("landscape 844x390: one 44px rail holds the turn, Log, Help and Setup", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout");
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator(TABLE)).toBeVisible();

  const rail = await rect(page, '[data-testid="board-rail"]');
  expect(Math.abs(rail.width - 44)).toBeLessThanOrEqual(1);
  expect(844 - (rail.x + rail.width)).toBeLessThanOrEqual(1);

  const controls = [
    page.getByTestId("match-menu-toggle"),
    page.getByRole("button", { name: "Board log" }),
    page.getByRole("button", { name: "Board help" }),
    page.getByRole("button", { name: "Board setup" }),
  ];
  let previousBottom = -Infinity;
  for (const control of controls) {
    await expect(control).toBeVisible();
    const box = await rectOf(control);
    expect(await hits(control), "nothing covers the control").toBe(true);
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x, "in the rail").toBeGreaterThanOrEqual(rail.x - 1);
    expect(box.x + box.width, "in the rail").toBeLessThanOrEqual(844.5);
    expect(box.y, "top to bottom").toBeGreaterThanOrEqual(previousBottom - 0.5);
    expect(inside(box, 844, 390), "inside the viewport").toBe(true);
    previousBottom = box.y + box.height;
  }
  // The turn chip rides on the Menu cell.
  const chip = await page
    .getByTestId("match-header")
    .evaluate((el) => getComputedStyle(el.querySelector("[data-short]")!, "::after").content);
  expect(chip).toMatch(/T\d+|Ready|Mull\.|Over/);

  // No control lies outside the viewport.
  const outside = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("button, a[href], summary"))
      .filter((el) => el.checkVisibility() && !el.closest('[aria-hidden="true"]'))
      .map((el) => ({
        name: el.getAttribute("aria-label") ?? el.textContent ?? "",
        r: el.getBoundingClientRect(),
      }))
      .filter(
        ({ r }) =>
          r.width > 0 &&
          (r.x < -0.5 || r.y < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5),
      )
      .map(({ name }) => name),
  );
  expect(outside).toEqual([]);
});

test("no page scroll in five viewports and seven states", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "all viewports run in one pass");
  test.setTimeout(180_000);
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
    { width: 390, height: 844 },
    { width: 360, height: 740 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(viewport);
    for (const state of STATES) {
      await enter(page, state);
      const label = `${viewport.width}x${viewport.height} ${state}`;
      const metrics = await page.evaluate(() => ({
        sh: document.scrollingElement!.scrollHeight,
        sw: document.scrollingElement!.scrollWidth,
        ih: window.innerHeight,
        iw: window.innerWidth,
      }));
      expect(metrics.sh, `${label}: vertical scroll`).toBe(metrics.ih);
      expect(metrics.sw, `${label}: horizontal scroll`).toBe(metrics.iw);
    }
  }
});
