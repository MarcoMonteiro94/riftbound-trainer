import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, optionalChoicesOf } from "@/lib/sim/engine";
import { defsOf, free, makeGame, namedIn, pingSpell, placeAt } from "./helpers";
import { unitDef } from "../lot-351/helpers";

const lux = free("Lux - Light of Demacia");
const a = unitDef("lot589-a", 2, { domains: ["order"] });
const b = unitDef("lot589-b", 2, { domains: ["order"] });
const defs = defsOf(lux, pingSpell, a, b);

function stage(units: number) {
  const game = makeGame(
    { p1: { legend: lux.id, hand: [pingSpell.id], base: Array<string>(units).fill(a.id) } },
    defs,
  );
  const ids = namedIn(game, "p1", "base", a.id);
  placeAt(game, 0, "p1", ids);
  const [spell] = namedIn(game, "p1", "hand", pingSpell.id);
  return { game, spell: spell!, bf: game.state.battlefields[0]!.card };
}

const repeats = (game: ReturnType<typeof stage>["game"], spell: string) =>
  optionalChoicesOf(game.state, game.defs, spell as never, DEFAULT_RULES.effectProviders).filter(
    (choice) => choice.keyword === "repeat",
  );

const startShowdown = (game: ReturnType<typeof stage>["game"], bf: string, united: boolean) =>
  game.edit((draft) => {
    draft.showdown = {
      battlefield: bf as never,
      kind: "nonCombat",
      focus: "p1",
      focusPasses: [],
      combat: null,
      united: united ? ["p1"] : [],
    };
  });

describe("Lux - Light of Demacia: spells have [Repeat] 2 + rainbow during a [United] showdown", () => {
  it("gives no Repeat outside a showdown", () => {
    const { game, spell } = stage(2);
    expect(repeats(game, spell)).toHaveLength(0);
  });

  it("gives the spell Repeat in a showdown that began with 2+ friendly units", () => {
    const { game, spell, bf } = stage(2);
    startShowdown(game, bf, true);
    const [choice] = repeats(game, spell);
    expect(choice?.cost).toEqual({ energy: 2, power: ["A"] });
  });

  it("gives nothing in a showdown that began without [United]", () => {
    const { game, spell, bf } = stage(1);
    startShowdown(game, bf, false);
    expect(repeats(game, spell)).toHaveLength(0);
  });
});
