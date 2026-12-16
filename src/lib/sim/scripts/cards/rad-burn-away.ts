import type { CardScript } from "../schema";

/** "Banish a unit with 3 Might or less or a gear. [Burn 2]." */
export const BURN_AWAY: CardScript = {
  name: "Burn Away",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: {
          anyOf: [{ type: "unit", might: { op: "lte", value: 3 } }, { type: "gear" }],
        },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "banish", target: { bound: "target" } },
      { kind: "burn", amount: 2 },
    ],
  },
};
