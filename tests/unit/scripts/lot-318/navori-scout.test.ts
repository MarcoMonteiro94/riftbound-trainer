import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, rejectionOf } from "./helpers";

const card = free("Navori Scout");
const rune = def("Mind Rune");
const bolt: CardDefinition = {
  id: "bolt",
  name: "bolt",
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
};
const BOLT_SCRIPT = {
  name: "bolt",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
      { kind: "deal", target: { bound: "target" }, amount: 1 },
    ],
  },
};
const defs = defsOf(card, rune, bolt);
const providers = DEFAULT_RULES.effectProviders;

describe("Navori Scout: [Deflect].", () => {
  it("is registered with Deflect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Navori Scout")).toBe(true);
    expect(CARD_SCRIPTS["Navori Scout"]!.keywords).toEqual([{ id: "deflect" }]);
  });

  it("carries Deflect 1 on the board", () => {
    const game = makeGame({ p1: { base: [card.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", card.id);
    expect(keywordsOf(game.state, game.defs, unit!, providers)).toEqual([
      { id: "deflect", value: 1 },
    ]);
  });

  it("makes the opponent pay 1 Power of any domain more to choose it with a spell", () => {
    const game = makeGame({ p1: { hand: [bolt.id] }, p2: { base: [card.id] } }, defs, [
      BOLT_SCRIPT,
    ]);
    expect(rejectionOf(() => game.play(bolt.id)).code).toBe("cannot_pay_cost");
    expect(game.state.players.p1.hand).toHaveLength(1);
  });

  it("is paid by recycling a rune, and the spell then deals its damage", () => {
    const game = makeGame(
      { p1: { hand: [bolt.id], runes: [rune.id] }, p2: { base: [card.id] } },
      defs,
      [BOLT_SCRIPT],
    );
    const [target] = namedIn(game, "p2", "base", card.id);
    const [paying] = game.state.players.p1.base;
    game.play(bolt.id, { payWith: [{ runeId: paying!, ability: "recycle" }] });
    game.passBoth();
    expect(game.state.cards[target!]!.damage).toBe(1);
  });
});
