import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  defsOf,
  field,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
} from "../lot-319/helpers";

const rengar = free("Rengar - Pouncing");
const attacker = free("Vanguard Sergeant");
const defender = free("Daring Poro");
const other = free("Vanguard Sergeant");
const defs = defsOf(rengar, attacker, defender, other);

function combat() {
  const game = makeGame(
    {
      p1: { hand: [rengar.id], base: [attacker.id] },
      p2: { base: [defender.id, other.id] },
    },
    defs,
  );
  const [mine] = namedIn(game, "p1", "base", attacker.id);
  const [theirDefender, theirOther] = namedIn(game, "p2", "base", defender.id).concat(
    namedIn(game, "p2", "base", other.id),
  );
  placeAt(game, 0, "p2", [theirDefender!]);
  placeAt(game, 1, "p2", [theirOther!]);
  attack(game, [mine!]);
  resolveAll(game);
  return { game, mine: mine! };
}

describe("Rengar - Pouncing: I can be played to a battlefield you're attacking.", () => {
  it("is registered with Reaction, Assault 2 and the attacked-battlefield permission", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Rengar - Pouncing")).toBe(true);
    expect(CARD_SCRIPTS["Rengar - Pouncing"]!.keywords).toEqual([{ id: "assault", value: 2 }]);
    expect(CARD_SCRIPTS["Rengar - Pouncing"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "permission",
            toLocation: "battlefield",
            attackingBattlefield: true,
            types: ["unit"],
          },
        },
      ],
    });
  });

  it("can be played during the Combat to the battlefield you are attacking", () => {
    const { game } = combat();
    expect(game.state.showdown?.kind).toBe("combat");
    game.play(rengar.id, { location: { kind: "battlefield", id: field(game, 0).card } });
    resolveAll(game);
    expect(field(game, 0).units.map((id) => game.state.cards[id]!.defId)).toContain(rengar.id);
  });

  it("rejects any other enemy-occupied battlefield", () => {
    const { game } = combat();
    expect(
      rejectionOf(() =>
        game.play(rengar.id, { location: { kind: "battlefield", id: field(game, 1).card } }),
      ).code,
    ).toBe("invalid_location");
  });

  it("rejects the permission outside the Combat, even to an occupied enemy battlefield", () => {
    const game = makeGame(
      {
        p1: { hand: [rengar.id] },
        p2: { base: [defender.id] },
      },
      defs,
    );
    const [foe] = namedIn(game, "p2", "base", defender.id);
    placeAt(game, 0, "p2", [foe!]);
    expect(
      rejectionOf(() =>
        game.play(rengar.id, { location: { kind: "battlefield", id: field(game, 0).card } }),
      ).code,
    ).toBe("invalid_location");
  });
});
