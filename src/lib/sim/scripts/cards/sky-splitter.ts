import type { CardScript } from "../schema";

/**
 * "This spell's Energy cost is reduced by the highest Might among units you control.
 * Deal 5 to a unit at a battlefield."
 */
export const SKY_SPLITTER: CardScript = {
  name: "Sky Splitter",
  abilities: [
    {
      id: "costLessHighestMight",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "modifyCost",
            discount: { amount: { highestMightOf: { type: "unit", controller: "friendly" } } },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "deal", target: { bound: "target" }, amount: 5 },
    ],
  },
};
