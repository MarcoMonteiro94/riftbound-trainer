import type { CardScript } from "../schema";

/**
 * "[Hidden]. [Temporary]. When you play me, play two Reflection unit tokens
 * here. They become copies of me."
 */
export const KEEPER_OF_MASKS: CardScript = {
  name: "Keeper of Masks",
  abilities: [
    {
      id: "onPlayTwoReflections",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "playToken",
        token: "Reflection",
        count: 2,
        location: "here",
        copyFrom: "self",
      },
    },
  ],
  keywords: [{ id: "hidden" }, { id: "temporary" }],
};
