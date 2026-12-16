import type { CardScript } from "../schema";

/**
 * "[Deflect]. When a stunned enemy unit dies here, draw 1."
 */
export const STORM_RAPTOR: CardScript = {
  name: "Storm Raptor",
  abilities: [
    {
      id: "onStunnedEnemyDiesHere",
      kind: "triggered",
      trigger: {
        event: "unitKilled",
        filter: { type: "unit", controller: "enemy", location: "here", stunned: true },
      },
      effect: { kind: "draw", amount: 1 },
    },
  ],
  keywords: [{ id: "deflect" }],
};
