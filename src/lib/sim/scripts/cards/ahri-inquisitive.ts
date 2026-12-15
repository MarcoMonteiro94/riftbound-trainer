import type { CardScript } from "../schema";

/**
 * "When I attack or defend, give an enemy unit here -2 Might this turn, to a
 * minimum of 1 Might." In Combat every unit at the battlefield is designated
 * attacker or defender, so the Combat opening is the trigger.
 */
export const AHRI_INQUISITIVE: CardScript = {
  name: "Ahri - Inquisitive",
  abilities: [
    {
      id: "onCombatGiveMightMin",
      kind: "triggered",
      trigger: { event: "combatStarted", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy", location: "here" },
            count: { exact: 1 },
            bind: "enemy",
          },
          {
            kind: "giveMight",
            target: { bound: "enemy" },
            amount: -2,
            duration: "thisTurn",
            min: 1,
          },
        ],
      },
    },
  ],
};
