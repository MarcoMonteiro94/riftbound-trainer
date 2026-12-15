import type { CardScript } from "../schema";

/** "When you hold here, [Burn 3]. (Put the top 3 cards of your Main Deck into your trash.)" */
export const SHADOW_TEMPLE: CardScript = {
  name: "Shadow Temple",
  abilities: [
    {
      id: "onHoldBurnThree",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", player: "you", here: true },
      effect: { kind: "burn", amount: 3 },
    },
  ],
};
