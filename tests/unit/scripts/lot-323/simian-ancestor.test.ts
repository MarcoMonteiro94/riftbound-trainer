import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const simian = free("Simian Ancestor");
const unit = free("Vanguard Sergeant");
const buffSpell = {
  id: "buffOne",
  name: "buffOne",
  type: "spell" as const,
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence" as const,
    steps: [
      {
        kind: "choose" as const,
        filter: { type: "unit" as const },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "buff" as const, target: { bound: "unit" } },
    ],
  },
};
const defs = defsOf(simian, unit, buffSpell);

function castBuff(game: Game, seat: "p1" | "p2" = "p1") {
  game.play(buffSpell.id, { seat });
  resolveAll(game);
}

describe("Simian Ancestor: When you buff me, ready me.", () => {
  it("is registered with the buffed-by-you trigger and ready effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Simian Ancestor")).toBe(true);
    expect(CARD_SCRIPTS["Simian Ancestor"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "countersChanged",
        counter: "buff",
        counterChange: "added",
        player: "you",
        filter: { self: true },
      },
      effect: { kind: "ready", target: "self" },
    });
  });

  it("readies when you buff it", () => {
    const game = makeGame({ p1: { hand: [buffSpell.id], base: [simian.id] } }, defs);
    const [simianId] = namedIn(game, "p1", "base", simian.id);
    game.edit((draft) => {
      draft.cards[simianId!]!.exhausted = true;
    });
    castBuff(game);
    expect(game.state.cards[simianId!]!.exhausted).toBe(false);
    expect(game.state.cards[simianId!]!.counters).toEqual({ buff: 1 });
  });

  it("does not ready when your opponent buffs it", () => {
    const game = makeGame({ p1: { base: [simian.id] }, p2: { hand: [buffSpell.id] } }, defs);
    const [simianId] = namedIn(game, "p1", "base", simian.id);
    game.edit((draft) => {
      draft.cards[simianId!]!.exhausted = true;
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    castBuff(game, "p2");
    expect(game.state.cards[simianId!]!.exhausted).toBe(true);
    expect(game.state.cards[simianId!]!.counters).toEqual({ buff: 1 });
  });
});
