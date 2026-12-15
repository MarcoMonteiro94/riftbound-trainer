import type { CardScript } from "../schema";

/**
 * "When I attack or defend, give one of your other units here +3 [Might] and
 * [Tank] this turn."
 */
export const YUUMI_MAGICAL_CAT: CardScript = {
  name: "Yuumi - Magical Cat",
  abilities: [
    {
      id: "onAttackBuffAlly",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly", location: "here", self: false },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "giveMight", target: { bound: "unit" }, amount: 3, duration: "thisTurn" },
          {
            kind: "grantKeyword",
            target: { bound: "unit" },
            keyword: "tank",
            duration: "thisTurn",
          },
        ],
      },
    },
    {
      id: "onDefendBuffAlly",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "defender", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly", location: "here", self: false },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "giveMight", target: { bound: "unit" }, amount: 3, duration: "thisTurn" },
          {
            kind: "grantKeyword",
            target: { bound: "unit" },
            keyword: "tank",
            duration: "thisTurn",
          },
        ],
      },
    },
  ],
};
