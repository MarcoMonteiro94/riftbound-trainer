import { describe, expect, it } from "vitest";
import { legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const olPoro = free("Ol' Poro");
const poro = free("Daring Poro");
const defs = defsOf(olPoro, poro);

describe("Ol' Poro: I can't be played on your first, second, or third turns.", () => {
  it("is registered with the turnsStarted condition and self play restriction", () => {
    expect(CARD_SCRIPTS["Ol' Poro"]!.abilities[0]).toMatchObject({
      kind: "passive",
      condition: { kind: "turnsStarted", whose: "you", compare: { op: "lte", value: 3 } },
      effects: [{ affects: "self", op: { kind: "restriction", action: "playCard" } }],
    });
  });

  it("cannot be played on the first three turns of its controller", () => {
    for (const turn of [1, 2, 3]) {
      const game = makeGame({ p1: { hand: [olPoro.id, poro.id] } }, defs);
      game.edit((draft) => {
        draft.turn.turnsStarted.p1 = turn;
      });
      const offers = legalIntents(game.state, "p1", game.defs).filter(
        (intent) =>
          intent.type === "playCard" && intent.cardId === namedIn(game, "p1", "hand", olPoro.id)[0],
      );
      expect(offers, `turn ${turn}`).toHaveLength(0);
      expect(rejectionOf(() => game.play(olPoro.id)).code).toBe("restricted");
      // Other cards are still playable.
      expect(
        legalIntents(game.state, "p1", game.defs).some((intent) => intent.type === "playCard"),
      ).toBe(true);
    }
  });

  it("can be played from its controller's fourth turn on", () => {
    const game = makeGame({ p1: { hand: [olPoro.id] } }, defs);
    game.edit((draft) => {
      draft.turn.turnsStarted.p1 = 4;
    });
    expect(
      legalIntents(game.state, "p1", game.defs).some((intent) => intent.type === "playCard"),
    ).toBe(true);
    game.play(olPoro.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", olPoro.id)).toHaveLength(1);
  });
});
