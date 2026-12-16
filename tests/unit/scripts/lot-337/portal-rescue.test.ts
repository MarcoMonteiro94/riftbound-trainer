import { describe, expect, it } from "vitest";
import { def, defsOf, free, makeGame, namedIn, placeAt, rejectionOf, driveWith } from "./helpers";

const rescue = free("Portal Rescue");
const kadregrin = def("Kadregrin the Infernal");
const poro = free("Daring Poro");
const defs = defsOf(rescue, kadregrin, poro);

describe("Portal Rescue: banish a friendly unit, then play it to base ignoring its cost", () => {
  it("banishes a friendly unit from a battlefield and plays it to base as a new object", () => {
    const game = makeGame(
      { p1: { hand: [rescue.id], base: [kadregrin.id] }, p2: { base: [poro.id] } },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", kadregrin.id);
    placeAt(game, 0, "p1", [unit!]);
    game.play(rescue.id);
    driveWith(game, () => true);
    expect(game.state.cards[unit!]).toBeUndefined();
    expect(namedIn(game, "p2", "base", poro.id)).toHaveLength(1);
    expect(
      game.state.players.p1.base.some((id) => game.state.cards[id]?.defId === kadregrin.id),
    ).toBe(true);
    expect(namedIn(game, "p1", "banishment", kadregrin.id)).toHaveLength(0);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("rejects the play without a friendly unit on the board", () => {
    const game = makeGame({ p1: { hand: [rescue.id] }, p2: { base: [poro.id] } }, defs);
    expect(rejectionOf(() => game.play(rescue.id)).code).toBe("no_legal_targets");
    expect(namedIn(game, "p1", "hand", rescue.id)).toHaveLength(1);
  });
});
