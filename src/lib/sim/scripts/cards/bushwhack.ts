import type { CardScript } from "../schema";

/**
 * "[Hidden]. Friendly units enter ready this turn. Play a Gold gear token
 * exhausted." The readiness is a Delayed Replacement for this turn (391.3).
 */
export const BUSHWHACK: CardScript = {
  name: "Bushwhack",
  abilities: [],
  keywords: [{ id: "hidden" }],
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
      { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
    ],
  },
};
