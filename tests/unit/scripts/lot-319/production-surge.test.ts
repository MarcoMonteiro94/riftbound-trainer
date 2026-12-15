import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, prospectiveCost } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const surge = def("Production Surge");
const mech = free("Gem Jammer");
const gust = free("Gust");
const defs = defsOf(surge, mech, gust);

describe("Production Surge: costs 2 less with a Mech; play a 3 Might Mech token to base; draw 1.", () => {
  it("is registered and costs 2 less with a Mech", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Production Surge")).toBe(true);
    const withMech = makeGame({ p1: { hand: [surge.id], base: [mech.id] } }, defs);
    const id = withMech.state.players.p1.hand[0]!;
    expect(
      prospectiveCost(withMech.state, "p1", id, defs[surge.id]!, withMech.defs, DEFAULT_RULES)
        ?.energy,
    ).toBe(2);
    const withoutMech = makeGame({ p1: { hand: [surge.id] } }, defs);
    const other = withoutMech.state.players.p1.hand[0]!;
    expect(
      prospectiveCost(
        withoutMech.state,
        "p1",
        other,
        defs[surge.id]!,
        withoutMech.defs,
        DEFAULT_RULES,
      )?.energy,
    ).toBe(4);
  });

  it("paid with the discount, plays a 3 Might Mech token to base and draws 1", () => {
    const game = makeGame(
      {
        p1: {
          hand: [surge.id],
          base: [mech.id],
          mainDeck: [gust.id],
        },
      },
      defs,
    );
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
      draft.runePools.p1.power.mind = 1;
    });
    game.play(surge.id);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.mind ?? 0).toBe(0);
    const tokens = namedIn(game, "p1", "base", "token:Mech");
    expect(tokens).toHaveLength(1);
    expect(game.defs["token:Mech"]).toMatchObject({ might: 3, tags: ["Mech"] });
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", surge.id)).toHaveLength(1);
  });
});
