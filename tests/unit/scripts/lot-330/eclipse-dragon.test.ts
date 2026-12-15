import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { answer, defsOf, field, free, makeGame, namedIn, resolveAll, settle } from "./helpers";

const dragon = free("Eclipse Dragon");
const gust = free("Gust");
const rune = free("Fury Rune");
const defs = defsOf(dragon, gust, rune);

function moveDragon(runes: number) {
  const game = makeGame(
    {
      p1: {
        base: [dragon.id],
        runes: Array<string>(runes).fill(rune.id),
        mainDeck: [gust.id, gust.id],
      },
      p2: {},
    },
    defs,
  );
  const [unit] = namedIn(game, "p1", "base", dragon.id);
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [unit!],
    destination: { kind: "battlefield", id: field(game, 0).card },
  });
  settle(game);
  resolveAll(game);
  return game;
}

describe("Eclipse Dragon: [Accelerate]. When I move, if you control 4 or fewer runes, draw 1.", () => {
  it("is registered with Accelerate and the move trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Eclipse Dragon")).toBe(true);
    expect(CARD_SCRIPTS["Eclipse Dragon"]!.keywords).toEqual([{ id: "accelerate" }]);
    expect(CARD_SCRIPTS["Eclipse Dragon"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "if",
        condition: { kind: "count", filter: { type: "rune", controller: "friendly" } },
        then: { kind: "draw", amount: 1 },
      },
    });
  });

  it("draws 1 when it moves with 4 or fewer runes, and not with 5", () => {
    const few = moveDragon(4);
    expect(namedIn(few, "p1", "hand", gust.id)).toHaveLength(1);
    const many = moveDragon(5);
    expect(namedIn(many, "p1", "hand", gust.id)).toHaveLength(0);
  });

  it("has Accelerate: pays [1][fury] to enter ready or enters exhausted", () => {
    const pay = (accepted: boolean) => {
      const game = makeGame(
        {
          p1: {
            hand: [dragon.id],
            runeDeck: Array<string>(6).fill(rune.id),
          },
        },
        defs,
      );
      game.edit((draft) => {
        draft.runePools.p1.energy = 1;
        draft.runePools.p1.power.fury = 1;
      });
      game.play(dragon.id);
      expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
      answer(game, accepted);
      resolveAll(game);
      return namedIn(game, "p1", "base", dragon.id).map((id) => game.state.cards[id]!.exhausted);
    };
    expect(pay(false)).toEqual([true]);
    expect(pay(true)).toEqual([false]);
  });
});
