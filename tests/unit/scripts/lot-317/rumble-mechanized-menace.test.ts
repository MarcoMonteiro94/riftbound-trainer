import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, type Game } from "./helpers";

const rumble = free("Rumble - Mechanized Menace");
const jammer = free("Gem Jammer"); // Mech
const sergeant = free("Vanguard Sergeant"); // not a Mech
const defs = defsOf(rumble, jammer, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const hasShield = (game: Game, id: string) =>
  keywordsOf(game.state, game.defs, id as never, providers).some((k) => k.id === "shield");

describe("Rumble - Mechanized Menace: Your Mechs have [Shield].", () => {
  it("is registered with the passive", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Rumble - Mechanized Menace")).toBe(true);
    expect(CARD_SCRIPTS["Rumble - Mechanized Menace"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        expect.objectContaining({
          affects: { type: "unit", controller: "friendly", tags: ["Mech"] },
          op: { kind: "grantKeyword", keyword: { id: "shield" } },
        }),
      ],
    });
  });

  it("gives Shield to friendly Mechs only", () => {
    const game = makeGame(
      {
        p1: { legend: rumble.id, base: [jammer.id, sergeant.id] },
        p2: { base: [jammer.id] },
      },
      defs,
      [],
    );
    const [myMech] = namedIn(game, "p1", "base", jammer.id);
    const [theirMech] = namedIn(game, "p2", "base", jammer.id);
    const [myOther] = namedIn(game, "p1", "base", sergeant.id);
    expect(hasShield(game, myMech!)).toBe(true);
    expect(hasShield(game, theirMech!)).toBe(false);
    expect(hasShield(game, myOther!)).toBe(false);
    // Shield adds +1 Might while the Mech is a defender.
    placeAt(game, 0, "p1", [myMech!, myOther!]);
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.showdown = {
        battlefield: game.state.battlefields[0]!.card,
        kind: "combat",
        focus: "p1",
        focusPasses: [],
        combat: {
          attacker: "p2",
          defender: "p1",
          designations: { [myMech!]: "defender", [myOther!]: "defender" },
          step: "showdown",
        },
      };
    });
    expect(getMight(game.state, game.defs, myMech!, providers)).toBe(3);
    expect(getMight(game.state, game.defs, myOther!, providers)).toBe(4);
  });
});
