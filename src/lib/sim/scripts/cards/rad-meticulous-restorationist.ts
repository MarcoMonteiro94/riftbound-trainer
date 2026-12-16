import type { CardScript } from "../schema";

/**
 * "When you play a card with Energy cost 7 or more, you may play me from your
 * trash for [rainbow]."
 */
export const METICULOUS_RESTORATIONIST: CardScript = {
  name: "Meticulous Restorationist",
  abilities: [
    {
      id: "onExpensiveCardPlayFromTrash",
      kind: "triggered",
      zone: "trash",
      optional: true,
      cost: { power: ["A"] },
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { cost: { op: "gte", value: 7 } },
      },
      effect: {
        kind: "playCardFrom",
        from: "trash",
        filter: { type: "unit", self: true },
        cost: { ignore: { all: true } },
      },
    },
  ],
};
