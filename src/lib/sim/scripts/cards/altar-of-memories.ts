import type { CardScript } from "../schema";

/**
 * "When a friendly unit dies, you may exhaust me to draw 1, then put a card
 * from your hand on the top or bottom of your Main Deck."
 */
export const ALTAR_OF_MEMORIES: CardScript = {
  name: "Altar of Memories",
  abilities: [
    {
      id: "onFriendlyDeathDrawAndPutOnDeck",
      kind: "triggered",
      trigger: {
        event: "unitKilled",
        filter: { type: "unit", controller: "friendly" },
      },
      optional: true,
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "draw", amount: 1 },
          {
            kind: "putOnDeck",
            target: { zone: "hand", owner: "friendly" },
            amount: 1,
            position: "chosen",
            chooser: "you",
          },
        ],
      },
    },
  ],
};
