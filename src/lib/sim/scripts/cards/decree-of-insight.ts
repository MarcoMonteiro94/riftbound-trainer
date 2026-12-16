import type { CardScript } from "../schema";

/**
 * "[Reaction]. Ignore [Deflect] while paying this spell's cost. Give an enemy
 * Body unit -5 Might this turn."
 */
export const DECREE_OF_INSIGHT: CardScript = {
  name: "Decree of Insight",
  abilities: [
    {
      id: "ignoreDeflect",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "modifyCost", ignoreDeflect: true },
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
        filter: { type: "unit", controller: "enemy", domain: "body" },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "giveMight",
        target: { bound: "unit" },
        amount: -5,
        duration: "thisTurn",
      },
    ],
  },
};
