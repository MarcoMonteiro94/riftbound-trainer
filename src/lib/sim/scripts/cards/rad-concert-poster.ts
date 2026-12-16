import type { CardScript } from "../schema";

/**
 * "[Deploy]. When you play this or when you conquer here, you may pay [1] to
 * play a 1 Might Recruit unit token to your base."
 */
export const CONCERT_POSTER: CardScript = {
  name: "Concert Poster",
  abilities: [
    {
      id: "onPlayPayRecruit",
      kind: "triggered",
      optional: true,
      cost: { energy: 1 },
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "playToken", token: "Recruit", count: 1, location: "base" },
    },
    {
      id: "onConquerPayRecruit",
      kind: "triggered",
      optional: true,
      cost: { energy: 1 },
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      effect: { kind: "playToken", token: "Recruit", count: 1, location: "base" },
    },
  ],
  keywords: [{ id: "deploy" }],
};
