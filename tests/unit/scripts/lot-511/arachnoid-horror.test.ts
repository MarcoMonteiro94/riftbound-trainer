import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  field,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const arachnoid = free("Arachnoid Horror");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(arachnoid, sergeant, poro);

const battlefield = (game: Game, index: 0 | 1 = 0) => ({
  kind: "battlefield" as const,
  id: field(game, index).card,
});

describe("Arachnoid Horror: play to an occupied battlefield if an enemy unit is alone there.", () => {
  it("is registered with Hunt 2 and the self and friendly-unit permissions", () => {
    expect(CARD_SCRIPTS["Arachnoid Horror"]!.keywords).toEqual([{ id: "hunt", value: 2 }]);
    expect(CARD_SCRIPTS["Arachnoid Horror"]!.abilities).toMatchObject([
      {
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: {
              kind: "permission",
              toLocation: "battlefield",
              battlefieldContains: { type: "unit", controller: "enemy", alone: true },
            },
          },
        ],
      },
      {
        kind: "passive",
        effects: [
          {
            affects: { player: "you" },
            op: {
              kind: "permission",
              toLocation: "battlefield",
              types: ["unit"],
              battlefieldContains: { type: "unit", controller: "enemy", alone: true },
            },
          },
        ],
      },
    ]);
  });

  it("can be played to a battlefield where an enemy unit is alone", () => {
    const game = makeGame({ p1: { hand: [arachnoid.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    game.play(arachnoid.id, { location: battlefield(game) });
    resolveAll(game);
    expect(field(game, 0).units.some((id) => game.state.cards[id]!.defId === arachnoid.id)).toBe(
      true,
    );
  });

  it("can still be played to its Base (the permission is optional)", () => {
    const game = makeGame({ p1: { hand: [arachnoid.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    game.play(arachnoid.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", arachnoid.id)).toHaveLength(1);
  });

  it("rejects a battlefield where no enemy unit is alone", () => {
    const two = makeGame(
      { p1: { hand: [arachnoid.id] }, p2: { base: [sergeant.id, poro.id] } },
      defs,
    );
    const enemies = [
      ...namedIn(two, "p2", "base", sergeant.id),
      ...namedIn(two, "p2", "base", poro.id),
    ];
    placeAt(two, 0, "p2", enemies);
    expect(rejectionOf(() => two.play(arachnoid.id, { location: battlefield(two) }))).toMatchObject(
      { code: "invalid_location" },
    );

    const friendlyOnly = makeGame({ p1: { hand: [arachnoid.id], base: [sergeant.id] } }, defs);
    const [mine] = namedIn(friendlyOnly, "p1", "base", sergeant.id);
    placeAt(friendlyOnly, 0, "p2", [mine!]);
    expect(
      rejectionOf(() => friendlyOnly.play(arachnoid.id, { location: battlefield(friendlyOnly) })),
    ).toMatchObject({ code: "invalid_location" });
  });

  it("lets another friendly unit be played to a battlefield where an enemy is alone", () => {
    const game = makeGame(
      { p1: { hand: [arachnoid.id, sergeant.id] }, p2: { base: [poro.id] } },
      defs,
    );
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p2", [enemy!]);
    game.play(arachnoid.id);
    resolveAll(game);
    game.play(sergeant.id, { location: battlefield(game) });
    resolveAll(game);
    expect(field(game, 0).units.some((id) => game.state.cards[id]!.defId === sergeant.id)).toBe(
      true,
    );
  });

  it("does not grant the friendly-unit permission before Arachnoid Horror is on the board", () => {
    const game = makeGame(
      { p1: { hand: [arachnoid.id, sergeant.id] }, p2: { base: [poro.id] } },
      defs,
    );
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p2", [enemy!]);
    expect(
      rejectionOf(() => game.play(sergeant.id, { location: battlefield(game) })),
    ).toMatchObject({ code: "invalid_location" });
  });

  it("does not let the enemy use the friendly-unit permission", () => {
    const game = makeGame(
      { p1: { base: [arachnoid.id, sergeant.id] }, p2: { hand: [poro.id] } },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p1", [mine!]);
    game.edit((draft) => {
      draft.chain.priority = "p2";
      draft.turn.turnPlayer = "p2";
    });
    expect(
      rejectionOf(() => game.play(poro.id, { seat: "p2", location: battlefield(game) })),
    ).toMatchObject({ code: "invalid_location" });
  });
});
