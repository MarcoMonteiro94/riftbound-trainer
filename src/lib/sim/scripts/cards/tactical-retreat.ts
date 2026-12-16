import type { CardScript } from "../schema";

/**
 * "[Reaction]. Choose a friendly unit. The next time it would die this turn,
 * heal it, exhaust it, and recall it instead."
 */
export const TACTICAL_RETREAT: CardScript = {
  name: "Tactical Retreat",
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
            id: "saveUnit",
            kind: "replacement",
            event: "kill",
            filter: { type: "unit", in: { bound: "unit" } },
            mode: "instead",
            replaceWith: [
              { kind: "heal", target: { bound: "event" } },
              { kind: "exhaust", target: { bound: "event" } },
              { kind: "recall", target: { bound: "event" } },
            ],
          },
        },
      },
    ],
  },
};
