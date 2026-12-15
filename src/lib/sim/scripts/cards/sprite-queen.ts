import type { CardScript } from "../schema";

/**
 * "When you play me or at the start of your Beginning Phase, play a ready
 * 3 :rb_might: Sprite unit token with [Temporary] to your base."
 */
export const SPRITE_QUEEN: CardScript = {
  name: "Sprite Queen",
  abilities: [
    {
      id: "onPlaySprite",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "playToken",
        token: "Sprite",
        count: 1,
        location: "base",
        exhausted: false,
        keywords: [{ id: "temporary" }],
      },
    },
    {
      id: "onBeginningSprite",
      kind: "triggered",
      trigger: { event: "phaseStarted", phase: "beginning", player: "you" },
      effect: {
        kind: "playToken",
        token: "Sprite",
        count: 1,
        location: "base",
        exhausted: false,
        keywords: [{ id: "temporary" }],
      },
    },
  ],
};
