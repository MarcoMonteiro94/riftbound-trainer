import type { CardScript } from "../schema";

/**
 * "When you kill a stunned enemy unit, you may exhaust this to draw 1."
 */
export const SOLARI_SHRINE: CardScript = {
  name: "Solari Shrine",
  abilities: [
    {
      id: "onKillStunnedEnemyExhaustDraw",
      kind: "triggered",
      trigger: {
        event: "unitKilled",
        killer: "you",
        filter: { type: "unit", controller: "enemy", stunned: true },
      },
      optional: true,
      cost: { exhaustSelf: true },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
