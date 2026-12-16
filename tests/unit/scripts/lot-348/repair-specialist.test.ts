import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordValue } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  defsOf,
  free,
  makeGame,
  mightOf,
  namedIn,
  placeAt,
  resolveAll,
  type Game,
} from "./helpers";

const providers = DEFAULT_RULES.effectProviders;
const repair = free("Repair Specialist");
const machete = free("Hunter's Machete");
const poro = free("Daring Poro");
const defs = defsOf(repair, machete, poro);

function assaultOf(game: Game, id: string) {
  return keywordValue(game.state, game.defs, id as never, "assault", providers);
}

describe("Repair Specialist: I have [Assault] equal to the number of gear you control.", () => {
  it("is registered with a passive that grants Assault equal to friendly gear count", () => {
    expect(CARD_SCRIPTS["Repair Specialist"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "grantKeyword",
            keyword: {
              id: "assault",
              value: { countOf: { type: "gear", controller: "friendly" } },
            },
          },
        },
      ],
    });
  });

  it("has Assault equal to the friendly gear count, ignoring enemy gear, and adds it while attacking", () => {
    const game = makeGame(
      {
        p1: { base: [repair.id, machete.id, machete.id] },
        p2: { base: [machete.id, poro.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", repair.id);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p2", [enemy!]);
    expect(assaultOf(game, unit!)).toBe(2);
    attack(game, [unit!]);
    expect(mightOf(game, unit!)).toBe(5);
    resolveAll(game);
  });

  it("has no Assault without friendly gear and updates when gear leaves", () => {
    const game = makeGame(
      { p1: { base: [repair.id, machete.id] }, p2: { base: [machete.id] } },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", repair.id);
    const [ownGear] = namedIn(game, "p1", "base", machete.id);
    expect(assaultOf(game, unit!)).toBe(1);
    game.edit((draft) => {
      draft.players.p1.trash.push(ownGear!);
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== ownGear!);
    });
    expect(assaultOf(game, unit!)).toBe(0);
    expect(mightOf(game, unit!)).toBe(3);
  });
});
