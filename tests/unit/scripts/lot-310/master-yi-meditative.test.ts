import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { baseOf, calmRune, def, defsOf, exhaust, makeGame, recycle, type Game } from "./helpers";

const yi = def("Master Yi - Meditative");
const rune = calmRune;
const defs = defsOf(yi, rune);
const providers = DEFAULT_RULES.effectProviders;

function playWithRunes(total: number, enemyRunes = 0): Game {
  const game = makeGame(
    {
      p1: { hand: [yi.id], runes: Array<string>(total).fill(rune.id) },
      p2: { runes: Array<string>(enemyRunes).fill(rune.id) },
    },
    defs,
  );
  const runes = baseOf(game, "p1");
  game.play(yi.id, {
    payWith: [...runes.slice(0, 5).map(exhaust), recycle(runes[5]!)],
  });
  game.passBoth();
  return game;
}

function yiOf(game: Game) {
  return baseOf(game, "p1").find((id) => game.state.cards[id]!.defId === yi.id)!;
}

describe("Master Yi - Meditative: While you have 8+ runes, I have +4 Might.", () => {
  it("is registered", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Master Yi - Meditative")).toBe(true);
  });

  it("has its printed 4 Might with 7 runes", () => {
    const game = playWithRunes(8);
    expect(baseOf(game, "p1").filter((id) => game.state.cards[id]!.defId === rune.id)).toHaveLength(
      7,
    );
    expect(getMight(game.state, game.defs, yiOf(game), providers)).toBe(4);
  });

  it("has 8 Might with 8 runes, counted after paying its own cost", () => {
    const game = playWithRunes(9);
    expect(baseOf(game, "p1").filter((id) => game.state.cards[id]!.defId === rune.id)).toHaveLength(
      8,
    );
    expect(getMight(game.state, game.defs, yiOf(game), providers)).toBe(8);
  });

  it("does not count the opponent's runes", () => {
    const game = playWithRunes(8, 3);
    expect(getMight(game.state, game.defs, yiOf(game), providers)).toBe(4);
  });

  it("replays to the same state", () => {
    const run = () => hashState(playWithRunes(9).state);
    expect(run()).toBe(run());
  });
});
