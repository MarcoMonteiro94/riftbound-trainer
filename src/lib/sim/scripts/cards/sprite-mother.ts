import type { CardScript } from "../schema";

/** "When you play me, play a ready 3 Might Sprite unit token with [Temporary] here." */
export const SPRITE_MOTHER: CardScript = {
  name: "Sprite Mother",
  abilities: [
    {
      id: "onPlaySprite",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "playToken",
        token: "Sprite",
        count: 1,
        location: "here",
        exhausted: false,
        keywords: [{ id: "temporary" }],
      },
    },
  ],
};
