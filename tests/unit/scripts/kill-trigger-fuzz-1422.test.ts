import { describe, expect, it } from "vitest";
import { CARD_OVERRIDES, findCatalogCard, toCardDefinition } from "@/lib/sim/cards";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import type { CardDefinition, CardDefinitionMap, GameConfigInput } from "@/lib/sim/engine";
import { heuristicBot, playMatch, type BotInput } from "@/lib/sim/ai";

/**
 * #1422: 12 seeded matches with real scripts, decks full of Disintegrate, Alpha
 * Strike, Sett - The Boss, Unlicensed Armory and Guardian Angel, played from
 * setup to the result. The deferred "If this kills it" condition must never
 * leave state broken, hang a Cleanup or throw on a legal play, and the cards
 * must actually be played.
 */

const def = (name: string): CardDefinition =>
  toCardDefinition(findCatalogCard(name)!, CARD_OVERRIDES);

const NAMES = [
  "Sett - The Boss",
  "Daring Poro",
  "Vanguard Sergeant",
  "Disintegrate",
  "Alpha Strike",
  "Unlicensed Armory",
  "Guardian Angel",
  "Pit Rookie",
  "Seat of Power",
] as const;

const cards: Record<(typeof NAMES)[number], CardDefinition> = Object.fromEntries(
  NAMES.map((name) => [name, def(name)]),
) as Record<(typeof NAMES)[number], CardDefinition>;

const runes = ["Fury Rune", "Calm Rune", "Body Rune", "Order Rune"].map((name) => def(name));
const allDefs: CardDefinitionMap = {
  ...TOKEN_DEFINITIONS,
  ...Object.fromEntries([...Object.values(cards), ...runes].map((card) => [card.id, card])),
};

function config(seed: number): GameConfigInput {
  const deck = () => ({
    legend: cards["Sett - The Boss"].id,
    champion: cards["Vanguard Sergeant"].id,
    mainDeck: [
      ...Array<string>(8).fill(cards.Disintegrate.id),
      ...Array<string>(8).fill(cards["Alpha Strike"].id),
      ...Array<string>(3).fill(cards["Unlicensed Armory"].id),
      ...Array<string>(2).fill(cards["Guardian Angel"].id),
      ...Array<string>(8).fill(cards["Daring Poro"].id),
      ...Array<string>(12).fill(cards["Pit Rookie"].id),
    ],
    runeDeck: Array.from({ length: 12 }, (_, index) => runes[index % runes.length]!.id),
    battlefields: [cards["Seat of Power"].id, cards["Seat of Power"].id, cards["Seat of Power"].id],
  });
  return {
    seed,
    mode: "duel",
    firstPlayer: "p1",
    players: { p1: deck(), p2: deck() },
  };
}

function countingBot(played: { Disintegrate: number; "Alpha Strike": number }) {
  return {
    name: heuristicBot.name,
    choose(input: BotInput) {
      const intent = heuristicBot.choose(input);
      if (intent.type === "playCard") {
        const card = input.view.cards[intent.cardId as never];
        const name = card === undefined ? undefined : input.defs[card.defId]?.name;
        if (name === "Disintegrate") played.Disintegrate += 1;
        if (name === "Alpha Strike") played["Alpha Strike"] += 1;
      }
      return intent;
    },
  };
}

describe("12 seeded matches with Disintegrate, Alpha Strike, Sett, Unlicensed Armory and Guardian Angel (#1422)", () => {
  it("all finish without an error or a hang and play the kill cards", () => {
    const played = { Disintegrate: 0, "Alpha Strike": 0 };
    const bot = countingBot(played);
    const started = performance.now();
    for (let seed = 1; seed <= 12; seed += 1) {
      const result = playMatch(
        config(seed),
        allDefs,
        { p1: bot, p2: bot },
        { maxSteps: 4000, botSeed: seed * 7919 },
      );
      expect(result.finished, `seed ${seed} did not finish in ${result.steps} steps`).toBe(true);
    }
    const elapsed = Math.round(performance.now() - started);
    console.log(
      `12 matches finished in ${elapsed} ms; played ${played.Disintegrate} Disintegrate and ${played["Alpha Strike"]} Alpha Strike`,
    );
    expect(played.Disintegrate).toBeGreaterThan(20);
    expect(played["Alpha Strike"]).toBeGreaterThan(20);
  }, 120_000);
});
