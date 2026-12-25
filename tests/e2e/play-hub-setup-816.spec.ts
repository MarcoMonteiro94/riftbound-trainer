import { expect, test } from "@playwright/test";
import { openSetup, pinOneGame } from "./helpers";
import {
  chooseDeck,
  chooseMatchOptions,
  chooseMode,
  chooseOpponentDeck,
  goParams,
  openPlay,
} from "./support/play";
import { STARTER_DECKS } from "../../src/lib/sim/cards";

test.beforeEach(({ page }) => pinOneGame(page));

// #816: whichever deck you pick on /play, the visible match setup (bot level, First
// Player and the bot's deck) is carried into /practice (#1301 table).
const annie = STARTER_DECKS[0]!;
const localList = {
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

test("Match setup carries into Play vs Bot for starters and saved decks", async ({ page }) => {
  await page.addInitScript((list) => {
    window.localStorage.setItem(
      "riftbound.localDecks",
      JSON.stringify([
        { id: "local-i816", name: "Hub Setup Deck", list, updatedAt: 1, isLegal: true },
      ]),
    );
  }, localList);
  await openPlay(page);
  await chooseMode(page, "Bot");
  await chooseOpponentDeck(page, "annie");
  await chooseMatchOptions(page, { level: "Master", first: "Me" });

  for (const deck of ["annie", "local-i816", "garen"]) {
    await chooseDeck(page, deck);
    const params = await goParams(page);
    expect(params.get("p1")).toBe(deck);
    expect(params.get("p2")).toBe("annie");
    expect(params.get("level")).toBe("mestre");
    expect(params.get("first")).toBe("p1");
  }

  await page.getByRole("link", { name: "Play vs Bot" }).click();
  await expect(page).toHaveURL(/\/practice\?/);
  const url = new URL(page.url());
  expect(url.searchParams.get("p1")).toBe("garen");
  expect(url.searchParams.get("p2")).toBe("annie");
  expect(url.searchParams.get("vs")).toBe("bot");
  expect(url.searchParams.get("level")).toBe("mestre");
  expect(url.searchParams.get("first")).toBe("p1");
  await expect(page.getByTestId("match-level")).toContainText("Master");
  await expect(page.getByTestId("mulligan")).toContainText("First Player: You");
  await openSetup(page);
  await expect(page.getByLabel("Player 2 deck", { exact: true })).toHaveValue("annie");
  await expect(page.getByRole("button", { name: "Master", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});
