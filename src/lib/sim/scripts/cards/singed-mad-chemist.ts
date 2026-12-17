import type { CardScript } from "../schema";

/**
 * "At the end of each turn, if a friendly token died this turn → Put a +1 Might counter on a
 * friendly unit." The condition reads the `tokenDied` turn counter (a token that dies as a unit or
 * as gear); it is checked as the Ending Step starts, for either player's turn.
 */
export const SINGED_MAD_CHEMIST: CardScript = {
  name: "Singed - Mad Chemist",
  abilities: [
    {
      id: "endOfTurnMightCounter",
      kind: "triggered",
      trigger: {
        event: "stepStarted",
        step: "ending",
        condition: {
          kind: "turnCounter",
          event: "tokenDied",
          whose: "you",
          compare: { op: "gte", value: 1 },
        },
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "addCounter", target: { bound: "unit" }, counter: "might", amount: 1 },
        ],
      },
    },
  ],
};
