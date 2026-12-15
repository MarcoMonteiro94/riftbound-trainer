import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  bodyRune,
  defsOf,
  field,
  free,
  makeGame,
  namedIn,
  resolveAll,
  settle,
} from "./helpers";

const nilah = free("Nilah - Joyful Ascetic");
const defs = defsOf(nilah, bodyRune);

describe("Nilah - Joyful Ascetic: [Accelerate]. [Ganking]. When I move, gain 1 XP.", () => {
  it("is registered with Accelerate, Ganking and the move trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Nilah - Joyful Ascetic")).toBe(true);
    expect(CARD_SCRIPTS["Nilah - Joyful Ascetic"]!.keywords).toEqual([
      { id: "accelerate" },
      { id: "ganking" },
    ]);
    expect(CARD_SCRIPTS["Nilah - Joyful Ascetic"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: { kind: "gainXp", amount: 1 },
    });
  });

  it("gains 1 XP when it moves to a battlefield", () => {
    const game = makeGame({ p1: { base: [nilah.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", nilah.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: field(game, 0).card },
    });
    settle(game);
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(1);
  });

  it("has Accelerate: enters ready only when the optional cost is paid", () => {
    const run = (pay: boolean) => {
      const game = makeGame(
        { p1: { hand: [nilah.id], runes: Array<string>(2).fill(bodyRune.id) } },
        defs,
      );
      game.play(nilah.id);
      const asked = game.state.pendingDecision;
      if (asked === null) {
        return namedIn(game, "p1", "base", nilah.id).map((id) => game.state.cards[id]!.exhausted);
      }
      expect(asked).toMatchObject({ kind: "yesNo", seat: "p1" });
      answer(game, pay);
      return namedIn(game, "p1", "base", nilah.id).map((id) => game.state.cards[id]!.exhausted);
    };
    expect(run(false)).toEqual([true]);
    expect(run(true)).toEqual([false]);
  });
});
