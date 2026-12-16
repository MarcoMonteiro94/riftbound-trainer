import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { attack, defsOf, dummy, finishCombat, free, makeGame, namedIn, placeAt } from "./helpers";

const sacred = free("Sacred Protector");
const ally = dummy("ally-one", 1);
const ally2 = dummy("ally-two", 1);
const defender = dummy("seven-defender", 7);
const defs = defsOf(sacred, ally, ally2, defender);

function combatWith(attackers: readonly string[]) {
  const game = makeGame({ p1: { base: attackers }, p2: { base: [defender.id] } }, defs);
  const ids = [...game.state.players.p1.base];
  const [target] = namedIn(game, "p2", "base", defender.id);
  placeAt(game, 0, "p2", [target!]);
  attack(game, ids);
  finishCombat(game);
  return { game };
}

describe("Sacred Protector: I don't deal combat damage unless I'm at a battlefield with exactly one other unit you control.", () => {
  it("is registered with the conditional combat damage restriction", () => {
    expect(CARD_SCRIPTS["Sacred Protector"]!.abilities[0]).toMatchObject({
      kind: "passive",
      condition: { kind: "not" },
      effects: [{ affects: "self", op: { kind: "restriction", action: "dealCombatDamage" } }],
    });
  });

  it("deals no combat damage alone at a battlefield", () => {
    const { game } = combatWith([sacred.id]);
    expect(namedIn(game, "p2", "trash", defender.id)).toHaveLength(0);
  });

  it("deals combat damage with exactly one other friendly unit at the battlefield", () => {
    const { game } = combatWith([sacred.id, ally.id]);
    expect(namedIn(game, "p2", "trash", defender.id)).toHaveLength(1);
  });

  it("deals no combat damage with two other friendly units at the battlefield", () => {
    const { game } = combatWith([sacred.id, ally.id, ally2.id]);
    expect(namedIn(game, "p2", "trash", defender.id)).toHaveLength(0);
  });
});
