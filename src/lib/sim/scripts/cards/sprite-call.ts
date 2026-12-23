import type { CardScript } from "../schema";

/** "[Hidden]. [Action]. Play a ready 3 Might Sprite unit token with [Temporary]." */
export const SPRITE_CALL: CardScript = {
  name: "Sprite Call",
  abilities: [],
  keywords: [{ id: "hidden" }],
  effect: {
    kind: "playToken",
    token: "Sprite",
    count: 1,
    location: "chosen",
    exhausted: false,
    keywords: [{ id: "temporary" }],
  },
};
