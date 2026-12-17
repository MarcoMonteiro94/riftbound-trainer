import { expect, test, type Locator, type Page } from "@playwright/test";

// #581: the portrait vertical budget. End Turn leaves its own row for the start of your track
// (your plate above it) and the chain card floats over the track, so the battlefields take the
// freed height. Each band has two rows: runes beside the Base, drawn as a zone, then the Rune
// Deck, Legend, Champion and piles; the opponent's band mirrors it, the Base row by the track.
const TABLE = '[data-testid="match-table"]';

type Box = { x: number; y: number; width: number; height: number };

async function box(locator: Locator): Promise<Box> {
  return locator.first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
}

const bottom = (b: Box) => b.y + b.height;
const right = (b: Box) => b.x + b.width;
const middle = (b: Box) => b.y + b.height / 2;

function overlaps(a: Box, b: Box): boolean {
  return (
    a.x < right(b) - 0.5 && b.x < right(a) - 0.5 && a.y < bottom(b) - 0.5 && b.y < bottom(a) - 0.5
  );
}

async function noScroll(page: Page): Promise<void> {
  const scroll = await page.evaluate(() => ({
    height: document.documentElement.scrollHeight,
    width: document.documentElement.scrollWidth,
    innerHeight: window.innerHeight,
    innerWidth: window.innerWidth,
  }));
  expect(scroll.height, "no vertical scroll").toBeLessThanOrEqual(scroll.innerHeight);
  expect(scroll.width, "no horizontal scroll").toBeLessThanOrEqual(scroll.innerWidth);
}

const VIEWPORTS = [
  // Before #581 the battlefields were 155px at 390x844 and 127px at 360x740.
  { width: 390, height: 844, battlefields: 200 },
  { width: 360, height: 740, battlefields: 160 },
];

const STATES = {
  start: "seed=1&vs=hotseat",
  hand: "scenario=incinerate",
  chain: "scenario=spell-on-chain",
  combat: "scenario=showdown",
  decision: "scenario=decision-yes-no",
  full: "scenario=occupied-battlefield",
} as const;

