import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { attack, defsOf, dummy, free, makeGame, namedIn, placeAt, resolveAll } from "./helpers";

const barrage = free("Cannon Barrage");
const attacker = dummy("attacker", 5);
const defenderA = dummy("defender-a", 5);
const defenderB = dummy("defender-b", 5);
const bystander = dummy("bystander", 5);
const defs = defsOf(barrage, attacker, defenderA, defenderB, bystander);

describe("Cannon Barrage: [Reaction] Deal 2 to all enemy units in combat.", () => {
  it("is registered with the global combat filter", () => {
    expect(CARD_SCRIPTS["Cannon Barrage"]!.effect).toEqual({
      kind: "deal",
      target: { type: "unit", controller: "enemy", inCombat: true },
      amount: 2,
    });
  });

  it("deals 2 to every enemy unit in combat and nothing else", () => {
    const game = makeGame(
      {
        p1: { hand: [barrage.id], base: [attacker.id] },
        p2: { base: [defenderA.id, defenderB.id, bystander.id] },
      },
      defs,
    );
    const [attackerId] = namedIn(game, "p1", "base", attacker.id);
    const [a, b] = namedIn(game, "p2", "base", defenderA.id).concat(
      namedIn(game, "p2", "base", defenderB.id),
    );
    const [away] = namedIn(game, "p2", "base", bystander.id);
    placeAt(game, 0, "p2", [a!, b!]);
    attack(game, [attackerId!]);
    expect(game.state.showdown).not.toBeNull();

    game.play(barrage.id);
    resolveAll(game);

    expect(game.state.cards[a!]!.damage).toBe(2);
    expect(game.state.cards[b!]!.damage).toBe(2);
    expect(game.state.cards[away!]!.damage).toBe(0);
    expect(game.state.cards[attackerId!]!.damage).toBe(0);
  });

  it("does nothing when no enemy unit is in combat (enemy units in a base are not in combat)", () => {
    const game = makeGame(
      {
        p1: { hand: [barrage.id], base: [attacker.id] },
        p2: { base: [defenderA.id] },
      },
      defs,
    );
    const [enemy] = namedIn(game, "p2", "base", defenderA.id);
    game.play(barrage.id);
    resolveAll(game);
    expect(game.state.cards[enemy!]!.damage).toBe(0);
    expect(namedIn(game, "p1", "trash", barrage.id)).toHaveLength(1);
  });
});
