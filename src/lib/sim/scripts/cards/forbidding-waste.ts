import type { CardScript } from "../schema";

/** "While a unit here is defending alone, it has -2 :rb_might:." */
export const FORBIDDING_WASTE: CardScript = {
  name: "Forbidding Waste",
  abilities: [
    {
      id: "defendingAloneMinusTwo",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", location: "here", role: "defender", alone: true },
          op: { kind: "modifyMight", amount: -2 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
