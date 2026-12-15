import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, toBase, type Game } from "./helpers";

const allay = free("Allay, Eager Admirer");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(allay, poro, sergeant);
const providers = DEFAULT_RULES.effectProviders;

const deflect = (game: Game, id: CardInstanceId) =>
  hasKeyword(game.state, game.defs, id, "deflect", providers);

describe("Allay, Eager Admirer: [Deflect]. While I'm at a battlefield, your other units here have [Deflect].", () => {
  it("is registered with Deflect and the battlefield passive", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Allay, Eager Admirer")).toBe(true);
    expect(CARD_SCRIPTS["Allay, Eager Admirer"]!.keywords).toEqual([{ id: "deflect" }]);
    expect(CARD_SCRIPTS["Allay, Eager Admirer"]!.abilities[0]).toMatchObject({
      kind: "passive",
      condition: { kind: "source", filter: { location: "battlefield" } },
      effects: [
        {
          affects: {
            type: "unit",
            controller: "friendly",
            location: "here",
            not: { self: true },
          },
          op: { kind: "grantKeyword", keyword: { id: "deflect" } },
          duration: "whileSourceOnBoard",
        },
      ],
    });
  });

  it("gives [Deflect] to your other units at its battlefield, not to enemies or units elsewhere", () => {
    const game = makeGame(
      {
        p1: { base: [allay.id, poro.id, sergeant.id] },
        p2: { base: [poro.id] },
      },
      defs,
    );
    const [allayId] = namedIn(game, "p1", "base", allay.id);
    const [otherHere] = namedIn(game, "p1", "base", poro.id);
    const [atBase] = namedIn(game, "p1", "base", sergeant.id);
    const [enemyHere] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p1", [allayId!, otherHere!]);
    placeAt(game, 0, "p2", [enemyHere!]);
    expect(deflect(game, allayId!)).toBe(true);
    expect(deflect(game, otherHere!)).toBe(true);
    expect(deflect(game, atBase!)).toBe(false);
    expect(deflect(game, enemyHere!)).toBe(false);

    toBase(game, allayId!);
    expect(deflect(game, otherHere!)).toBe(false);
  });
});
