import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { BLAZING_SCORCHER } from "@/lib/sim/scripts/cards/blazing-scorcher";
import { answer, baseOf, def, defsOf, exhaust, makeGame, resolveAll, type Game } from "./helpers";

const scorcher = def("Blazing Scorcher");
const rune = def("Fury Rune");
const defs = defsOf(scorcher, rune);

function play(runes: number) {
  const game = makeGame(
    { p1: { hand: [scorcher.id], runes: Array<string>(runes).fill(rune.id) } },
    defs,
  );
  const ids = baseOf(game, "p1");
  game.play(scorcher.id, { payWith: ids.slice(0, 5).map((id) => exhaust(id)) });
  return game;
}

function scorcherOf(game: Game) {
  return Object.values(game.state.cards).find((card) => card.defId === scorcher.id)!;
}

describe("Blazing Scorcher: [Accelerate].", () => {
  it("is registered with Accelerate and no value", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Blazing Scorcher")).toBe(true);
    expect(BLAZING_SCORCHER.keywords).toEqual([{ id: "accelerate" }]);
  });

  it("declining Accelerate enters the Base exhausted", () => {
    const game = play(6);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, false);
    resolveAll(game);
    expect(scorcherOf(game)).toMatchObject({ exhausted: true });
    expect(baseOf(game, "p1").filter((id) => game.state.cards[id]!.defId === rune.id)).toHaveLength(
      6,
    );
  });

  it("paying the additional {1}[C] enters it ready and consumes a second rune for Power", () => {
    const game = play(6);
    answer(game, true);
    resolveAll(game);
    const unit = scorcherOf(game);
    expect(unit.exhausted).toBe(false);
    expect(baseOf(game, "p1")).toContain(unit.id);
    const runeCards = baseOf(game, "p1").filter((id) => game.state.cards[id]!.defId === rune.id);
    // 6 runes: 5 exhausted for Energy, 1 recycled for the Power of Accelerate.
    expect(runeCards).toHaveLength(5);
    expect(runeCards.every((id) => game.state.cards[id]!.exhausted)).toBe(true);
  });

  it("does not offer Accelerate when the extra cost cannot be paid", () => {
    const game = play(5);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(scorcherOf(game)).toMatchObject({ exhausted: true });
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = play(6);
      answer(game, true);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
