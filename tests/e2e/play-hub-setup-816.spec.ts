import { expect, test } from "@playwright/test";
import { openSetup } from "./helpers";
import { STARTER_DECKS } from "../../src/lib/sim/cards";

// #816: starter shortcuts and each deck's Play button on /play carry the visible
// Match setup (bot level, First Player and opponent deck) into /practice.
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

test("Match setup carries into Play vs Bot, starter shortcuts and saved deck Play", async ({
  page,
}) => {
  await page.addInitScript((list) => {
    window.localStorage.setItem(
      "riftbound.localDecks",
      JSON.stringify([
        { id: "local-i816", name: "Hub Setup Deck", list, updatedAt: 1, isLegal: true },
      ]),
    );
  }, localList);
  await page.goto("/play");
  const setup = page.getByTestId("prematch");
  await expect(setup).toBeVisible();

  await setup.locator("#setup-opponent").selectOption("annie");
  await setup.getByRole("button", { name: "Master", exact: true }).click();
  await setup.getByRole("button", { name: "Me", exact: true }).click();

  const params = async (link: ReturnType<typeof page.getByRole>) =>
    new URL((await link.getAttribute("href"))!, "http://local").searchParams;

  const bot = await params(page.getByRole("link", { name: "Play vs Bot" }));
  expect(bot.get("p2")).toBe("annie");
  expect(bot.get("level")).toBe("mestre");
  expect(bot.get("first")).toBe("p1");

  for (const [name, deck] of [
    ["Annie – Dark Child", "annie"],
    ["Garen – Might of Demacia", "garen"],
  ] as const) {
    const starter = await params(page.getByRole("link", { name: `Play ${name}` }).first());
    expect(starter.get("p1")).toBe(deck);
    expect(starter.get("p2")).toBe("annie");
    expect(starter.get("level")).toBe("mestre");
    expect(starter.get("first")).toBe("p1");
  }

  const saved = await params(page.getByTestId("deck-play-local-i816"));
  expect(saved.get("p1")).toBe("local-i816");
  expect(saved.get("p2")).toBe("annie");
  expect(saved.get("level")).toBe("mestre");
  expect(saved.get("first")).toBe("p1");

  await page.getByRole("link", { name: "Play Garen – Might of Demacia" }).first().click();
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
