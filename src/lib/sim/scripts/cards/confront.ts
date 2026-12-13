import type { CardScript } from "../schema";

/**
 * "Units you play this turn enter ready. Draw 1.": a Delayed Replacement for this turn over the
 * entrance of the caster's units (391.3), then the draw.
 */
export const CONFRONT: CardScript = {
  name: "Confront",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn" },
          ability: {
            id: "enterReady",
            kind: "replacement",
            event: "enterBoard",
            filter: { type: "unit", controller: "friendly" },
            mode: "as",
            replaceWith: [{ kind: "modifyEntry", exhausted: false }],
          },
        },
      },
      { kind: "draw", amount: 1 },
    ],
  },
};
