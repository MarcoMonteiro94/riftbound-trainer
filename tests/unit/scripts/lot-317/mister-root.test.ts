import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { answer, chaosRune, defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const root = free("Mister Root");
const gust = free("Gust");
const defs = defsOf(root, gust, chaosRune);

describe("Mister Root: [Accelerate]. When I move to a battlefield, gain 2 XP.", () => {
  it("is registered with Accelerate and the move trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Mister Root")).toBe(true);
    expect(CARD_SCRIPTS["Mister Root"]!.keywords).toEqual([{ id: "accelerate" }]);
    expect(CARD_SCRIPTS["Mister Root"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true, location: "battlefield" } },
      effect: { kind: "gainXp", amount: 2 },
    });
  });

  it("enters ready only when Accelerate is paid", () => {
    const run = (pay: boolean) => {
      const game = makeGame({ p1: { hand: [root.id], runes: [chaosRune.id, chaosRune.id] } }, defs);
      game.play(root.id);
      expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
      answer(game, pay);
      const [unit] = namedIn(game, "p1", "base", root.id);
      return game.state.cards[unit!]!.exhausted;
    };
    expect(run(false)).toBe(true);
    expect(run(true)).toBe(false);
  });

  it("gains 2 XP when it moves to a battlefield, not when it moves to base", () => {
    const game = makeGame({ p1: { base: [root.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", root.id);
    const field = game.state.battlefields[0]!;
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.cards[field.card]!.controller = "p1";
    });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: field.card },
    });
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(2);
    game.edit((draft) => {
      draft.cards[unit!]!.exhausted = false;
    });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "base", seat: "p1" },
    });
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(2);
  });
});
