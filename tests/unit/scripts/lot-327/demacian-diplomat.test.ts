import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const diplomat = free("Demacian Diplomat");
const defs = defsOf(diplomat);

describe("Demacian Diplomat: When you play me, gain 1 XP.", () => {
  it("is registered with the play trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Demacian Diplomat")).toBe(true);
    expect(CARD_SCRIPTS["Demacian Diplomat"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "gainXp", amount: 1 },
    });
  });

  it("gains 1 XP for its controller when played", () => {
    const game = makeGame({ p1: { hand: [diplomat.id] }, p2: {} }, defs);
    game.play(diplomat.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", diplomat.id)).toHaveLength(1);
    expect(game.state.players.p1.xp).toBe(1);
    expect(game.state.players.p2.xp ?? 0).toBe(0);
  });
});
