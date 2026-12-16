import type { CardScript } from "../schema";

/** "When you conquer here, put the top 2 cards of your Main Deck into your trash." */
export const MINEFIELD: CardScript = {
  name: "Minefield",
  abilities: [
    {
      id: "onConquerBurnTwo",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      effect: { kind: "burn", amount: 2 },
    },
  ],
};
