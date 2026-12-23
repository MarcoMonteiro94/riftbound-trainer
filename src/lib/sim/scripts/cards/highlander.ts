import type { CardScript } from "../schema";

/**
 * "[Reaction]. Choose a friendly unit. The next time it would die this turn,
 * heal it, exhaust it, and recall it instead." (errata, #1405): a Delayed
 * Replacement for the turn over that unit's kill (391.3).
 */
export const HIGHLANDER: CardScript = {
  name: "Highlander",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn", once: true },
          ability: {
            id: "nextDeathRecall",
            kind: "replacement",
            event: "kill",
            filter: { in: { bound: "unit" } },
            mode: "instead",
            replaceWith: [
              { kind: "heal", target: { bound: "event" } },
              { kind: "recall", target: { bound: "event" } },
              { kind: "exhaust", target: { bound: "event" } },
            ],
          },
        },
      },
    ],
  },
};
