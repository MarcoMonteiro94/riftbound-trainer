import type { CardScript } from "../schema";

/**
 * "When you play this, play a 1 Might Recruit unit token at your base.
 * Kill this: Recycle up to 4 cards from trashes."
 */
export const FORGE_OF_THE_FUTURE: CardScript = {
  name: "Forge of the Future",
  abilities: [
    {
      id: "onPlayRecruit",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "playToken", token: "Recruit", count: 1, location: "base" },
    },
    {
      id: "killRecycle",
      kind: "activated",
      cost: { killSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { zone: "trash" },
            count: { upTo: 4 },
            bind: "cards",
          },
          { kind: "recycle", target: { bound: "cards" } },
        ],
      },
    },
  ],
};
