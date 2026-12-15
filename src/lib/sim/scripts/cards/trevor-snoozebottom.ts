import type { CardScript } from "../schema";

/**
 * "[Shield]. When I hold, play a ready 3 Might Sprite unit token with
 * [Temporary] here."
 */
export const TREVOR_SNOOZEBOTTOM: CardScript = {
  name: "Trevor Snoozebottom",
  abilities: [
    {
      id: "onHoldSprite",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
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
  keywords: [{ id: "shield" }],
};
