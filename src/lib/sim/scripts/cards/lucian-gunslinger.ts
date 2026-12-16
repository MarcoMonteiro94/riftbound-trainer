import type { CardScript } from "../schema";

/**
 * "[Assault]. When I attack, deal damage equal to my [Assault] to an enemy
 * unit here."
 */
export const LUCIAN_GUNSLINGER: CardScript = {
  name: "Lucian - Gunslinger",
  abilities: [
    {
      id: "onAttackDealAssault",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy", location: "here" },
            count: { exact: 1 },
            bind: "enemy",
          },
          { kind: "deal", target: { bound: "enemy" }, amount: { assaultOf: "self" } },
        ],
      },
    },
  ],
  keywords: [{ id: "assault" }],
};
