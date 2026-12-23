import type { CardScript } from "../schema";

/**
 * "[Deflect]. When you play me, choose an opponent. They play a 1 Might Bird
 * unit token with [Deflect]."
 */
export const WALKING_ROOST: CardScript = {
  name: "Walking Roost",
  abilities: [
    {
      id: "onPlayOpponentPlaysBird",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choosePlayer", among: "opponent", bind: "opp" },
          {
            kind: "playToken",
            token: "Bird",
            count: 1,
            location: "chosen",
            actor: { boundPlayer: { bound: "opp" } },
            keywords: [{ id: "deflect" }],
          },
        ],
      },
    },
  ],
  keywords: [{ id: "deflect" }],
};
