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
} from "./helpers";

const vanguard = free("Dauntless Vanguard");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(vanguard, sergeant);

describe("Dauntless Vanguard: You may play me to an occupied enemy battlefield.", () => {
  it("is registered with a permission over occupied enemy battlefields", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Dauntless Vanguard")).toBe(true);
    expect(CARD_SCRIPTS["Dauntless Vanguard"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "permission",
            toLocation: "battlefield",
            occupiedBy: "enemy",
            types: ["unit"],
          },
        },
      ],
    });
  });

  it("is played to a battlefield occupied by an enemy unit", () => {
    const game = makeGame({ p1: { hand: [vanguard.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    game.play(vanguard.id, {
      location: { kind: "battlefield", id: field(game, 0).card },
    });
    resolveAll(game);
    expect(field(game, 0).units.some((id) => game.state.cards[id]!.defId === vanguard.id)).toBe(
      true,
    );
  });

  it("rejects an enemy-controlled battlefield with no enemy unit", () => {
    const game = makeGame({ p1: { hand: [vanguard.id] }, p2: { base: [sergeant.id] } }, defs);
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p2";
    });
    expect(
      rejectionOf(() =>
        game.play(vanguard.id, {
          location: { kind: "battlefield", id: field(game, 0).card },
        }),
      ).code,
    ).toBe("invalid_location");
  });
});
