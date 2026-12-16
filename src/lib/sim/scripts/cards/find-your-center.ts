import type { CardScript } from "../schema";

/**
 * "[Action] (Play on your turn or in showdowns.)
 * If an opponent's score is within 3 points of the Victory Score, this costs
 * [2] less. Draw 1 and channel 1 rune exhausted."
 */
export const FIND_YOUR_CENTER: CardScript = {
  name: "Find Your Center",
  abilities: [
    {
      id: "costLessNearVictory",
      kind: "passive",
      condition: { kind: "withinVictoryScore", whose: "opponent", distance: 3 },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyCost", discount: { amount: 2 } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "action" }],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "draw", amount: 1 },
      { kind: "channel", amount: 1, exhausted: true },
    ],
  },
};
