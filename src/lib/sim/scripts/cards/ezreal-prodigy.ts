import type { CardScript } from "../schema";

/**
 * "When you play me, discard 1, then draw 2. Optional additional costs you
 * pay cost [1] or [rainbow] less."
 */
export const EZREAL_PRODIGY: CardScript = {
  name: "Ezreal - Prodigy",
  abilities: [
    {
      id: "onPlayDiscardThenDraw",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "discard", amount: 1 },
          { kind: "draw", amount: 2 },
        ],
      },
    },
    {
      id: "optionalAdditionalCostsCostLess",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            appliesTo: "optionalAdditional",
            discount: { component: "either", amount: 1 },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
