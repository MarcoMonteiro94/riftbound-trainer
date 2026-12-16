import type { CardScript } from "../schema";

/**
 * "[Reaction]. Choose a friendly unit that's in combat with an enemy Fury unit
 * or that's being chosen by an enemy Fury spell. Give it +4 Might this turn."
 */
export const DECREE_OF_FOCUS: CardScript = {
  name: "Decree of Focus",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: {
          type: "unit",
          controller: "friendly",
          anyOf: [
            {
              inCombatWith: { type: "unit", controller: "enemy", domain: "fury" },
            },
            {
              chosenBy: { controller: "enemy", sourceType: "spell", domain: "fury" },
            },
          ],
        },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "giveMight", target: { bound: "unit" }, amount: 4, duration: "thisTurn" },
    ],
  },
};
