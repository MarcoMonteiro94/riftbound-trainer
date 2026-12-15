import type { CardScript } from "../schema";

/**
 * "[Accelerate]. When I move from a location, play a 3 :rb_might: Sprite unit
 * token with [Temporary] there."
 */
export const LILLIA_FAE_FAWN: CardScript = {
  name: "Lillia - Fae Fawn",
  abilities: [
    {
      id: "onMoveSprite",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "playToken",
        token: "Sprite",
        count: 1,
        location: { eventLocation: "from" },
        keywords: [{ id: "temporary" }],
      },
    },
  ],
  keywords: [{ id: "accelerate" }],
};
