import type { CardScript } from "../schema";

/**
 * "[Reaction]. Choose a friendly unit. The next time it dies this turn, recall it exhausted
 * instead.": a Delayed Replacement for the turn over that unit's kill (391.3). The recall is
 * not a Move (459.1) and the exhaust makes it enter the Base exhausted.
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
              { kind: "recall", target: { bound: "event" } },
              { kind: "exhaust", target: { bound: "event" } },
            ],
          },
        },
      },
    ],
  },
};
