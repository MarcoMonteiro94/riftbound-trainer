import type { CardScript } from "../schema";

/** "While I'm buffed, I have an additional +1 :rb_might:." */
export const WIZENED_ELDER: CardScript = {
  name: "Wizened Elder",
  abilities: [
    {
      id: "buffedBonusMight",
      kind: "passive",
      condition: { kind: "source", filter: { buffed: true } },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyMight", amount: 1 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
