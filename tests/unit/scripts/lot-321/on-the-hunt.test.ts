import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll } from "./helpers";

const hunt = free("On the Hunt");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(hunt, sergeant);

describe("On the Hunt: Ready your units.", () => {
  it("is registered with a ready step over friendly units", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "On the Hunt")).toBe(true);
    expect(CARD_SCRIPTS["On the Hunt"]!.effect).toEqual({
      kind: "ready",
      target: { type: "unit", controller: "friendly" },
    });
  });

  it("readies friendly units at the Base and battlefields, not enemy units", () => {
    const game = makeGame(
      {
        p1: { hand: [hunt.id], base: [sergeant.id, sergeant.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [first, second] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p1", [second!]);
    game.edit((draft) => {
      draft.cards[first!]!.exhausted = true;
      draft.cards[second!]!.exhausted = true;
      draft.cards[enemy!]!.exhausted = true;
    });
    game.play(hunt.id);
    resolveAll(game);
    expect(game.state.cards[first!]!.exhausted).toBe(false);
    expect(game.state.cards[second!]!.exhausted).toBe(false);
    expect(game.state.cards[enemy!]!.exhausted).toBe(true);
  });

  it("resolves with no friendly units on the board", () => {
    const game = makeGame({ p1: { hand: [hunt.id] } }, defs);
    game.play(hunt.id);
    resolveAll(game);
    expect(game.state.players.p1.hand).toHaveLength(0);
  });
});
