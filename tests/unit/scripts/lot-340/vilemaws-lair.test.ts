import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { becomeField, defsOf, free, makeGame, namedIn, placeAt, rejectionOf } from "./helpers";

const lair = free("Vilemaw's Lair");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(lair, poro, sergeant);

describe("Vilemaw's Lair: Units can't move from here to base.", () => {
  it("is registered with the local moveToBase restriction", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Vilemaw's Lair")).toBe(true);
    expect(CARD_SCRIPTS["Vilemaw's Lair"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", location: "here" },
          op: { kind: "restriction", action: "moveToBase" },
        },
      ],
    });
  });

  it("stops a unit here from Standard Moving to its base", () => {
    const game = makeGame({ p1: { base: [poro.id] }, p2: { base: [sergeant.id] } }, defs);
    becomeField(game, 0, "Vilemaw's Lair", "p1");
    const [unitId] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [unitId!]);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "standardMove",
          seat: "p1",
          unitIds: [unitId!],
          destination: { kind: "base", seat: "p1" },
        }),
      ).code,
    ).toBe("restricted");
    expect(game.state.battlefields[0]!.units).toContain(unitId);
  });

  it("allows a unit at another battlefield to move to its base", () => {
    const game = makeGame({ p1: { base: [poro.id] }, p2: { base: [sergeant.id] } }, defs);
    becomeField(game, 0, "Vilemaw's Lair", "p1");
    const [unitId] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 1, "p1", [unitId!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unitId!],
      destination: { kind: "base", seat: "p1" },
    });
    expect(game.state.players.p1.base).toContain(unitId);
  });
});
