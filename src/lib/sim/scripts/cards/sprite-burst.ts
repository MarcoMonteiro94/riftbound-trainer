import type { CardScript } from "../schema";

/**
 * "Play two ready 3 :rb_might: Sprite unit tokens with [Temporary]."
 */
export const SPRITE_BURST: CardScript = {
  name: "Sprite Burst",
  abilities: [],
  effect: {
    kind: "playToken",
    token: "Sprite",
    count: 2,
    location: "chosen",
    exhausted: false,
    keywords: [{ id: "temporary" }],
  },
};
