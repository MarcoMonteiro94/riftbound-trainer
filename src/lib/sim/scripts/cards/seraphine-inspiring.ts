import type { CardScript } from "../schema";

/**
 * "[Disarm 2]. Once each turn, when you exhaust three or more friendly units at
 * the same time, you may draw 1."
 */
export const SERAPHINE_INSPIRING: CardScript = {
  name: "Seraphine - Inspiring",
  abilities: [
    {
      id: "onExhaustThreeDraw",
      kind: "triggered",
      optional: true,
      limit: { per: "turn", times: 1 },
      trigger: {
        event: "exhausted",
        filter: { type: "unit", controller: "friendly" },
        batch: true,
        batchAtLeast: 3,
      },
      effect: { kind: "draw", amount: 1 },
    },
  ],
  keywords: [{ id: "disarm", value: 2 }],
};
