import type { CardScript } from "../schema";

/** "While a friendly unit defends alone, it gets +2 :rb_might:." */
export const MASTER_YI_WUJU_BLADESMAN: CardScript = {
  name: "Master Yi - Wuju Bladesman",
  abilities: [
    {
      id: "defendAloneMight",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", role: "defender", alone: true },
          op: { kind: "modifyMight", amount: 2 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
