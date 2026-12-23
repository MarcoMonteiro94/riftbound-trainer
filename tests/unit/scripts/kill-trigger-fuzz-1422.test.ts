import { describe, expect, it } from "vitest";
import type { CardDefinition, GameConfigInput } from "@/lib/sim/engine";
import { heuristicBot, playMatch } from "@/lib/sim/ai";
import { def, defsOf } from "./lot-323/helpers";

/**
 * #1422: 60 seeded matches with decks full of Disintegrate, Alpha Strike,
 * Sett - The Boss, Unlicensed Armory and Guardian Angel, played from setup to
 * the result. The deferred "If this kills it" condition must never leave state
 * broken, hang a Cleanup or throw on a legal play.
 */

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
const allDefs = defsOf(...Object.values(cards), ...runes);

function config(seed: number): GameConfigInput {
  const deck = () => ({
    legend: cards["Sett - The Boss"].id,
    champion: cards["Vanguard Sergeant"].id,
    mainDeck: [
      ...Array<string>(8).fill(cards.Disintegrate.id),
      ...Array<string>(8).fill(cards["Alpha Strike"].id),
      ...Array<string>(8).fill(cards["Unlicensed Armory"].id),
      ...Array<string>(8).fill(cards["Guardian Angel"].id),
      ...Array<string>(4).fill(cards["Daring Poro"].id),
      ...Array<string>(4).fill(cards["Pit Rookie"].id),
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

describe("60 seeded matches with Disintegrate, Alpha Strike, Sett, Unlicensed Armory and Guardian Angel (#1422)", () => {
  it("all finish without an error or a hang", () => {
    const started = performance.now();
    for (let seed = 1; seed <= 60; seed += 1) {
      const result = playMatch(
        config(seed),
        allDefs,
        { p1: heuristicBot, p2: heuristicBot },
        { maxSteps: 4000, botSeed: seed * 7919 },
      );
      expect(result.finished, `seed ${seed} did not finish in ${result.steps} steps`).toBe(true);
    }
    const elapsed = Math.round(performance.now() - started);
    console.log(`60 matches finished in ${elapsed} ms`);
  }, 180_000);
});
