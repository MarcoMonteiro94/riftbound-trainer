import type { CardScript } from "../schema";

/** "When you conquer here, you may pay [1] to play a Gold gear token exhausted." */
export const TREASURE_HOARD: CardScript = {
  name: "Treasure Hoard",
  abilities: [
    {
      id: "onConquerPayForGold",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      optional: true,
      cost: { energy: 1 },
      effect: {
        kind: "playToken",
        token: "Gold",
        count: 1,
        location: "base",
        exhausted: true,
      },
    },
  ],
};
