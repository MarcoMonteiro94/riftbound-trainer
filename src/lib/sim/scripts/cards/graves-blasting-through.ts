import type { CardScript } from "../schema";

/**
 * "When I attack or defend, deal damage equal to my Might to all enemy units
 * here. I don't deal combat damage."
 */
export const GRAVES_BLASTING_THROUGH: CardScript = {
  name: "Graves - Blasting Through",
  abilities: [
    {
      id: "onCombatDealMightToEnemyUnitsHere",
      kind: "triggered",
      trigger: { event: "combatStarted", filter: { self: true } },
      effect: {
        kind: "deal",
        target: { type: "unit", controller: "enemy", location: "here" },
        amount: { mightOf: "self" },
      },
    },
    {
      id: "noCombatDamage",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "restriction", action: "dealCombatDamage" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
