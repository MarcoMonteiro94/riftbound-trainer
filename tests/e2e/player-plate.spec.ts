import { expect, test, type Page } from "@playwright/test";
import { waitForBoard } from "./helpers";

// #509: each side has a player plate (name and, when there is one, the clock) at the
// outer corner of the board instead of the vertical "YOU" / "OPPONENT" tags. The turn
// player's plate is lit; on phones the plate is compact and overlaps no zone.
const TABLE = '[data-testid="match-table"]';
const LONG_NAME = "Maria Fernanda Albuquerq"; // 24 characters

async function open(page: Page, width: number, height: number, url: string) {
  await page.setViewportSize({ width, height });
  await page.goto(url);
  await expect(page.getByTestId("player-plate-you")).toBeVisible();
  await waitForBoard(page);
}

function box(page: Page, testId: string) {
  return page.getByTestId(testId).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width };
  });
}

/** Plates that overlap another zone, button, card or track, or leave the screen. */
function plateProblems(page: Page) {
  return page.evaluate(() => {
    const problems: string[] = [];
    for (const side of ["you", "opponent"]) {
      const plate = document.querySelector<HTMLElement>(`[data-testid="player-plate-${side}"]`)!;
      const p = plate.getBoundingClientRect();
      const others = document.querySelectorAll<HTMLElement>(
        '[data-area], section, button, [role="img"], h3, p, [data-testid^="score-track"]',
      );
      for (const el of others) {
        if (el.contains(plate) || plate.contains(el)) continue;
        // The landscape panel is a full-board overlay that only places its children.
        if (el.dataset.area === "panel") continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const style = getComputedStyle(el);
        if (style.visibility === "hidden" || style.display === "none") continue;
        const x = Math.min(p.right, r.right) - Math.max(p.left, r.left);
        const y = Math.min(p.bottom, r.bottom) - Math.max(p.top, r.top);
        if (x > 1 && y > 1) {
          problems.push(
            `${side} × ${el.dataset.area ?? el.dataset.testid ?? el.getAttribute("aria-label") ?? el.tagName}`,
          );
        }
      }
      if (p.left < 0 || p.top < 0 || p.right > innerWidth || p.bottom > innerHeight) {
        problems.push(`${side} off screen`);
      }
    }
    const scrolling = document.scrollingElement!;
    if (scrolling.scrollHeight > innerHeight) problems.push("scrolls vertically");
    if (scrolling.scrollWidth > innerWidth) problems.push("scrolls sideways");
    return problems;
  });
}

test("desktop: a 128x72 plate per side at the outer corners, the turn player's lit", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop layout");
  await open(page, 1440, 900, "/practice?scenario=incinerate&vs=bot");
  const you = page.getByTestId("player-plate-you");
  const opponent = page.getByTestId("player-plate-opponent");
  await expect(you).toHaveText("You");
  await expect(opponent).toHaveText("Bot · Normal");
  await expect(you).toHaveAttribute("data-active", "true");
  await expect(opponent).toHaveAttribute("data-active", "false");

  const youBox = await you.boundingBox();
  expect(Math.round(youBox!.width)).toBe(128);
  expect(Math.round(youBox!.height)).toBe(72);

  // Yours sits under your track at the bottom-left; the opponent's over its track, top-right.
  const [plateYou, trackYou, plateOpp, trackOpp] = await Promise.all([
    box(page, "player-plate-you"),
    box(page, "score-track-you"),
    box(page, "player-plate-opponent"),
    box(page, "score-track-opponent"),
  ]);
  expect(plateYou.top).toBeGreaterThanOrEqual(trackYou.bottom);
  expect(plateYou.left).toBeLessThan(40);
  expect(plateOpp.bottom).toBeLessThanOrEqual(trackOpp.top);
  expect(plateOpp.top).toBeLessThan(120);

  const borders = await Promise.all(
    [you, opponent].map((plate) => plate.evaluate((el) => getComputedStyle(el).borderTopColor)),
  );
  expect(borders[0]).not.toBe(borders[1]);

  // No vertical side tags are left on the board.
  const vertical = await page
    .locator(TABLE)
    .evaluate(
      (root) =>
        [...root.querySelectorAll("*")].filter((el) =>
          getComputedStyle(el).writingMode.startsWith("vertical"),
        ).length,
    );
  expect(vertical).toBe(0);
  expect(await plateProblems(page)).toEqual([]);
});

