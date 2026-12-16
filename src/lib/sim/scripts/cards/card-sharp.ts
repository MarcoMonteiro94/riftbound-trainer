import type { CardScript } from "../schema";

/**
 * "When you play me, you and each opponent may play a Gold gear token
 * exhausted. For each opponent who did, you play a Gold gear token exhausted."
 */
export const CARD_SHARP: CardScript = {
  name: "Card Sharp",
  abilities: [
    {
      id: "onPlayGoldForEachOpponent",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "eachPlayer",
            bind: "playedGold",
            step: {
              kind: "may",
              step: {
                kind: "playToken",
                token: "Gold",
                count: 1,
                location: "base",
                exhausted: true,
              },
            },
          },
          {
            kind: "repeat",
            times: { countOfSeats: { bound: "playedGold" }, whose: "opponent" },
            step: {
              kind: "playToken",
              token: "Gold",
              count: 1,
              location: "base",
              exhausted: true,
            },
          },
        ],
      },
    },
  ],
};
