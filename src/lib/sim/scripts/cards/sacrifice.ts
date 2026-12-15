import type { CardScript } from "../schema";

/**
 * "[Reaction]. As an additional cost to play this, kill a friendly Mighty unit. Draw 2 and
 * channel 1 rune exhausted."
 */
export const SACRIFICE: CardScript = {
  name: "Sacrifice",
  abilities: [],
  additionalCosts: [
    {
      id: "kill",
      cost: {
        kill: { count: 1, filter: { type: "unit", controller: "friendly", mighty: true } },
      },
    },
  ],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "draw", amount: 2 },
      { kind: "channel", amount: 1, exhausted: true },
    ],
  },
};
