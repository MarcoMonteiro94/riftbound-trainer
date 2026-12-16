import type { CardScript } from "../schema";

/**
 * "[Action]. Deal 3 to a unit at a battlefield. If it would die this turn,
 * banish it instead."
 */
export const SMITE: CardScript = {
  name: "Smite",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "deal", target: { bound: "target" }, amount: 3 },
      {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn", once: true },
          ability: {
            id: "banishInsteadOfDeath",
            kind: "replacement",
            event: "kill",
            filter: { type: "unit", in: { bound: "target" } },
            mode: "instead",
            replaceWith: [{ kind: "banish", target: { bound: "event" } }],
          },
        },
      },
    ],
  },
};
