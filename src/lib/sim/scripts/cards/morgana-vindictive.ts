import type { CardScript } from "../schema";

/**
 * "[Ambush]. When you play me, deal damage to a unit equal to the damage marked
 * on it."
 */
export const MORGANA_VINDICTIVE: CardScript = {
  name: "Morgana - Vindictive",
  abilities: [
    {
      id: "onPlayDealMarkedDamage",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          {
            kind: "deal",
            target: { bound: "unit" },
            amount: { damageOn: { bound: "unit" } },
          },
        ],
      },
    },
  ],
  keywords: [{ id: "ambush" }],
};
