import { describe, expect, it } from "vitest";
import { legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, rejectionOf } from "./helpers";

const minotaur = free("Minotaur Reckoner");
const poro = free("Daring Poro");
const defs = defsOf(minotaur, poro);

describe("Minotaur Reckoner: Units can't move to base.", () => {
  it("is registered with the global unit moveToBase restriction", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Minotaur Reckoner")).toBe(true);
    expect(CARD_SCRIPTS["Minotaur Reckoner"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: { type: "unit" },
          op: { kind: "restriction", action: "moveToBase" },
        },
      ],
    });
  });

  it("stops friendly and enemy units from moving to base, but still allows moving to a battlefield", () => {
    const game = makeGame(
      {
        p1: { base: [minotaur.id, poro.id] },
        p2: { base: [poro.id] },
      },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", minotaur.id);
    const [ally] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 1, "p1", [ally!]);
    placeAt(game, 1, "p2", [enemy!]);

    const baseMoves = legalIntents(game.state, "p1", game.defs).filter(
      (intent) =>
        intent.type === "standardMove" &&
        (intent.unitIds.includes(ally!) || intent.unitIds.includes(mine!)) &&
        intent.destination.kind === "base",
    );
    expect(baseMoves).toEqual([]);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "standardMove",
          seat: "p1",
          unitIds: [ally!],
          destination: { kind: "base", seat: "p1" },
        }),
      ).code,
    ).toBe("restricted");

    // The opponent's unit at a battlefield also cannot move to base.
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    expect(
      rejectionOf(() =>
        game.apply({
          type: "standardMove",
          seat: "p2",
          unitIds: [enemy!],
          destination: { kind: "base", seat: "p2" },
        }),
      ).code,
    ).toBe("restricted");

    game.edit((draft) => {
      draft.turn.turnPlayer = "p1";
      draft.chain.priority = "p1";
    });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [mine!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    expect(game.state.battlefields[0]!.units).toContain(mine);
  });
});