for (const viewport of VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`;

  test(`portrait ${size}: End Turn starts your track and the battlefields take the height`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "phone layout");
    await page.setViewportSize(viewport);
    await page.goto(`/practice?${STATES.hand}`);
    await expect(page.locator(TABLE)).toBeVisible();
    await noScroll(page);

    const battlefields = await box(page.locator('[aria-label="Battlefields"]'));
    expect(battlefields.height, "battlefield height").toBeGreaterThanOrEqual(viewport.battlefields);

    // End Turn sits left of your track, on its line; your plate sits above End Turn.
    const endTurn = await box(page.getByTestId("chain-action"));
    const track = await box(page.getByTestId("score-track-you"));
    const plate = await box(page.getByTestId("player-plate-you"));
    expect(endTurn.height, "End Turn is a touch target").toBeGreaterThanOrEqual(44);
    expect(right(endTurn), "End Turn left of the track").toBeLessThanOrEqual(track.x + 0.5);
    expect(Math.abs(middle(endTurn) - middle(track)), "one line").toBeLessThanOrEqual(4);
    expect(bottom(plate), "plate over End Turn").toBeLessThanOrEqual(endTurn.y + 0.5);
    expect(Math.abs(plate.x - endTurn.x), "plate and End Turn in one column").toBeLessThanOrEqual(
      1,
    );
    expect(
      battlefields.y + battlefields.height,
      "track row under the battlefields",
    ).toBeLessThanOrEqual(plate.y + 0.5);

    // Your band: runes beside the Base, then Rune Deck, Legend, Champion and piles.
    const runes = await box(page.locator('[aria-label="You: Runes"]'));
    const base = await box(page.locator('[aria-label="Your Base"]'));
    const deck = await box(page.locator('[aria-label^="You: Rune Deck"]'));
    const legend = await box(page.locator('[aria-label="Your Legend"]'));
    const champion = await box(page.locator('[aria-label="Your Champion Zone"]'));
    const piles = await box(page.locator('[aria-label="You: Piles"]'));
    const firstRune = await box(page.locator('[aria-label="You: Runes"] li'));
    expect(base.x, "Base right of the runes").toBeGreaterThanOrEqual(right(runes) - 0.5);
    expect(Math.abs(base.y - runes.y), "Base on the runes' row").toBeLessThanOrEqual(8);
    expect(base.height, "Base holds a card").toBeGreaterThanOrEqual(60);
    for (const [name, zone] of [
      ["Legend", legend],
      ["Champion", champion],
      ["piles", piles],
    ] as const) {
      expect(zone.y, `${name} under the Base`).toBeGreaterThanOrEqual(bottom(base) - 0.5);
      expect(zone.x, `${name} under the Base`).toBeGreaterThanOrEqual(base.x - 0.5);
    }
    expect(deck.y, "Rune Deck under the runes").toBeGreaterThanOrEqual(bottom(firstRune) - 0.5);
    expect(
      Math.abs(bottom(deck) - bottom(legend)),
      "Rune Deck on the Legend's row",
    ).toBeLessThanOrEqual(14);

    // The Base is drawn as a zone: corner brackets plus a fill.
    const layers = await page
      .locator('[aria-label="Your Base"]')
      .first()
      .evaluate((el) => (getComputedStyle(el).backgroundImage.match(/gradient\(/g) ?? []).length);
    expect(layers, "8 brackets and a fill").toBeGreaterThanOrEqual(9);

    // The opponent's band mirrors it: the Base row by the track, Legend row by the hand.
    const opponentBase = await box(page.locator(`[aria-label="Opponent's Base"]`));
    const opponentLegend = await box(page.locator(`[aria-label="Opponent's Legend"]`));
    const opponentRunes = await box(page.locator('[aria-label="Opponent: Runes"]'));
    const opponentTrack = await box(page.getByTestId("score-track-opponent"));
    expect(bottom(opponentLegend), "Legend above the opponent's Base").toBeLessThanOrEqual(
      opponentBase.y + 0.5,
    );
    expect(opponentTrack.y - bottom(opponentBase), "Base by the track").toBeLessThanOrEqual(8);
    expect(opponentRunes.x, "runes right of the opponent's Base").toBeGreaterThanOrEqual(
      right(opponentBase) - 0.5,
    );
  });

  test(`portrait ${size}: the chain card floats over your track`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "phone layout");
    await page.setViewportSize(viewport);
    await page.goto(`/practice?${STATES.chain}`);
    await expect(page.locator(TABLE)).toBeVisible();
    await noScroll(page);

    const chain = await box(page.locator('section[aria-label="Chain"]'));
    const track = await box(page.getByTestId("score-track-you"));
    const battlefields = await box(page.locator('[aria-label="Battlefields"]'));
    const you = await box(page.locator('section[aria-label="You"]'));
    const plate = await box(page.getByTestId("player-plate-you"));
    expect(
      Math.abs(middle(chain) - middle(track)),
      "chain on the track's line",
    ).toBeLessThanOrEqual(10);
    expect(chain.y, "chain under the battlefields").toBeGreaterThanOrEqual(
      bottom(battlefields) - 0.5,
    );
    expect(bottom(chain), "chain over your band").toBeLessThanOrEqual(you.y + 0.5);
    expect(overlaps(chain, plate), "chain clear of your plate").toBe(false);
  });

  test(`portrait ${size}: zero scroll and no overlap in every state`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "phone layout");
    await page.setViewportSize(viewport);
    for (const [state, query] of Object.entries(STATES)) {
      await page.goto(`/practice?${query}`);
      await expect(page.locator(TABLE), state).toBeVisible();
      await noScroll(page);
      const battlefields = await box(page.locator('[aria-label="Battlefields"]'));
      expect(battlefields.height, `${state}: battlefield height`).toBeGreaterThanOrEqual(
        viewport.battlefields,
      );
      const plate = await box(page.getByTestId("player-plate-you"));
      const you = await box(page.locator('section[aria-label="You"]'));
      expect(bottom(battlefields), `${state}: battlefields above your plate`).toBeLessThanOrEqual(
        plate.y + 0.5,
      );
      expect(bottom(plate), `${state}: plate above your band`).toBeLessThanOrEqual(you.y + 0.5);
      const endTurn = page.getByTestId("chain-action");
      if (await endTurn.isVisible()) {
        const action = await box(endTurn);
        expect(overlaps(action, plate), `${state}: End Turn clear of the plate`).toBe(false);
        expect(bottom(action), `${state}: End Turn above your band`).toBeLessThanOrEqual(
          you.y + 0.5,
        );
      }
    }
  });
}
