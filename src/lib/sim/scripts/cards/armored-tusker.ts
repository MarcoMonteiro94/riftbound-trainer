import type { CardScript } from "../schema";

/**
 * "[Shield 3]. [Tank]. When I move, you may deal damage equal to my [Shield]
 * to a unit at a battlefield."
 */
export const ARMORED_TUSKER: CardScript = {
  name: "Armored Tusker",
  abilities: [
    {
      id: "onMoveMayDealShieldDamage",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "unit", location: "battlefield" },
              count: { exact: 1 },
              bind: "unit",
            },
            { kind: "deal", target: { bound: "unit" }, amount: { shieldOf: "self" } },
          ],
        },
      },
    },
  ],
  keywords: [{ id: "shield", value: 3 }, { id: "tank" }],
};
