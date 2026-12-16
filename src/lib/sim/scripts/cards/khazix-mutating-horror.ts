import type { CardScript } from "../schema";

/**
 * "[Ambush]. When I attack or defend, if an enemy unit is alone here, give me
 * +2 :rb_might: this turn and gain 2 XP."
 */
export const KHAZIX_MUTATING_HORROR: CardScript = {
  name: "Kha'Zix - Mutating Horror",
  abilities: [
    {
      id: "onAttackAloneEnemyHere",
      kind: "triggered",
      trigger: {
        event: "combatStarted",
        role: "attacker",
        filter: { self: true },
        condition: {
          kind: "count",
          filter: { type: "unit", controller: "enemy", location: "here", alone: true },
          compare: { op: "gte", value: 1 },
        },
      },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
          { kind: "gainXp", amount: 2 },
        ],
      },
    },
    {
      id: "onDefendAloneEnemyHere",
      kind: "triggered",
      trigger: {
        event: "combatStarted",
        role: "defender",
        filter: { self: true },
        condition: {
          kind: "count",
          filter: { type: "unit", controller: "enemy", location: "here", alone: true },
          compare: { op: "gte", value: 1 },
        },
      },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
          { kind: "gainXp", amount: 2 },
        ],
      },
    },
  ],
  keywords: [{ id: "ambush" }],
};
