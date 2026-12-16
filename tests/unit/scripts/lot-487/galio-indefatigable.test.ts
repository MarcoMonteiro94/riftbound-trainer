import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { attack, defsOf, dummy, finishCombat, free, makeGame, namedIn, placeAt } from "./helpers";

const galio = free("Galio - Indefatigable");
const weak = dummy("weak-defender", 2);
const sturdy = dummy("sturdy-defender", 5);
const killer = dummy("killer-defender", 7);
const ally = dummy("ally-attacker", 3);
const defs = defsOf(galio, weak, sturdy, killer, ally);

function combatOf(attackers: readonly string[], defenderId: string) {
  const game = makeGame({ p1: { base: attackers }, p2: { base: [defenderId] } }, defs);
  const attackerIds = [...game.state.players.p1.base];
  const [defender] = namedIn(game, "p2", "base", defenderId);
  placeAt(game, 0, "p2", [defender!]);
  attack(game, attackerIds);
  finishCombat(game);
  return { game, attackerIds, defender: defender! };
}

describe("Galio - Indefatigable: [Deflect], [Tank], I don't deal combat damage.", () => {
  it("is registered with Deflect, Tank and the combat damage restriction", () => {
    expect(CARD_SCRIPTS["Galio - Indefatigable"]!.keywords).toEqual([
      { id: "deflect" },
      { id: "tank" },
    ]);
    expect(CARD_SCRIPTS["Galio - Indefatigable"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [{ affects: "self", op: { kind: "restriction", action: "dealCombatDamage" } }],
    });
  });

  it("deals no combat damage on its own, so the defender survives", () => {
    const { game } = combatOf([galio.id], weak.id);
    expect(namedIn(game, "p2", "trash", weak.id)).toHaveLength(0);
  });

  it("still takes combat damage and dies to lethal damage", () => {
    const { game } = combatOf([galio.id], killer.id);
    expect(namedIn(game, "p1", "trash", galio.id)).toHaveLength(1);
  });

  it("only allies add to its side's total: 3 damage is not lethal to a 5 Might defender", () => {
    const { game } = combatOf([galio.id, ally.id], sturdy.id);
    expect(namedIn(game, "p2", "trash", sturdy.id)).toHaveLength(0);
  });
});