test("1280x720: the slim plate keeps the opponent's track clear of End Turn", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop layout");
  await open(page, 1280, 720, "/practice?scenario=incinerate&vs=bot");
  const endTurn = await page.getByRole("button", { name: "End Turn" }).boundingBox();
  const [plate, track] = await Promise.all([
    box(page, "player-plate-opponent"),
    box(page, "score-track-opponent"),
  ]);
  expect(plate.bottom).toBeLessThanOrEqual(track.top);
  expect(track.bottom).toBeLessThanOrEqual(endTurn!.y);
  expect(await plateProblems(page)).toEqual([]);
});

test("the plate follows the turn: the opponent's is lit on its turn", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop layout");
  // A static table: in practice hot-seat the viewer follows the turn and the bot plays at once.
  await open(page, 1440, 900, "/dev/table?scenario=opponent-turn");
  await expect(page.getByTestId("player-plate-opponent")).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("player-plate-you")).toHaveAttribute("data-active", "false");
});

test("a 24-character name ends in an ellipsis and the plate keeps its size, with the clock", async ({
  page,
}) => {
  const phone = test.info().project.name === "mobile";
  const [width, height] = phone ? [390, 844] : [1440, 900];
  const query = new URLSearchParams({
    scenario: "main-phase",
    opponent: LONG_NAME,
    you: LONG_NAME,
    clock: "6:20",
  });
  await page.setViewportSize({ width, height });
  await page.goto(`/dev/table?${query}`);
  const plate = page.getByTestId("player-plate-opponent");
  await expect(plate).toHaveAttribute("aria-label", new RegExp(LONG_NAME));
  const name = await plate
    .locator("span")
    .first()
    .evaluate((el) => ({
      overflow: getComputedStyle(el).textOverflow,
      clipped: el.scrollWidth > el.clientWidth,
    }));
  expect(name).toEqual({ overflow: "ellipsis", clipped: true });
  const plateBox = await plate.boundingBox();
  expect(Math.round(plateBox!.width)).toBe(phone ? 84 : 128);
  if (!phone) await expect(plate.getByTestId("player-clock")).toHaveText("6:20");
});

for (const [width, height] of [
  [390, 844],
  [360, 740],
] as const) {
  test(`${width}x${height}: a compact plate beside each track row, overlapping nothing`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "phone layout");
    await open(page, width, height, "/practice?scenario=incinerate");
    for (const side of ["you", "opponent"] as const) {
      const plate = await page.getByTestId(`player-plate-${side}`).boundingBox();
      expect(plate!.height).toBeLessThanOrEqual(32);
    }
    expect(await plateProblems(page)).toEqual([]);
  });
}

test("844x390: compact plates in the right column, overlapping nothing", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewport pass");
  for (const scenario of ["incinerate", "spell-on-chain"]) {
    await open(page, 844, 390, `/practice?scenario=${scenario}`);
    for (const side of ["you", "opponent"] as const) {
      const plate = await page.getByTestId(`player-plate-${side}`).boundingBox();
      expect(plate!.height, scenario).toBeLessThanOrEqual(24);
    }
    // The opponent's plate sits just under its track.
    const [plate, track] = await Promise.all([
      box(page, "player-plate-opponent"),
      box(page, "score-track-opponent"),
    ]);
    expect(plate.top - track.bottom, scenario).toBeGreaterThanOrEqual(0);
    expect(plate.top - track.bottom, scenario).toBeLessThanOrEqual(12);
    expect(await plateProblems(page), scenario).toEqual([]);
  }
  // The decision sheet covers the bottom of the board, your plate included.
  await open(page, 844, 390, "/practice?scenario=screenshot-decision");
  await expect(page.getByRole("button", { name: "Yes" })).toBeVisible();
  await expect
    .poll(() =>
      page.getByTestId("player-plate-you").evaluate((plate) => {
        const r = plate.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !plate.contains(top);
      }),
    )
    .toBe(true);
});
