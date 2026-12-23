import { expect, test, type Locator, type Page } from "@playwright/test";
import { STARTER_DECKS } from "../../src/lib/sim/cards";
import { openDeckWindow, openPlay } from "./support/play";

// #663: a arte dos decks na mesa e na janela "Choose your deck" (#1301) fica dentro do seu
// azulejo e nenhum nome fica coberto por uma arte, nem com um nome comprido.

type Box = { x: number; y: number; width: number; height: number };

const box = async (locator: Locator): Promise<Box> => {
  await expect(locator).toBeVisible();
  const found = await locator.boundingBox();
  expect(found).not.toBeNull();
  return found!;
};

const inside = (inner: Box, outer: Box) => {
  const tol = 1;
  return (
    inner.x >= outer.x - tol &&
    inner.y >= outer.y - tol &&
    inner.x + inner.width <= outer.x + outer.width + tol &&
    inner.y + inner.height <= outer.y + outer.height + tol
  );
};

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width - 0.5 &&
  b.x < a.x + a.width - 0.5 &&
  a.y < b.y + b.height - 0.5 &&
  b.y < a.y + a.height - 0.5;

const viewports = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 412, height: 780 },
];

const LONG_NAME = "Annie Burn With A Very Long Deck Name That Keeps Going Past The Card";

const annie = STARTER_DECKS[0]!;
const longList = {
  legend: annie.legend,
  champion: annie.champion,
  mainDeck: annie.mainDeck
    .map((entry) => ({
      ...entry,
      count: entry.name === annie.champion ? entry.count - 1 : entry.count,
    }))
    .filter((entry) => entry.count > 0),
  runes: annie.runes,
  battlefields: annie.battlefields,
};

async function seedLongDeck(page: Page): Promise<void> {
  await page.addInitScript(
    ({ list, name }) => {
      window.localStorage.setItem(
        "riftbound.localDecks",
        JSON.stringify([{ id: "local-long", name, list, updatedAt: 1, isLegal: true }]),
      );
      window.localStorage.setItem("riftbound.play.equippedDeck", "local-long");
    },
    { list: longList, name: LONG_NAME },
  );
}

for (const viewport of viewports) {
  test(`deck art stays inside its tile at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openPlay(page);
    await page.evaluate(() => document.fonts.ready);
    const deckWindow = await openDeckWindow(page);
    const tiles = deckWindow.locator('[data-testid^="deck-tile-"]');
    // 2 starters and the tournament lists, plus whatever this account saved.
    await expect.poll(() => tiles.count()).toBeGreaterThanOrEqual(5);

    for (let i = 0; i < (await tiles.count()); i += 1) {
      const tile = tiles.nth(i);
      await tile.scrollIntoViewIfNeeded();
      const tileBox = await box(tile);
      const art = tile.locator("[data-testid=card-art-frame]");
      for (let f = 0; f < (await art.count()); f += 1) {
        const artBox = await box(art.nth(f));
        expect(inside(artBox, tileBox), `tile #${i} art inside`).toBe(true);
        for (const text of [tile.locator("b"), tile.locator("small")]) {
          expect(overlaps(artBox, await box(text)), `tile #${i} art covers text`).toBe(false);
        }
      }
    }
  });
}

for (const viewport of viewports) {
  test(`a long deck name stays clear of the card at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    await seedLongDeck(page);
    await page.setViewportSize(viewport);
    await openPlay(page);
    await page.evaluate(() => document.fonts.ready);
    const you = page.getByTestId("play-you");
    const name = you.getByRole("heading", { level: 2 });
    await expect(name).toHaveText(LONG_NAME);
    const art = you.locator("[data-testid=card-art-frame]");
    // Held upright, the art fades out behind the text (#1301); on a wide screen they sit apart.
    if (viewport.width >= 980) {
      expect(overlaps(await box(art), await box(name))).toBe(false);
    }
    expect(
      await name.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + 4);
        return hit !== null && el.contains(hit);
      }),
      "name painted above the art",
    ).toBe(true);
    expect(inside(await box(name), await box(you)), "name inside your side").toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });
}
