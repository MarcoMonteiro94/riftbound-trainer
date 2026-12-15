import { describe, expect, it } from "vitest";
import { moveCard } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const real = def("Dredge Up");
const gust = free("Gust");
const defs = defsOf(real, gust);

describe("Dredge Up: Draw 1. [Flow] [2].", () => {
  it("is registered with Flow [2] and Draw 1", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Dredge Up")).toBe(true);
    expect(CARD_SCRIPTS["Dredge Up"]!.keywords).toEqual([{ id: "flow", value: { energy: 2 } }]);
    expect(CARD_SCRIPTS["Dredge Up"]!.effect).toEqual({ kind: "draw", amount: 1 });
  });

  it("draws 1 when played from hand for its Energy cost", () => {
    const game = makeGame(
      {
        p1: { hand: [real.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    game.edit((draft) => void (draft.runePools.p1.energy = 2));
    game.play(real.id);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", real.id)).toHaveLength(1);
  });

  it("is playable from the trash for its Flow cost, banished afterwards, and costs 2 Energy", () => {
    const game = makeGame(
      {
        p1: { hand: [real.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [spell] = namedIn(game, "p1", "hand", real.id);
    let moved = spell!;
    game.edit((draft) => {
      moved = moveCard(draft, spell!, { zone: "trash", seat: "p1" });
    });
    expect(
      rejectionOf(() => game.apply({ type: "playCard", seat: "p1", cardId: moved })).code,
    ).toBe("cannot_pay_cost");
    game.edit((draft) => void (draft.runePools.p1.energy = 2));
    game.apply({ type: "playCard", seat: "p1", cardId: moved });
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "banishment", real.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", real.id)).toHaveLength(0);
  });
});
