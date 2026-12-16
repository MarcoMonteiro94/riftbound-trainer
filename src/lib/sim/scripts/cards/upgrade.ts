import type { CardScript } from "../schema";

/**
 * "Create two Scrap gear tokens (ready), then do this → Choose any number of gear you control.
 * They become 3 Might gear units this turn."
 */
export const UPGRADE: CardScript = {
  name: "Upgrade!!!",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "createToken", token: "Scrap", count: 2, location: "base", exhausted: false },
      {
        kind: "doThis",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "gear", controller: "friendly" },
              count: "anyNumber",
              bind: "gear",
            },
            {
              kind: "becomeUnitGear",
              target: { bound: "gear" },
              might: 3,
              duration: "thisTurn",
            },
          ],
        },
      },
    ],
  },
};
