import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  conquerWith,
  defsOf,
  field,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
} from "../lot-319/helpers";

const grimwyrm = free("Perched Grimwyrm");
const scout = free("Vanguard Sergeant");
const defs = defsOf(grimwyrm, scout);

describe("Perched Grimwyrm: Play me only to a battlefield you conquered this turn.", () => {
  it("is registered with the exclusive conquered-battlefield permission", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Perched Grimwyrm")).toBe(true);
    expect(CARD_SCRIPTS["Perched Grimwyrm"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "permission",
            toLocation: "battlefield",
            conqueredThisTurn: true,
            only: true,
            types: ["unit"],
          },
        },
      ],
    });
  });

  it("can be played to a battlefield conquered this turn", () => {
    const game = makeGame({ p1: { hand: [grimwyrm.id], base: [scout.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", scout.id);
    conquerWith(game, [unit!]);
    resolveAll(game);
    const fought = field(game, 0).card;
    expect(game.state.conqueredThisTurn.p1).toEqual([fought]);
    expect(game.state.scoredThisTurn.p1).toEqual([fought]);

    game.play(grimwyrm.id, { location: { kind: "battlefield", id: fought } });
    resolveAll(game);
    expect(field(game, 0).units.map((id) => game.state.cards[id]!.defId)).toContain(grimwyrm.id);
  });

  it("cannot be played to the Base or to any other battlefield, even one you control", () => {
    const game = makeGame({ p1: { hand: [grimwyrm.id], base: [scout.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", scout.id);
    conquerWith(game, [unit!]);
    resolveAll(game);
    game.edit((draft) => {
      draft.battlefields[1]!.controller = "p1";
    });
    expect(
      rejectionOf(() => game.play(grimwyrm.id, { location: { kind: "base", seat: "p1" } })).code,
    ).toBe("invalid_location");
    expect(
      rejectionOf(() =>
        game.play(grimwyrm.id, {
          location: { kind: "battlefield", id: field(game, 1).card },
        }),
      ).code,
    ).toBe("invalid_location");
  });

  it("resets the conquered battlefields when the next turn begins", () => {
    const game = makeGame({ p1: { base: [scout.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", scout.id);
    conquerWith(game, [unit!]);
    resolveAll(game);
    expect(game.state.conqueredThisTurn.p1).toHaveLength(1);
    game.apply({ type: "endTurn", seat: "p1" });
    expect(game.state.conqueredThisTurn.p1).toEqual([]);
  });
  it("cannot be played anywhere before conquering a battlefield", () => {
    const game = makeGame({ p1: { hand: [grimwyrm.id] } }, defs);
    expect(
      rejectionOf(() => game.play(grimwyrm.id, { location: { kind: "base", seat: "p1" } })).code,
    ).toBe("invalid_location");
    expect(
      rejectionOf(() =>
        game.play(grimwyrm.id, {
          location: { kind: "battlefield", id: field(game, 0).card },
        }),
      ).code,
    ).toBe("invalid_location");
  });
});
