import type { CardScript } from "../schema";

/**
 * ":rb_exhaust:: [Legion] — The next unit you play this turn enters ready."
 * A Delayed Replacement with `once` that ends after the next friendly unit enters.
 */
export const SUN_DISC: CardScript = {
  name: "Sun Disc",
  abilities: [],
  keywords: [
    {
      id: "legion",
      ability: {
        id: "legionReadyNextUnit",
        kind: "activated",
        cost: { exhaustSelf: true },
        effect: {
          kind: "createDelayed",
          delayed: {
            window: { duration: "thisTurn", once: true },
            ability: {
              id: "nextUnitReady",
              kind: "replacement",
              event: "enterBoard",
              filter: { type: "unit", controller: "friendly" },
              mode: "as",
              replaceWith: [{ kind: "modifyEntry", exhausted: false }],
            },
          },
        },
      },
    },
  ],
};
