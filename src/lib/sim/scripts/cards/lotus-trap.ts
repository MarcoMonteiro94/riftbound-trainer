import type { CardScript } from "../schema";

/**
 * "[Hidden]. [Reaction]. Choose a unit. Double all damage that would be dealt
 * to it this turn." A Delayed Replacement for this turn that edits the
 * `dealDamage` event's amount.
 */
export const LOTUS_TRAP: CardScript = {
  name: "Lotus Trap",
  abilities: [],
  keywords: [{ id: "hidden" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit" },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn" },
          ability: {
            id: "doubleDamage",
            kind: "replacement",
            event: "dealDamage",
            filter: { in: { bound: "unit" } },
            mode: "as",
            replaceWith: [{ kind: "modifyEvent", damageAmount: { multiply: 2 } }],
          },
        },
      },
    ],
  },
};
