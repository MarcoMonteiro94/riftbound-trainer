import type { CardScript } from "../schema";

/** "When you conquer here, discard 1, then draw 1." */
export const ZAUN_WARRENS: CardScript = {
  name: "Zaun Warrens",
  abilities: [
    {
      id: "onConquerLoot",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "discard", amount: 1 },
          { kind: "draw", amount: 1 },
        ],
      },
    },
  ],
};
