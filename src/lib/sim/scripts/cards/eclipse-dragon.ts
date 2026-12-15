import type { CardScript } from "../schema";

/**
 * "[Accelerate]. When I move, if you control 4 or fewer runes, draw 1."
 */
export const ECLIPSE_DRAGON: CardScript = {
  name: "Eclipse Dragon",
  abilities: [
    {
      id: "onMoveDrawWithFewRunes",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "if",
        condition: {
          kind: "count",
          filter: { type: "rune", controller: "friendly" },
          compare: { op: "lte", value: 4 },
        },
        then: { kind: "draw", amount: 1 },
      },
    },
  ],
  keywords: [{ id: "accelerate" }],
};
