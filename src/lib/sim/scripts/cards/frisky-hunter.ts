import type { CardScript } from "../schema";

/**
 * "When you play me, play a 1 Might Bird unit token with [Deflect] here."
 */
export const FRISKY_HUNTER: CardScript = {
  name: "Frisky Hunter",
  abilities: [
    {
      id: "onPlayBirdToken",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "playToken",
        token: "Bird",
        count: 1,
        location: "here",
        keywords: [{ id: "deflect" }],
      },
    },
  ],
};
