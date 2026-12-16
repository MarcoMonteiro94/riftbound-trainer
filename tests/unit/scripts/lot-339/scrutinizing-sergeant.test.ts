import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, makeGame, namedIn, resolveAll, setPool } from "./helpers";

const sergeant = def("Scrutinizing Sergeant");
const poro = def("Daring Poro");
const defs = defsOf(sergeant, poro);

describe("Scrutinizing Sergeant: when you play me, gain 1 XP for each friendly unit.", () => {
  it("is registered with the play trigger and the per-friendly-unit XP amount", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Scrutinizing Sergeant")).toBe(true);
    expect(CARD_SCRIPTS["Scrutinizing Sergeant"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "gainXp",
        amount: { countOf: { type: "unit", controller: "friendly" } },
      },
    });
  });

  it("counts every friendly unit, including itself, and not enemy units", () => {
    const game = makeGame(
      {
        p1: { hand: [sergeant.id], base: [poro.id, poro.id] },
        p2: { base: [poro.id, poro.id, poro.id] },
      },
      defs,
    );
    setPool(game, 6);
    game.play(sergeant.id);
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(3);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(1);
  });

  it("gains 1 XP with no other friendly unit", () => {
    const game = makeGame({ p1: { hand: [sergeant.id] } }, defs);
    setPool(game, 6);
    game.play(sergeant.id);
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(1);
  });
});
