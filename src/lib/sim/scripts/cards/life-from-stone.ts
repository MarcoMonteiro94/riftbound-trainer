import type { CardScript } from "../schema";

/**
 * "[Reaction]. As an additional cost to play this, exhaust a friendly unit.
 * Draw 1 and channel 1 rune exhausted."
 */
export const LIFE_FROM_STONE: CardScript = {
  name: "Life from Stone",
  abilities: [],
  keywords: [{ id: "reaction" }],
  additionalCosts: [
    {
      id: "exhaust",
      cost: { exhaust: { filter: { type: "unit", controller: "friendly" } } },
    },
  ],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "draw", amount: 1 },
      { kind: "channel", amount: 1, exhausted: true },
    ],
  },
};
