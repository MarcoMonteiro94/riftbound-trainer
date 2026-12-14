import type { CardScript } from "../schema";

/**
 * "When you hold here, play a 1 Might Recruit unit token in your base." The token enters the
 * Base of the player who Holds (the battlefield's controller), as every unit does.
 */
export const ALTAR_TO_UNITY: CardScript = {
  name: "Altar to Unity",
  abilities: [
    {
      id: "onHoldRecruit",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", player: "you", here: true },
      effect: { kind: "playToken", token: "Recruit", count: 1, location: "base" },
    },
  ],
};
