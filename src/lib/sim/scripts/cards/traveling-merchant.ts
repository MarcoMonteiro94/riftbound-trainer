import type { CardScript } from "../schema";

/** "When I move, discard 1, then draw 1." The draw happens even with nothing to discard. */
export const TRAVELING_MERCHANT: CardScript = {
  name: "Traveling Merchant",
  abilities: [
    {
      id: "onMoveLoot",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "discard", amount: 1 },
          { kind: "draw", amount: 1 },
        ],
      },
    },
  ],
};
