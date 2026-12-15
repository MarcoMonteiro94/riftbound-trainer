import type { CardScript } from "../schema";

/** "[Reaction] Discard 1, then draw 2." */
export const LUNAR_BOON: CardScript = {
  name: "Lunar Boon",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "discard", amount: 1 },
      { kind: "draw", amount: 2 },
    ],
  },
};
