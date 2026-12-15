import type { CardScript } from "../schema";

/** "[Action]. This can't be countered. Deal 4 to an enemy Calm unit." */
export const DECREE_OF_RAGE: CardScript = {
  name: "Decree of Rage",
  abilities: [
    {
      id: "uncounterable",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "restriction", action: "counter" },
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
        filter: { type: "unit", controller: "enemy", domain: "calm" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "deal", target: { bound: "target" }, amount: 4 },
    ],
  },
};
