import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, rejectionOf, resolveAll } from "./helpers";

const harvest = free("Soul Harvest");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(harvest, poro, sergeant);

describe("Soul Harvest: Kill a unit at a battlefield with 3 Might or less.", () => {
  it("is registered with the battlefield Might filter and kill", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Soul Harvest")).toBe(true);
    expect(CARD_SCRIPTS["Soul Harvest"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", location: "battlefield", might: { op: "lte", value: 3 } },
          count: { exact: 1 },
          bind: "target",
        },
        { kind: "kill", target: { bound: "target" } },
      ],
    });
  });

  it("kills a unit at a battlefield with 3 Might or less and leaves the others alone", () => {
    const game = makeGame(
      {
        p1: { hand: [harvest.id], base: [poro.id, poro.id] },
        p2: { base: [sergeant.id, poro.id] },
      },
      defs,
    );
    const [low] = namedIn(game, "p1", "base", poro.id);
    const [baseLow] = namedIn(game, "p1", "base", poro.id).filter((id) => id !== low);
    const [high] = namedIn(game, "p2", "base", sergeant.id);
    const [enemyBase] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p1", [low!]);
    placeAt(game, 0, "p2", [high!]);
    game.play(harvest.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    expect(game.state.cards[low!]).toBeUndefined();
    expect(namedIn(game, "p1", "base", poro.id)).toEqual([baseLow]);
    expect(game.state.battlefields[0]!.units).toEqual([high]);
    expect(namedIn(game, "p2", "base", sergeant.id)).toHaveLength(0);
    expect(namedIn(game, "p2", "base", poro.id)).toEqual([enemyBase]);
  });

  it("cannot target a unit at base or a Might 4+ unit", () => {
    const game = makeGame(
      {
        p1: { hand: [harvest.id], base: [poro.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [high] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [high!]);
    expect(rejectionOf(() => game.play(harvest.id)).code).toBe("no_legal_targets");
  });
});
