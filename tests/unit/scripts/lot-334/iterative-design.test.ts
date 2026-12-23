import { describe, expect, it } from "vitest";
import { moveCard } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const design = free("Iterative Design");
const real = def("Iterative Design");
const defs = defsOf(design);
const realDefs = defsOf(real);

const mechs = (game: Game) =>
  namedIn(game, "p1", "base", "token:Mech").map((id) => game.state.cards[id]!);

describe("Iterative Design: Play a 3 Might Mech unit token. [Flow] [2][mind].", () => {
  it("is registered with Flow [2][mind] and one Mech token", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Iterative Design")).toBe(true);
    expect(CARD_SCRIPTS["Iterative Design"]!.keywords).toEqual([
      { id: "flow", value: { energy: 2, power: ["mind"] } },
    ]);
    expect(CARD_SCRIPTS["Iterative Design"]!.effect).toEqual({
      kind: "playToken",
      token: "Mech",
      count: 1,
      location: "chosen",
    });
  });

  it("plays a 3 Might Mech unit token to your Base", () => {
    const game = makeGame({ p1: { hand: [design.id] } }, defs);
    game.play(design.id);
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    const tokens = mechs(game);
    expect(tokens).toHaveLength(1);
    expect(tokens[0]).toMatchObject({ token: true, controller: "p1" });
    expect(game.defs["token:Mech"]).toMatchObject({ type: "unit", might: 3, tags: ["Mech"] });
  });

  it("is playable from the trash for its Flow cost and is banished afterwards", () => {
    const game = makeGame({ p1: { hand: [design.id] } }, realDefs);
    const [spell] = namedIn(game, "p1", "hand", real.id);
    let moved = spell!;
    game.edit((draft) => {
      moved = moveCard(draft, spell!, { zone: "trash", seat: "p1" });
      draft.runePools.p1.energy = 2;
      draft.runePools.p1.power.mind = 1;
    });
    game.apply({ type: "playCard", seat: "p1", cardId: moved });
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.mind).toBe(0);
    expect(mechs(game)).toHaveLength(1);
    expect(namedIn(game, "p1", "banishment", real.id)).toHaveLength(1);
  });
});
