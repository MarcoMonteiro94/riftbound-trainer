import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll } from "./helpers";

const card = free("Laurent Duelist");
const defender = free("Vanguard Sergeant");
const defs = defsOf(card, defender);
const providers = DEFAULT_RULES.effectProviders;

describe("Laurent Duelist: [Assault 2].", () => {
  it("is registered with Assault 2", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Laurent Duelist")).toBe(true);
    expect(CARD_SCRIPTS["Laurent Duelist"]!.keywords).toEqual([{ id: "assault", value: 2 }]);
  });

  it("has +2 Might while it is an attacker and not while defending", () => {
    const game = makeGame({ p1: { base: [card.id] }, p2: { base: [defender.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", card.id);
    const [other] = namedIn(game, "p2", "base", defender.id);
    expect(keywordsOf(game.state, game.defs, unit!, providers)).toEqual([
      { id: "assault", value: 2 },
    ]);
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(3);
    placeAt(game, 0, "p2", [other!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(5);
  });

  it("keeps its printed Might while not in combat", () => {
    const game = makeGame({ p1: { base: [card.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", card.id);
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(3);
  });
});
