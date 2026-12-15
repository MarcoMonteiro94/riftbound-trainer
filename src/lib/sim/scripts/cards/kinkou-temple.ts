import type { CardScript } from "../schema";

/** "Units here with [Tank] have +1 :rb_might:." */
export const KINKOU_TEMPLE: CardScript = {
  name: "Kinkou Temple",
  abilities: [
    {
      id: "tankUnitsHereMight",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", location: "here", keyword: "tank" },
          op: { kind: "modifyMight", amount: 1 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
