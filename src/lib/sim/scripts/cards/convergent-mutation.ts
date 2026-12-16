import type { CardScript } from "../schema";

/**
 * "[Reaction]. Choose a friendly unit. This turn, increase its Might to the
 * Might of another friendly unit."
 */
export const CONVERGENT_MUTATION: CardScript = {
  name: "Convergent Mutation",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "target",
      },
      {
        kind: "choose",
        filter: {
          type: "unit",
          controller: "friendly",
          not: { in: { bound: "target" } },
        },
        count: { exact: 1 },
        bind: "other",
      },
      {
        kind: "raiseMightTo",
        target: { bound: "target" },
        to: { bound: "other" },
        duration: "thisTurn",
      },
    ],
  },
};
