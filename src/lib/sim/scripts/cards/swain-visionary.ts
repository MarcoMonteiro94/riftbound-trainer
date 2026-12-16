import type { CardScript } from "../schema";

/**
 * "[Vision] (When you play me, look at the top card of your Main Deck. You may
 * recycle it.) When I conquer, if you've played a non-token unit, a non-token
 * gear, and a spell this turn, you score 1 point."
 */
export const SWAIN_VISIONARY: CardScript = {
  name: "Swain - Visionary",
  abilities: [
    {
      id: "conquerScoreIfPlayedAll",
      kind: "triggered",
      trigger: {
        event: "scored",
        method: "conquer",
        filter: { self: true },
        condition: {
          kind: "all",
          conditions: [
            {
              kind: "playedThisTurn",
              whose: "you",
              type: "unit",
              token: false,
              compare: { op: "gte", value: 1 },
            },
            {
              kind: "playedThisTurn",
              whose: "you",
              type: "gear",
              token: false,
              compare: { op: "gte", value: 1 },
            },
            {
              kind: "playedThisTurn",
              whose: "you",
              type: "spell",
              compare: { op: "gte", value: 1 },
            },
          ],
        },
      },
      effect: { kind: "gainPoint", amount: 1 },
    },
  ],
  keywords: [{ id: "vision" }],
};
