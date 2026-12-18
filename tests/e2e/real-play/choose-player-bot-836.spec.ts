import { expect } from "@playwright/test";
import { endTurn, playFromHand, startMatch, type DeckFile } from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 6;

// Annie starter with three Gust swapped for Bewitching Spirit (Fury/Chaos, chaos legal).
const DECK: DeckFile = {
  legend: "Annie - Dark Child",
  champion: "Annie - Fiery",
  mainDeck: [
    { name: "Annie - Fiery", count: 1 },
    { name: "Annie - Stubborn", count: 2 },
    { name: "Pouty Poro", count: 3 },
    { name: "Mystic Poro", count: 3 },
    { name: "Traveling Merchant", count: 3 },
    { name: "Sneaky Deckhand", count: 3 },
    { name: "Maddened Marauder", count: 3 },
    { name: "Sai Scout", count: 3 },
    { name: "Tibbers", count: 2 },
    { name: "Bewitching Spirit", count: 3 },
    { name: "Incinerate", count: 3 },
    { name: "Flash", count: 2 },
    { name: "Morbid Return", count: 3 },
    { name: "Disintegrate", count: 3 },
    { name: "Firestorm", count: 3 },
  ],
  runes: [
    { name: "Fury Rune", count: 6 },
    { name: "Chaos Rune", count: 6 },
  ],
  battlefields: ["Void Gate", "Windswept Hillock", "Grove of the God-Willow"],
};

// Bewitching Spirit: "When you play me, choose a player. They discard 1." Against the bot the
// choosePlayer decision says "Bot", never "Opponent". Seed 6 has Bewitching Spirit in the opening
// hand; it costs 3 so it is played on turn 2.
test("Bewitching Spirit's choosePlayer decision says Bot against the bot", async ({
  page,
  proof,
}) => {
  proof.seed = SEED;
  await startMatch(page, { deck: "annie", list: DECK, seed: SEED, skipAnimation: true });
  await endTurn(page);
  await playFromHand(page, "Bewitching Spirit");
  const decision = page.getByTestId("decision");
  await expect(decision).toBeVisible();
  await expect(decision).toContainText("Choose a player.");
  await expect(decision).toContainText("Bewitching Spirit");
  await expect(decision.getByRole("button", { name: "Bot", exact: true })).toBeVisible();
  await expect(decision.getByRole("button", { name: "You", exact: true })).toBeVisible();
  await expect(decision).not.toContainText("Opponent");
  await proof.check("choosePlayer panel vs bot", decision, {
    expected: "Choose a player. [You] [Bot]",
    observed: (await decision.textContent())?.replace(/\s+/g, " ").trim() ?? "",
    pad: 20,
  });
  await proof.shot("choose-player-bot");
  await decision.getByRole("button", { name: "Bot", exact: true }).click();
  await expect(decision.getByRole("button", { name: "Bot", exact: true })).toHaveCount(0);
});
