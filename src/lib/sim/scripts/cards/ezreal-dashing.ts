import type { CardScript } from "../schema";

/**
 * "When I attack or defend, deal damage equal to my Might to an enemy unit
 * here. I don't deal combat damage. :rb_rune_mind:: [Action] — Move me to your
 * base."
 */
export const EZREAL_DASHING: CardScript = {
  name: "Ezreal - Dashing",
  abilities: [
    {
      id: "onCombatDealMight",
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
          { kind: "deal", target: { bound: "enemy" }, amount: { mightOf: "self" } },
        ],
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
    {
      id: "moveToBase",
      kind: "activated",
      keywords: [{ id: "action" }],
      cost: { power: ["mind"] },
      effect: { kind: "move", units: "self", to: "base" },
    },
  ],
};
