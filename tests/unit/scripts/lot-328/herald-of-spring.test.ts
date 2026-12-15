import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { conquerWith, defsOf, drive, free, makeGame, namedIn, resolveAll } from "./helpers";

const herald = free("Herald of Spring");
const defs = defsOf(herald);

describe("Herald of Spring: [Hunt]. When you play me, gain 2 XP.", () => {
  it("is registered with Hunt and the play XP trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Herald of Spring")).toBe(true);
    expect(CARD_SCRIPTS["Herald of Spring"]!.keywords).toEqual([{ id: "hunt" }]);
    expect(CARD_SCRIPTS["Herald of Spring"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "gainXp", amount: 2 },
    });
  });

  it("gains 2 XP when played", () => {
    const game = makeGame({ p1: { hand: [herald.id] } }, defs);
    game.play(herald.id);
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(2);
  });

  it("gains 1 XP from Hunt when it conquers a battlefield", () => {
    const game = makeGame({ p1: { base: [herald.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", herald.id);
    conquerWith(game, [unit!]);
    drive(game);
    expect(game.state.players.p1.xp).toBe(1);
  });
});
