import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll } from "./helpers";

const ruination = free("The Ruination");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const cull = free("Cull");
const defs = defsOf(ruination, poro, sergeant, cull);

describe("The Ruination: Kill all units.", () => {
  it("is registered with the kill every unit effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "The Ruination")).toBe(true);
    expect(CARD_SCRIPTS["The Ruination"]!.effect).toEqual({
      kind: "kill",
      target: { type: "unit" },
    });
  });

  it("kills every unit at bases and battlefields and leaves gears alone", () => {
    const game = makeGame(
      {
        p1: { hand: [ruination.id], base: [poro.id, sergeant.id, cull.id] },
        p2: { base: [poro.id, sergeant.id] },
      },
      defs,
    );
    const [poroBase] = namedIn(game, "p1", "base", poro.id);
    const [sergeantBase] = namedIn(game, "p1", "base", sergeant.id);
    const [gear] = namedIn(game, "p1", "base", cull.id);
    const [enemyPoro] = namedIn(game, "p2", "base", poro.id);
    const [enemySergeant] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p1", [poroBase!]);
    placeAt(game, 0, "p2", [enemyPoro!]);
    game.play(ruination.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(1);
    for (const gone of [poroBase!, sergeantBase!, enemyPoro!, enemySergeant!]) {
      expect(game.state.cards[gone]).toBeUndefined();
    }
    expect(namedIn(game, "p1", "base", cull.id)).toEqual([gear]);
    expect(game.state.battlefields[0]!.units).toEqual([]);
  });

  it("resolves harmlessly with no units on the board", () => {
    const game = makeGame({ p1: { hand: [ruination.id] } }, defs);
    game.play(ruination.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", ruination.id)).toHaveLength(1);
  });
});
