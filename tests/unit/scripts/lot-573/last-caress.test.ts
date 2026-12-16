import { describe, expect, it } from "vitest";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, unitDef } from "./helpers";

const caress = free("Last Caress");
const walker = unitDef("caress-walker", 2);
const defs = defsOf(caress, walker);

const field = (game: ReturnType<typeof makeGame>, index: 0 | 1) =>
  game.state.battlefields[index]!.card;

describe("Last Caress: the next unit you play this turn can go to any battlefield and gets a Buff.", () => {
  it("lets the next unit enter an uncontrolled battlefield with a Buff", () => {
    const game = makeGame({ p1: { hand: [caress.id, walker.id, walker.id] } }, defs);
    game.play(caress.id);
    resolveAll(game);
    game.play(walker.id, { location: { kind: "battlefield", id: field(game, 1) } });
    resolveAll(game);
    const placed = game.state.battlefields[1]!.units;
    expect(placed).toHaveLength(1);
    expect(game.state.cards[placed[0]!]!.counters?.buff ?? 0).toBe(1);
  });

  it("applies only to the next unit", () => {
    const game = makeGame({ p1: { hand: [caress.id, walker.id, walker.id] } }, defs);
    game.play(caress.id);
    resolveAll(game);
    game.play(walker.id, { location: { kind: "battlefield", id: field(game, 1) } });
    resolveAll(game);
    const error = rejectionOf(() =>
      game.play(walker.id, { location: { kind: "battlefield", id: field(game, 0) } }),
    );
    expect(error.code).toBeDefined();
    expect(namedIn(game, "p1", "hand", walker.id)).toHaveLength(1);
  });

  it("without it a unit cannot be played to a battlefield", () => {
    const game = makeGame({ p1: { hand: [walker.id] } }, defs);
    const error = rejectionOf(() =>
      game.play(walker.id, { location: { kind: "battlefield", id: field(game, 1) } }),
    );
    expect(error.code).toBeDefined();
  });
});
