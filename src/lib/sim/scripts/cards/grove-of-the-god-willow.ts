import type { CardScript } from "../schema";

/**
 * "When you hold here, draw 1." (383.4.d) "You" is the battlefield's controller, who is the one
 * who Holds: the Hold of the other player's battlefield draws for its holder, not its owner.
 */
export const GROVE_OF_THE_GOD_WILLOW: CardScript = {
  name: "Grove of the God-Willow",
  abilities: [
    {
      id: "onHoldDraw",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", player: "you", here: true },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
