import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { cast, defsOf, free, makeGame, namedIn, placeAt, def } from "./helpers";

const unchecked = free("Unchecked Power");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(unchecked, sergeant, def("Mind Rune"));

describe("Unchecked Power: Exhaust all friendly units, then deal 12 to ALL units at battlefields.", () => {
  it("is registered", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Unchecked Power")).toBe(true);
  });

  it("exhausts all friendly units and deals 12 to every unit at every battlefield", () => {
    const game = makeGame(
      {
        p1: { hand: [unchecked.id], base: [sergeant.id, sergeant.id] },
        p2: { base: [sergeant.id, sergeant.id] },
      },
      defs,
    );
    const [allyBase, allyField] = namedIn(game, "p1", "base", sergeant.id);
    const [enemyBase, enemyField] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p1", [allyField!]);
    placeAt(game, 1, "p2", [enemyField!]);
    cast(game, unchecked.id);
    expect(game.state.cards[allyBase!]).toMatchObject({ exhausted: true, damage: 0 });
    expect(namedIn(game, "p1", "base", sergeant.id)).toEqual([allyBase]);
    expect(namedIn(game, "p2", "base", sergeant.id)).toEqual([enemyBase]);
    expect(game.state.cards[enemyBase!]).toMatchObject({ exhausted: false, damage: 0 });
    expect(game.state.cards[allyField!]).toBeUndefined();
    expect(game.state.cards[enemyField!]).toBeUndefined();
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(1);
  });

  it("exhausts friendly units and does nothing to units in bases", () => {
    const game = makeGame(
      {
        p1: { hand: [unchecked.id], base: [sergeant.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    cast(game, unchecked.id);
    expect(game.state.cards[ally!]).toMatchObject({ exhausted: true, damage: 0 });
    expect(game.state.cards[enemy!]).toMatchObject({ exhausted: false, damage: 0 });
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", sergeant.id)).toHaveLength(1);
  });
});
