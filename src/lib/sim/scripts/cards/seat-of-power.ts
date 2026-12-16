import type { CardScript } from "../schema";

/**
 * "When you conquer here, draw 1 for each other battlefield you or allies
 * control."
 */
export const SEAT_OF_POWER: CardScript = {
  name: "Seat of Power",
  abilities: [
    {
      id: "onConquerDrawPerOtherBattlefield",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      effect: {
        kind: "draw",
        amount: {
          countOf: {
            type: "battlefield",
            controller: "friendly",
            not: { self: true },
          },
        },
      },
    },
  ],
};
